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
/// The zoom level is shared by every window and remembered between launches.
struct ViewerCommands: Commands {
    @AppStorage("zoom") private var zoom = 1.0
    @FocusedObject private var viewer: Viewer?

    var body: some Commands {
        CommandGroup(after: .pasteboard) {
            Menu("Find") {
                Button("Find…") { viewer?.focusSearch() }.keyboardShortcut("f")
                Button("Find Next") { viewer?.find() }.keyboardShortcut("g")
                Button("Find Previous") { viewer?.find(backwards: true) }.keyboardShortcut("g", modifiers: [.command, .shift])
            }
            .disabled(viewer == nil)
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
            Button("Actual Size") { zoom = 1 }.keyboardShortcut("0")
                .disabled(zoom == 1)
            Button("Zoom In") { zoom = zoomed(zoom, by: 0.1) }.keyboardShortcut("+")
                .disabled(zoom >= zoomRange.upperBound)
            Button("Zoom Out") { zoom = zoomed(zoom, by: -0.1) }.keyboardShortcut("-")
                .disabled(zoom <= zoomRange.lowerBound)
        }
    }
}

private let zoomRange = 0.5...3.0

func zoomed(_ zoom: Double, by step: Double) -> Double {
    min(zoomRange.upperBound, max(zoomRange.lowerBound, ((zoom + step) * 10).rounded() / 10))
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
    case table, tree, source, preview

    var title: String { rawValue.capitalized }
    var menuTitle: String { "as \(title)" } // as Finder's View menu has "as Icons", "as List"
    var symbol: String {
        switch self {
        case .table: "tablecells"
        case .tree: "list.bullet.indent"
        case .source: "chevron.left.forwardslash.chevron.right"
        case .preview: "photo"
        }
    }
}

/// One document window: the page under a toolbar holding the view picker for data files, the zoom
/// buttons, and a search field.
struct ViewerWindow: View {
    let fileURL: URL?
    @StateObject private var viewer = Viewer()
    @AppStorage("zoom") private var zoom = 1.0

    var body: some View {
        WebView(webView: viewer.webView)
            .underToolbar(viewer.webView)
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
                        Button("Zoom Out", systemImage: "minus.magnifyingglass") { zoom = zoomed(zoom, by: -0.1) }
                            .disabled(zoom <= zoomRange.lowerBound)
                        Divider().frame(height: 16)
                        Button("Actual Size", systemImage: "1.magnifyingglass") { zoom = 1 }
                            .disabled(zoom == 1)
                        Divider().frame(height: 16)
                        Button("Zoom In", systemImage: "plus.magnifyingglass") { zoom = zoomed(zoom, by: 0.1) }
                            .disabled(zoom >= zoomRange.upperBound)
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
            .onChange(of: viewer.query) { viewer.find() }
            .focusedSceneObject(viewer)
            .onChange(of: fileURL, initial: true) { viewer.fileURL = fileURL }
            .onChange(of: zoom, initial: true) { viewer.webView.pageZoom = zoom }
            .background {
                // The menu shows ⌘+ (Shift-=); this also accepts plain ⌘=, which is what most people press.
                Button("Zoom In") { zoom = zoomed(zoom, by: 0.1) }.keyboardShortcut("=").opacity(0).accessibilityHidden(true)
                    .disabled(zoom >= zoomRange.upperBound)
            }
    }
}

extension View {
    /// On macOS 26 and later, the page runs under the Liquid Glass toolbar and scrolls beneath it.
    /// obscuredContentInsets tells the web view how much the toolbar covers, so the page still
    /// starts below it.
    @ViewBuilder func underToolbar(_ webView: WKWebView) -> some View {
        if #available(macOS 26, *) {
            GeometryReader { proxy in
                ignoresSafeArea(edges: .top)
                    .onChange(of: proxy.safeAreaInsets.top, initial: true) { _, top in
                        webView.obscuredContentInsets = NSEdgeInsets(top: top, left: 0, bottom: 0, right: 0)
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
    private static let page = Bundle.main.url(forResource: "index", withExtension: "html")!

    let webView = SelectionWebView()
    var fileURL: URL? { didSet { if fileURL != oldValue { watch(); render() } } }
    @Published var query = "" // an empty query clears the highlights and the count
    @Published private(set) var findStatus = ""
    @Published private(set) var focusRequests = 0
    @Published private(set) var summary = "" // for the window's subtitle, like "1,204 rows, 8 columns"
    @Published private(set) var views: [PageView] = [] // what the file can be shown as; none for Markdown
    @Published private(set) var view: PageView?
    private var loaded = false
    private var pending: Task<Void, Error>?
    private nonisolated(unsafe) var watcher: DispatchSourceFileSystemObject?

    override init() {
        super.init()
        webView.navigationDelegate = self
        webView.setValue(false, forKey: "drawsBackground") // show the window background, no white flash in dark mode
        webView.loadFileURL(Self.page, allowingReadAccessTo: URL(fileURLWithPath: "/")) // "/" so documents can show local images
    }

    deinit { watcher?.cancel() }

    func focusSearch() { focusRequests += 1 }

    func show(_ view: PageView?) {
        guard let view, view != self.view, views.contains(view) else { return }
        self.view = view
        render()
    }

    /// Moves to the next (or previous) match of `query`, highlighting all of them.
    func find(backwards: Bool = false) {
        let query = query
        Task {
            let result = try? await webView.callAsyncJavaScript(
                "return find(query, backwards)", arguments: ["query": query, "backwards": backwards], contentWorld: .page)
            showFindStatus(result)
        }
    }

    private func showFindStatus(_ result: Any?) {
        guard let position = result as? [Int], position.count == 2 else { return }
        findStatus = query.isEmpty ? "" : position[1] == 0 ? "No results" : "\(position[0]) of \(position[1])"
    }

    private func render() {
        guard loaded, let fileURL, let data = try? Data(contentsOf: fileURL) else { return }
        let arguments = ["text": Self.text(of: data), "base": fileURL.absoluteString,
                         "format": (Format(fileURL) ?? .markdown).rawValue, "view": view?.rawValue ?? ""]
        Task {
            let result = try? await webView.callAsyncJavaScript(
                "return render(text, base, format, view)", arguments: arguments, contentWorld: .page)
            guard let shown = result as? [String: Any] else { return }
            views = (shown["views"] as? [String] ?? []).compactMap(PageView.init)
            view = (shown["view"] as? String).flatMap(PageView.init)
            summary = shown["summary"] as? String ?? ""
            showFindStatus(shown["found"])
        }
    }

    /// A file's text: UTF-8, or UTF-16 with a byte order mark, or else the encoding Windows used for
    /// the user's language before UTF-8, which Excel still saves CSV in (CP949 for Korean).
    static func text(of data: Data) -> String {
        let encodings = data.starts(with: [0xFF, 0xFE]) || data.starts(with: [0xFE, 0xFF]) ? [.utf16] : [.utf8, legacyEncoding]
        for encoding in encodings {
            if let text = String(data: data, encoding: encoding) { return text }
        }
        return String(decoding: data, as: UTF8.self)
    }

    private static let legacyEncoding: String.Encoding = {
        let codePages: [(language: String, codePage: UInt32)] = [("ko", 949), ("ja", 932), ("zh-Hans", 936), ("zh-Hant", 950)]
        let codePage = Locale.preferredLanguages.lazy.compactMap { preferred in
            codePages.first { preferred.hasPrefix($0.language) }?.codePage
        }.first ?? 1252 // Western European
        return String.Encoding(rawValue: CFStringConvertEncodingToNSStringEncoding(CFStringConvertWindowsCodepageToEncoding(codePage)))
    }()

    private func watch() {
        watcher?.cancel()
        watcher = nil
        guard let fileURL else { return }
        let fd = open(fileURL.path, O_EVTONLY)
        guard fd >= 0 else { return }
        let source = DispatchSource.makeFileSystemObjectSource(
            fileDescriptor: fd, eventMask: [.write, .extend, .delete, .rename], queue: .main)
        source.setEventHandler { [weak self] in MainActor.assumeIsolated { self?.fileChanged() } }
        source.setCancelHandler { close(fd) }
        source.resume()
        watcher = source
    }

    private func fileChanged() {
        pending?.cancel()
        pending = Task {
            try await Task.sleep(for: .milliseconds(100)) // let the editor finish writing; also merges bursts of events
            watch() // editors that save atomically replace the file, so watch whatever is at the path now
            render()
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        loaded = true
        render()
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let url = action.request.url else { return .cancel }
        // Only our own page loads in the view; nothing in a document can navigate it away.
        guard action.navigationType == .linkActivated else { return url == Self.page ? .allow : .cancel }
        switch url.scheme {
        case "http", "https", "mailto":
            NSWorkspace.shared.open(url)
        case "file" where Format(url) != nil:
            _ = try? await NSDocumentController.shared.openDocument(withContentsOf: url, display: true)
        case "file":
            NSWorkspace.shared.activateFileViewerSelecting([url]) // reveal, never launch, other local files
        default:
            break
        }
        return .cancel
    }
}
