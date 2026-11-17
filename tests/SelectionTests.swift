import AppKit
import WebKit

// Runs the selection regression cases in the same engine as the app, without browser dependencies.
@MainActor final class SelectionTests: NSObject, WKNavigationDelegate, WKScriptMessageHandlerWithReply {
    let root: URL
    let files: [String]
    let web: WKWebView
    var window: NSWindow!
    var failed = false
    var savedCodeClipboard: [NSPasteboardItem]?

    init(root: URL, files: [String]) {
        self.root = root
        self.files = files
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        web = SelectionWebView(frame: NSRect(x: 0, y: 0, width: 1200, height: 1000), configuration: configuration)
        super.init()
        configuration.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "selectionTest")
    }

    func start() {
        NSApp.setActivationPolicy(.regular)
        window = NSWindow(contentRect: web.frame, styleMask: [.titled], backing: .buffered, defer: false)
        window.contentView = web
        web.appearance = NSAppearance(named: .aqua)
        window.makeKeyAndOrderFront(nil)
        window.makeFirstResponder(web)
        NSApp.activate(ignoringOtherApps: true)
        web.navigationDelegate = self
        web.loadFileURL(root.appendingPathComponent("Resources/index.html"), allowingReadAccessTo: root)
    }

    // Native responder actions test menu Select All, not just hand-built DOM ranges.
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping @MainActor @Sendable (Any?, String?) -> Void) {
        if let action = message.body as? String, action.hasPrefix("codeClipboard:") {
            switch action {
            case "codeClipboard:save":
                savedCodeClipboard = NSPasteboard.general.pasteboardItems?.map { item in
                    let copy = NSPasteboardItem()
                    for type in item.types { if let data = item.data(forType: type) { copy.setData(data, forType: type) } }
                    return copy
                } ?? []
                NSPasteboard.general.clearContents()
                replyHandler(true, nil)
            case "codeClipboard:read":
                replyHandler(NSPasteboard.general.string(forType: .string), nil)
            case "codeClipboard:restore":
                if let saved = savedCodeClipboard {
                    NSPasteboard.general.clearContents()
                    NSPasteboard.general.writeObjects(saved)
                    savedCodeClipboard = nil
                }
                replyHandler(true, nil)
            default: replyHandler(nil, "Unknown clipboard test action")
            }
            return
        }
        if let drag = message.body as? [String: [Double]], let from = drag["from"], let to = drag["to"], from.count == 2, to.count == 2 {
            window.makeFirstResponder(web)
            let points: [(NSEvent.EventType, [Double])] = [(.leftMouseDown, from)] + (1...8).map { step in
                (.leftMouseDragged, [from[0] + (to[0] - from[0]) * Double(step) / 8,
                                    from[1] + (to[1] - from[1]) * Double(step) / 8])
            } + [(.leftMouseUp, to)]
            for (type, point) in points {
                let location = web.convert(NSPoint(x: point[0], y: web.isFlipped ? point[1] : web.bounds.height - point[1]), to: nil)
                if let event = NSEvent.mouseEvent(with: type, location: location, modifierFlags: [],
                    timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
                    context: nil, eventNumber: 0, clickCount: 1, pressure: type == .leftMouseUp ? 0 : 1) {
                    NSApp.postEvent(event, atStart: false)
                }
            }
            Task {
                try? await Task.sleep(for: .milliseconds(200))
                replyHandler(true, nil)
            }
            return
        }
        guard let action = message.body as? String, ["selectAll:", "copy:"].contains(action) else {
            replyHandler(nil, "Unknown test action")
            return
        }
        window.makeFirstResponder(web)
        let saved: [NSPasteboardItem] = NSPasteboard.general.pasteboardItems?.map { item in
            let copy = NSPasteboardItem()
            for type in item.types { if let data = item.data(forType: type) { copy.setData(data, forType: type) } }
            return copy
        } ?? []
        if action == "copy:" { NSPasteboard.general.clearContents() }
        // Address this document explicitly: another app can take the key window during a suite.
        // The actual native Select All / Copy implementations still run, including WebKit's async copy.
        let sent = NSApp.sendAction(Selector(action), to: web, from: web)
        Task {
            if action == "copy:" {
                // WebKit writes asynchronously; waiting a fixed 100 ms races large selections.
                for _ in 0..<120 {
                    if NSPasteboard.general.string(forType: .string) != nil { break }
                    try? await Task.sleep(for: .milliseconds(25))
                }
                let text = NSPasteboard.general.string(forType: .string) ?? ""
                NSPasteboard.general.clearContents()
                NSPasteboard.general.writeObjects(saved)
                replyHandler(text, nil)
            } else {
                for _ in 0..<120 {
                    let ready = try? await web.evaluateJavaScript("getSelection().rangeCount > 0 && isWholeContentSelected(getSelection().getRangeAt(0))")
                    if ready as? Bool == true { break }
                    try? await Task.sleep(for: .milliseconds(25))
                }
                replyHandler(sent, nil)
            }
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        Task {
            do {
                for file in files {
                    window.makeKeyAndOrderFront(nil)
                    window.makeFirstResponder(web)
                    NSApp.activate(ignoringOtherApps: true)
                    for _ in 0..<80 {
                        if NSApp.isActive && window.isKeyWindow { break }
                        try await Task.sleep(for: .milliseconds(25))
                    }
                    window.setContentSize(NSSize(width: 1200, height: 1000))
                    web.pageZoom = 1
                    web.appearance = NSAppearance(named: .aqua)
                    // Let WebKit apply the previous snapshot's window size and zoom before native
                    // mouse coordinates are calculated in the next test file.
                    _ = try await web.callAsyncJavaScript("await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))", arguments: [:], contentWorld: .page)
                    let script = try String(contentsOf: root.appendingPathComponent(file), encoding: .utf8)
                    let result = try await web.callAsyncJavaScript("return await (async () => {\n" + script + "\n})().catch(error => ({passed: 0, failures: [String(error.stack || error)]}))", arguments: [:], contentWorld: .page)
                    guard let report = result as? [String: Any] else { throw NSError(domain: "SelectionTests", code: 1, userInfo: [NSLocalizedDescriptionKey: "No result from \(file)"]) }
                    let failures = report["failures"] as? [Any] ?? []
                    failed = failed || !failures.isEmpty
                    print("\(file): \(report["passed"] ?? 0) passed, \(failures.count) failed")
                    for failure in failures { print("  FAIL: \(String(describing: failure).prefix(1200))") }
                    for shot in report["snapshots"] as? [[String: Any]] ?? [] {
                        guard let name = shot["name"] as? String, let setup = shot["script"] as? String else { continue }
                        let width = shot["width"] as? Double ?? 1200
                        window.setContentSize(NSSize(width: width, height: shot["height"] as? Double ?? 1000))
                        web.pageZoom = shot["zoom"] as? Double ?? 1
                        web.appearance = NSAppearance(named: shot["dark"] as? Bool == true ? .darkAqua : .aqua)
                        let probes = try await web.callAsyncJavaScript(setup, arguments: [:], contentWorld: .page) as? [String: Any]
                        try await Task.sleep(for: .milliseconds(150))
                        let configuration = WKSnapshotConfiguration()
                        // Public snapshots omit native selection. This test-only WebKit option includes it.
                        if configuration.responds(to: NSSelectorFromString("_setIncludesSelectionHighlighting:")) {
                            configuration.setValue(true, forKey: "includesSelectionHighlighting")
                        }
                        let image = try await web.takeSnapshot(configuration: configuration)
                        let bitmap = NSBitmapImageRep(data: image.tiffRepresentation!)!
                        let directory = root.appendingPathComponent("build/selection-tests")
                        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
                        try bitmap.representation(using: .png, properties: [:])!.write(to: directory.appendingPathComponent(name + ".png"))
                        print("  Snapshot: build/selection-tests/\(name).png")
                        if let viewport = probes?["viewport"] as? [Double], viewport.count == 2,
                           let checks = probes?["checks"] as? [[String: Any]] {
                            var passed = 0
                            for check in checks {
                                guard let label = check["name"] as? String, let point = check["point"] as? [Double], point.count == 2,
                                      let expected = check["color"] as? [Double], expected.count == 3 else { continue }
                                let x = Int(point[0] * Double(bitmap.pixelsWide) / viewport[0])
                                let y = Int(point[1] * Double(bitmap.pixelsHigh) / viewport[1])
                                guard x >= 0, y >= 0, x < bitmap.pixelsWide, y < bitmap.pixelsHigh,
                                      let color = bitmap.colorAt(x: x, y: y) else {
                                    failed = true
                                    print("  FAIL: \(name) / \(label): sample outside snapshot")
                                    continue
                                }
                                let actual = [color.redComponent, color.greenComponent, color.blueComponent].map { Double($0) * 255 }
                                let palettes = [expected] + (check["alternatives"] as? [[Double]] ?? [])
                                if palettes.contains(where: { palette in
                                    palette.count == 3 && zip(actual, palette).allSatisfy({ abs($0 - $1) <= 3 })
                                }) { passed += 1 }
                                else {
                                    failed = true
                                    print("  FAIL: \(name) / \(label): expected \(expected), got \(actual)")
                                }
                            }
                            print("  Pixel checks: \(passed) of \(checks.count) passed")
                        }
                    }
                }
                exit(failed ? 1 : 0)
            } catch { print("ERROR: \(error)"); exit(1) }
        }
    }
}

@main enum SelectionTestMain {
  @MainActor static func main() {
    let root = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
    let files = Array(CommandLine.arguments.dropFirst())
    let tests = SelectionTests(root: root, files: files)
    tests.start()
    // Fail a hung page instead of leaving the runner open indefinitely.
    Timer.scheduledTimer(withTimeInterval: 90, repeats: false) { _ in
        print("ERROR: selection tests timed out")
        exit(1)
    }
    NSApplication.shared.run()
  }
}
