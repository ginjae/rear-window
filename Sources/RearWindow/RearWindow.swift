import SwiftUI
import UniformTypeIdentifiers
import WebKit

@main
struct RearWindowApp: App {
    @NSApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate

    var body: some Scene {
        DocumentGroup(viewing: ViewedFile.self) { file in
            ViewerWindow(fileURL: file.fileURL)
                .frame(minWidth: 480, minHeight: 360)
                .onAppear { appDelegate.hasOpenedDocument = true }
        }
        .defaultSize(width: 860, height: 960)
        .commands { ViewerCommands() }
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate {
    // The initial Open panel can close a navigation sheet before a document window exists.
    // Only opt into last-window termination once a real document has appeared.
    var hasOpenedDocument = false
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { hasOpenedDocument }
}

/// Edit ▸ Find for the frontmost window, and the View menu: how to show a data file, and zoom.
struct ViewerCommands: Commands {
    @AppStorage("zoom") private var zoom = 1.0
    @FocusedObject private var viewer: Viewer?
    private var zoomControls: ZoomControls { ZoomControls(viewer: viewer, documentZoom: $zoom) }

    var body: some Commands {
        CommandGroup(after: .pasteboard) {
            Menu("Find") {
                Button("Find…") { viewer?.focusSearch() }.keyboardShortcut("f")
                Button("Find Next") { viewer?.find() }.keyboardShortcut("g")
                    .disabled(viewer?.query.isEmpty != false)
                Button("Find Previous") { viewer?.find(backwards: true) }.keyboardShortcut("g", modifiers: [.command, .shift])
                    .disabled(viewer?.query.isEmpty != false)
            }
            .disabled(viewer == nil || viewer?.errorMessage != nil)
        }
        CommandGroup(before: .toolbar) {
            ForEach(Array(PageView.allCases.enumerated()), id: \.element) { index, view in
                Toggle(view.menuTitle, isOn: Binding(get: { viewer?.view == view }, set: { _ in viewer?.show(view) }))
                    .keyboardShortcut(KeyEquivalent(Character(String(index + 1))))
                    .disabled(viewer?.views.contains(view) != true)
            }
            Divider()
        }
        CommandGroup(after: .toolbar) {
            Button("Fit to Window") { viewer?.setPreviewZoom(nil) }.keyboardShortcut("9")
                .disabled(viewer?.view != .preview || viewer?.previewZoom == nil)
            Button("Actual Size") { zoomControls.actualSize() }.keyboardShortcut("0")
                .disabled(zoomControls.atActualSize)
            Button("Zoom In") { zoomControls.step(by: 0.1) }.keyboardShortcut("+")
                .disabled(!zoomControls.canIncrease)
            Button("Zoom Out") { zoomControls.step(by: -0.1) }.keyboardShortcut("-")
                .disabled(!zoomControls.canDecrease)
        }
    }
}

private let zoomRange = 0.5...3.0

func zoomed(_ zoom: Double, by step: Double) -> Double {
    min(zoomRange.upperBound, max(zoomRange.lowerBound, ((zoom + step) * 10).rounded() / 10))
}

/// Text uses the saved app-wide zoom. Each SVG preview starts fitted and can be zoomed independently.
@MainActor private struct ZoomControls {
    let viewer: Viewer?
    let documentZoom: Binding<Double>

    private var preview: Viewer? { viewer?.view == .preview ? viewer : nil }
    var atActualSize: Bool {
        if let preview { return preview.previewZoom == 1 }
        return documentZoom.wrappedValue == 1
    }
    var canIncrease: Bool {
        if let preview { return (preview.previewZoom ?? 1) < zoomRange.upperBound }
        return documentZoom.wrappedValue < zoomRange.upperBound
    }
    var canDecrease: Bool {
        if let preview { return (preview.previewZoom ?? 1) > preview.minimumPreviewZoom }
        return documentZoom.wrappedValue > zoomRange.lowerBound
    }

    func step(by amount: Double) {
        if let preview {
            let current = preview.previewZoom ?? preview.fittedPreviewZoom
            let next = current * (1 + amount)
            preview.setPreviewZoom(min(zoomRange.upperBound, max(preview.minimumPreviewZoom, next)))
        } else {
            documentZoom.wrappedValue = zoomed(documentZoom.wrappedValue, by: amount)
        }
    }

    func actualSize() {
        if let preview { preview.setPreviewZoom(1) }
        else { documentZoom.wrappedValue = 1 }
    }
}

/// A file the app shows, read-only. The window reads and watches the file itself (see Viewer),
/// so this type only tells DocumentGroup which files it opens.
struct ViewedFile: FileDocument {
    static let readableContentTypes = [
        UTType(importedAs: "net.daringfireball.markdown"), .commaSeparatedText, .tabSeparatedText, .json,
        UTType(importedAs: "public.ndjson"), UTType(importedAs: "org.jsonlines.jsonl"), .svg, .plainText,
    ]

    init(configuration: ReadConfiguration) throws {}

    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper {
        throw CocoaError(.fileWriteNoPermission)
    }
}

/// The kinds of file the page shows, by the names render.js gives them. Other text shows as Markdown.
enum Format: String {
    case markdown, csv, tsv, json, jsonl, svg

    init?(_ url: URL) {
        switch url.pathExtension.lowercased() {
        case "md", "markdown", "mdown", "mkd": self = .markdown
        case "csv": self = .csv
        case "tsv": self = .tsv
        case "json", "geojson": self = .json
        case "jsonl", "ndjson": self = .jsonl
        case "svg": self = .svg
        default: return nil
        }
    }
}

/// The ways render.js can show a data file. Each format offers some of them.
enum PageView: String, CaseIterable {
    case table, tree, source, preview, document

    var title: String { rawValue.capitalized }
    var menuTitle: String { "as \(title)" } // as Finder's View menu has "as Icons", "as List"
    var symbol: String {
        switch self {
        case .table: "tablecells"
        case .tree: "list.bullet.indent"
        case .source: "chevron.left.forwardslash.chevron.right"
        case .preview: "photo"
        case .document: "doc.richtext"
        }
    }
}

/// One document window: the page under a toolbar holding the view picker for data files, the zoom
/// buttons, and a search field.
struct ViewerWindow: View {
    let fileURL: URL?
    @StateObject private var viewer = Viewer()
    @AppStorage("zoom") private var zoom = 1.0
    private var zoomControls: ZoomControls { ZoomControls(viewer: viewer, documentZoom: $zoom) }

    var body: some View {
        WebView(webView: viewer.webView)
            .underToolbar(viewer)
            .accessibilityHidden(viewer.errorMessage != nil)
            .overlay {
                if let error = viewer.errorMessage {
                    ContentUnavailableView {
                        Label("Unable to Display File", systemImage: "doc.badge.exclamationmark")
                    } description: {
                        Text(error)
                    } actions: {
                        Button("Reload") { viewer.retry() }
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(.background)
                }
            }
            .toolbar {
                if viewer.views.count > 1 {
                    ToolbarItem {
                        Picker("View", selection: Binding(get: { viewer.view }, set: { viewer.show($0) })) {
                            ForEach(viewer.views, id: \.self) { view in
                                Label(view.title, systemImage: view.symbol).help(view.title).tag(Optional(view))
                            }
                        }
                        .pickerStyle(.segmented)
                        .labelStyle(.iconOnly)
                    }
                    if #available(macOS 26, *) {
                        ToolbarSpacer(.fixed)
                    }
                }
                ToolbarItem {
                    HStack(spacing: 2) { // dividers between the buttons, as in Preview
                        Button("Zoom Out", systemImage: "minus.magnifyingglass") { zoomControls.step(by: -0.1) }
                            .disabled(!zoomControls.canDecrease)
                        Divider().frame(height: 16)
                        Button("Actual Size", systemImage: "1.magnifyingglass") { zoomControls.actualSize() }
                            .disabled(zoomControls.atActualSize)
                        Divider().frame(height: 16)
                        Button("Zoom In", systemImage: "plus.magnifyingglass") { zoomControls.step(by: 0.1) }
                            .disabled(!zoomControls.canIncrease)
                    }
                    .labelStyle(.iconOnly)
                }
                if #available(macOS 26, *) {
                    ToolbarSpacer(.fixed) // its own glass shape, apart from the search field
                    ToolbarItem { SearchField(viewer: viewer) }
                        .sharedBackgroundVisibility(.hidden)
                } else {
                    ToolbarItem { SearchField(viewer: viewer) }
                }
            }
            .navigationSubtitle(viewer.summary)
            .focusedSceneObject(viewer)
            .onChange(of: fileURL, initial: true) { viewer.fileURL = fileURL }
            .onChange(of: zoom, initial: true) { viewer.setDocumentZoom(zoom) }
            .onReceive(NotificationCenter.default.publisher(for: NSView.frameDidChangeNotification, object: viewer.webView)) { _ in
                viewer.updatePreviewLayout()
            }
            .background {
                // The menu shows ⌘+ (Shift-=); this also accepts plain ⌘=, which is what most people press.
                Button("Zoom In") { zoomControls.step(by: 0.1) }.keyboardShortcut("=").opacity(0).accessibilityHidden(true)
                    .disabled(!zoomControls.canIncrease)
            }
    }
}

extension View {
    /// On macOS 26 and later, the page runs under the Liquid Glass toolbar and scrolls beneath it.
    /// obscuredContentInsets tells the web view how much the toolbar covers, so the page still
    /// starts below it.
    @ViewBuilder func underToolbar(_ viewer: Viewer) -> some View {
        if #available(macOS 26, *) {
            GeometryReader { proxy in
                ignoresSafeArea(edges: .top)
                    .onChange(of: proxy.safeAreaInsets.top, initial: true) { _, top in
                        viewer.webView.obscuredContentInsets = NSEdgeInsets(top: top, left: 0, bottom: 0, right: 0)
                        viewer.updatePreviewLayout()
                    }
            }
            .ignoresSafeArea(edges: .top)
        } else {
            self
        }
    }
}

/// The toolbar's search field: type to highlight every match; Return or ⌘G for the next, ⇧⌘G for
/// the previous, Esc to clear. The match count shows inside the field.
struct SearchField: View {
    @ObservedObject var viewer: Viewer
    @State private var focusRing = FindFocusRingView()

    var body: some View {
        HStack(spacing: 5) {
            Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
            FindInput(text: $viewer.query, focusRequest: viewer.focusRequests, focusRing: focusRing,
                      onSubmit: { viewer.find() }, onCancel: { viewer.query = "" })
            Text(viewer.findStatus).foregroundStyle(.secondary).monospacedDigit().fixedSize()
            if !viewer.query.isEmpty {
                Button("Clear", systemImage: "xmark.circle.fill") { viewer.query = "" }
                    .labelStyle(.iconOnly)
                    .buttonStyle(.plain)
                    .foregroundStyle(.secondary)
            }
        }
        .padding(.horizontal, 8)
        .frame(width: 230)
        .fieldBackground()
        .overlay {
            FindFocusRing(view: focusRing)
                .padding(-4) // AppKit draws the ring outside the capsule.
                .allowsHitTesting(false)
                .accessibilityHidden(true)
        }
        .disabled(viewer.errorMessage != nil)
    }
}

extension View {
    /// Own the capsule's bounds so its background and native focus ring always line up.
    @ViewBuilder func fieldBackground() -> some View {
        if #available(macOS 26, *) {
            frame(height: 36).glassEffect(.regular, in: .capsule)
        } else {
            padding(.vertical, 4).background(.quinary, in: .capsule)
        }
    }
}

struct WebView: NSViewRepresentable {
    let webView: WKWebView
    func makeNSView(context: Context) -> WKWebView { webView }
    func updateNSView(_ view: WKWebView, context: Context) {}
}

/// Owns a window's web view: renders the file into Resources/index.html, renders it again
/// whenever the file changes or another view is picked, searches it, and opens clicked links
/// outside the viewer.
@MainActor
final class Viewer: NSObject, ObservableObject, WKNavigationDelegate {
    private let page = Bundle.main.url(forResource: "index", withExtension: "html")
    let webView = SelectionWebView()
    var fileURL: URL? { didSet { if fileURL != oldValue { openFile() } } }
    @Published var query = "" {
        didSet {
            guard query != oldValue else { return }
            findStatus = ""
            findRequests = [.update]
            schedulePageUpdate()
        }
    }
    @Published private(set) var findStatus = ""
    @Published private(set) var focusRequests = 0
    @Published private(set) var summary = ""
    @Published private(set) var views: [PageView] = []
    @Published private(set) var view: PageView?
    @Published private(set) var errorMessage: String?
    @Published private(set) var previewZoom: Double?

    private var documentZoom = 1.0
    private var previewSize: CGSize?
    private var didSizePreviewWindow = false

    private enum FindRequest: Equatable { case update, step(backwards: Bool) }
    private var findRequests: [FindRequest] = []
    private var preferredView: PageView?
    private var text: String?
    private var readError: String?
    private var loaded = false
    private var displayed = false
    private var triedProcessRecovery = false
    private var navigation: WKNavigation?
    private var pageTask: Task<Void, Never>?
    private var needsRender = false
    private var renderRevision = 0
    private var readTask: Task<Void, Never>?
    private var readRevision = 0
    private var pendingChange: Task<Void, Never>?
    private var directoryWatcher: DispatchSourceFileSystemObject?
    private var fileWatcher: DispatchSourceFileSystemObject?
    private var watchedFile: FileIdentity?

    override init() {
        super.init()
        webView.navigationDelegate = self
        webView.postsFrameChangedNotifications = true
        webView.setValue(false, forKey: "drawsBackground") // no white flash in dark mode
        loadPage()
    }

    deinit {
        fileWatcher?.cancel()
        directoryWatcher?.cancel()
        pendingChange?.cancel()
        readTask?.cancel()
        pageTask?.cancel()
    }

    func focusSearch() { focusRequests += 1 }

    func setDocumentZoom(_ zoom: Double) {
        documentZoom = zoom
        applyZoom()
    }

    func setPreviewZoom(_ zoom: Double?) {
        previewZoom = zoom
        applyZoom()
    }

    var fittedPreviewZoom: Double {
        guard let previewSize else { return 1 }
        var viewport = webView.bounds.size
        if #available(macOS 26, *) { viewport.height -= webView.obscuredContentInsets.top }
        return fit(previewSize, in: viewport)
    }

    var minimumPreviewZoom: Double { min(zoomRange.lowerBound, fittedPreviewZoom / 2) }

    private func fit(_ size: CGSize, in viewport: CGSize) -> Double {
        guard viewport.width > 2, viewport.height > 2 else { return 1 }
        // Leave room for the image border and WebKit's viewport rounding at fractional zoom.
        return min(1, (viewport.width - 2) / size.width, (viewport.height - 2) / size.height)
    }

    private func applyZoom() {
        let zoom = view == .preview ? previewZoom ?? fittedPreviewZoom : documentZoom
        if webView.pageZoom != zoom { webView.pageZoom = zoom }
    }

    func updatePreviewLayout() {
        if view == .preview, !didSizePreviewWindow, let previewSize,
           let window = webView.window, let screen = window.screen {
            didSizePreviewWindow = true
            let visible = screen.visibleFrame
            let frame = window.frame
            let layout = window.contentLayoutRect
            let chrome = CGSize(width: frame.width - layout.width, height: frame.height - layout.height)
            let scale = fit(previewSize, in: CGSize(width: visible.width - chrome.width, height: visible.height - chrome.height))
            let width = min(visible.width, max(window.minSize.width, ceil(previewSize.width * scale + 2) + chrome.width))
            let height = min(visible.height, max(window.minSize.height, ceil(previewSize.height * scale + 2) + chrome.height))
            let x = min(visible.maxX - width, max(visible.minX, frame.midX - width / 2))
            let y = min(visible.maxY - height, max(visible.minY, frame.midY - height / 2))
            window.setFrame(NSRect(x: x, y: y, width: width, height: height), display: true)
        }
        applyZoom()
    }

    func show(_ view: PageView?) {
        guard let view, view != self.view, views.contains(view) else { return }
        preferredView = view
        self.view = view
        applyZoom()
        requestRender()
    }

    func find(backwards: Bool = false) {
        guard !query.isEmpty else { return }
        findRequests.append(.step(backwards: backwards))
        schedulePageUpdate()
    }

    func retry() {
        triedProcessRecovery = false
        if !loaded { loadPage() }
        watchDirectory()
        watchFile()
        readFile()
    }

    private func loadPage() {
        guard let page else {
            errorMessage = "Rear Window’s display resources are missing. Rebuild or reinstall the app."
            return
        }
        loaded = false
        displayed = false
        findRequests = [.update]
        navigation = webView.loadFileURL(page, allowingReadAccessTo: URL(fileURLWithPath: "/"))
    }

    private func openFile() {
        preferredView = nil
        previewZoom = nil
        previewSize = nil
        didSizePreviewWindow = false
        text = nil
        readError = nil
        pendingChange?.cancel()
        clearDocumentState()
        requestRender()
        watchDirectory()
        watchFile()
        readFile()
    }

    private func readFile() {
        readTask?.cancel()
        readRevision += 1
        guard let fileURL else { return }
        let revision = readRevision
        readTask = Task.detached(priority: .userInitiated) { [weak self] in
            let result = Result { Self.text(of: try Data(contentsOf: fileURL)) }
            guard !Task.isCancelled else { return }
            await self?.didRead(result, revision: revision)
        }
    }

    private func didRead(_ result: Result<String, Error>, revision: Int) {
        guard revision == readRevision else { return }
        switch result {
        case .success(let text):
            // Metadata changes and saves without edits notify too. Don't send the page a large file
            // only for render() to find it unchanged. A failed render can still be retried.
            if text == self.text, readError == nil, errorMessage == nil { return }
            self.text = text
            readError = nil
        case .failure(let error):
            text = nil
            readError = error.localizedDescription
        }
        requestRender()
    }

    private func requestRender() {
        renderRevision += 1
        needsRender = true
        schedulePageUpdate()
    }

    private func schedulePageUpdate() {
        guard loaded, pageTask == nil, needsRender || (displayed && !findRequests.isEmpty) else { return }
        // WebKit returns asynchronously. Keep mutations ordered so a late Find result or an older
        // render cannot restore controls for the wrong query or view.
        pageTask = Task { [weak self] in await self?.updatePage() }
    }

    private func updatePage() async {
        defer {
            pageTask = nil
            schedulePageUpdate()
        }
        while loaded && !Task.isCancelled {
            if needsRender {
                needsRender = false
                displayed = await render(revision: renderRevision)
            } else if displayed && !findRequests.isEmpty {
                await search(findRequests.removeFirst(), query: query)
            } else {
                return
            }
        }
    }

    private func render(revision: Int) async -> Bool {
        guard let fileURL, let text else {
            clearDocumentState()
            errorMessage = readError
            await resetDocument()
            return false
        }
        let arguments = ["text": text, "base": fileURL.absoluteString,
                         "format": (Format(fileURL) ?? .markdown).rawValue,
                         "view": preferredView?.rawValue ?? ""]
        let result = try? await webView.callAsyncJavaScript(
            """
            const result = render(text, base, format, view);
            if (format === 'svg' && result.view === 'preview') result.previewSize = await svgPreviewSize();
            return result;
            """, arguments: arguments, contentWorld: .page)
        guard loaded, revision == renderRevision else { return false }
        guard let shown = result as? [String: Any], let offered = shown["views"] as? [String] else {
            clearDocumentState()
            errorMessage = "The file was read, but the preview could not be rendered."
            await resetDocument()
            return false
        }
        views = offered.compactMap(PageView.init)
        view = (shown["view"] as? String).flatMap(PageView.init)
        if let size = shown["previewSize"] as? [Double], size.count == 2 {
            previewSize = CGSize(width: size[0], height: size[1])
        }
        updatePreviewLayout()
        if preferredView == nil, views.count > 1 { preferredView = view }
        summary = shown["summary"] as? String ?? ""
        errorMessage = nil
        triedProcessRecovery = false
        if findRequests.isEmpty { showFindStatus(shown["found"]) }
        return true
    }

    private func resetDocument() async {
        if findRequests.first != .update { findRequests.insert(.update, at: 0) }
        _ = try? await webView.callAsyncJavaScript("resetDocument()", arguments: [:], contentWorld: .page)
    }

    private func search(_ request: FindRequest, query: String) async {
        let backwards: Bool
        let advance: Bool
        switch request {
        case .update: (backwards, advance) = (false, false)
        case .step(let reverse): (backwards, advance) = (reverse, true)
        }
        let revision = renderRevision
        let result = try? await webView.callAsyncJavaScript(
            "return query ? find(query, backwards, advance) : resetFind()",
            arguments: ["query": query, "backwards": backwards, "advance": advance], contentWorld: .page)
        if loaded, revision == renderRevision, self.query == query { showFindStatus(result) }
    }

    private func showFindStatus(_ result: Any?) {
        guard !query.isEmpty, let position = result as? [Int], position.count == 2 else {
            findStatus = ""
            return
        }
        findStatus = position[1] == 0 ? "No results" : "\(position[0]) of \(position[1])"
    }

    private func clearDocumentState() {
        views = []
        view = nil
        applyZoom()
        summary = ""
        findStatus = ""
    }

    /// A file's text: UTF-8, or UTF-16 with a byte order mark, or else the encoding Windows used for
    /// the user's language before UTF-8, which Excel still saves CSV in (CP949 for Korean).
    nonisolated static func text(of data: Data) -> String {
        let encodings: [String.Encoding]
        if data.starts(with: [0xFF, 0xFE, 0, 0]) || data.starts(with: [0, 0, 0xFE, 0xFF]) {
            encodings = [.utf32]
        } else if data.starts(with: [0xFF, 0xFE]) || data.starts(with: [0xFE, 0xFF]) {
            encodings = [.utf16]
        } else {
            encodings = [.utf8, legacyEncoding]
        }
        for encoding in encodings {
            if let text = String(data: data, encoding: encoding) { return text }
        }
        return String(decoding: data, as: UTF8.self)
    }

    private nonisolated static let legacyEncoding: String.Encoding = {
        let codePages: [(language: String, codePage: UInt32)] = [("ko", 949), ("ja", 932), ("zh-Hans", 936), ("zh-Hant", 950)]
        let codePage = Locale.preferredLanguages.lazy.compactMap { preferred in
            codePages.first { preferred.hasPrefix($0.language) }?.codePage
        }.first ?? 1252
        return String.Encoding(rawValue: CFStringConvertEncodingToNSStringEncoding(CFStringConvertWindowsCodepageToEncoding(codePage)))
    }()

    private struct FileIdentity: Equatable {
        let device: dev_t
        let inode: ino_t

        init(_ metadata: stat) {
            device = metadata.st_dev
            inode = metadata.st_ino
        }
    }

    private func watchDirectory() {
        directoryWatcher?.cancel()
        directoryWatcher = nil
        guard let directory = fileURL?.deletingLastPathComponent(), let fd = openForWatching(directory) else { return }
        directoryWatcher = watch(fd, events: [.write, .delete, .rename, .revoke]) { [weak self] in
            guard let self, let fileURL else { return }
            var metadata = stat()
            let current = stat(fileURL.path, &metadata) == 0 ? FileIdentity(metadata) : nil
            if current != watchedFile { fileChanged() }
        }
    }

    private func watchFile() {
        fileWatcher?.cancel()
        fileWatcher = nil
        watchedFile = nil
        guard let fileURL, let fd = openForWatching(fileURL) else { return }
        var metadata = stat()
        if fstat(fd, &metadata) == 0 { watchedFile = FileIdentity(metadata) }
        fileWatcher = watch(fd, events: [.write, .extend, .attrib, .delete, .rename, .revoke]) { [weak self] in
            self?.fileChanged()
        }
    }

    private func openForWatching(_ url: URL) -> CInt? {
        let fd = open(url.path, O_EVTONLY | O_CLOEXEC)
        return fd >= 0 ? fd : nil
    }

    private func watch(_ fd: CInt, events: DispatchSource.FileSystemEvent,
                       onChange: @escaping @MainActor @Sendable () -> Void) -> DispatchSourceFileSystemObject {
        let source = DispatchSource.makeFileSystemObjectSource(fileDescriptor: fd, eventMask: events, queue: .main)
        source.setEventHandler { MainActor.assumeIsolated { onChange() } }
        source.setCancelHandler { close(fd) }
        source.resume()
        return source
    }

    private func fileChanged() {
        pendingChange?.cancel()
        pendingChange = Task { [weak self] in
            // Wait for the editor to finish, then attach to the new inode after an atomic save.
            try? await Task.sleep(for: .milliseconds(100))
            guard !Task.isCancelled, let self else { return }
            watchFile()
            readFile()
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard navigation === self.navigation else { return }
        loaded = true
        requestRender()
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        pageLoadFailed(navigation)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        pageLoadFailed(navigation)
    }

    private func pageLoadFailed(_ navigation: WKNavigation?) {
        guard navigation === self.navigation else { return }
        loaded = false
        displayed = false
        clearDocumentState()
        errorMessage = "Rear Window’s display page could not be loaded."
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        loaded = false
        displayed = false
        renderRevision += 1
        if !triedProcessRecovery {
            triedProcessRecovery = true
            loadPage()
        } else {
            clearDocumentState()
            errorMessage = "The rendering process stopped unexpectedly."
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let url = action.request.url else { return .cancel }
        if action.navigationType != .linkActivated {
            return action.targetFrame?.isMainFrame == true && url == page ? .allow : .cancel
        }
        guard action.sourceFrame.isMainFrame, webView.url == page else { return .cancel }
        switch url.scheme {
        case "http", "https", "mailto":
            NSWorkspace.shared.open(url)
        case "file" where url.host == nil || url.host == "" || url.host == "localhost":
            let target = URL(fileURLWithPath: url.path)
            if Format(target) != nil && !target.hasDirectoryPath {
                Task {
                    do { _ = try await NSDocumentController.shared.openDocument(withContentsOf: target, display: true) }
                    catch { NSApp.presentError(error) }
                }
            } else {
                NSWorkspace.shared.activateFileViewerSelecting([target])
            }
        default:
            break
        }
        return .cancel
    }
}
