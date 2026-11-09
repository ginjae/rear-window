import SwiftUI
import UniformTypeIdentifiers
import WebKit

@main
struct RearWindowApp: App {
    var body: some Scene {
        DocumentGroup(viewing: MarkdownFile.self) { file in
            ViewerWindow(fileURL: file.fileURL)
                .frame(minWidth: 480, minHeight: 360)
        }
        .defaultSize(width: 860, height: 960)
    }
}

/// A read-only Markdown document. The window reads and watches the file itself (see Viewer),
/// so this type only tells DocumentGroup which files it opens.
struct MarkdownFile: FileDocument {
    static let readableContentTypes = [UTType(importedAs: "net.daringfireball.markdown"), .plainText]

    init(configuration: ReadConfiguration) throws {}

    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper {
        throw CocoaError(.fileWriteNoPermission)
    }
}

/// One document window.
struct ViewerWindow: View {
    let fileURL: URL?
    @StateObject private var viewer = Viewer()

    var body: some View {
        WebView(webView: viewer.webView)
            .onChange(of: fileURL, initial: true) { viewer.fileURL = fileURL }
    }
}

struct WebView: NSViewRepresentable {
    let webView: WKWebView
    func makeNSView(context: Context) -> WKWebView { webView }
    func updateNSView(_ view: WKWebView, context: Context) {}
}

/// Owns a window's web view: renders the file into Resources/index.html, renders it again
/// whenever the file changes, and opens clicked links outside the viewer.
@MainActor
final class Viewer: NSObject, ObservableObject, WKNavigationDelegate {
    private static let page = Bundle.main.url(forResource: "index", withExtension: "html")!

    let webView = WKWebView()
    var fileURL: URL? { didSet { if fileURL != oldValue { watch(); render() } } }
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

    private func render() {
        guard loaded, let fileURL, let data = try? Data(contentsOf: fileURL) else { return }
        let arguments = ["markdown": String(decoding: data, as: UTF8.self), "base": fileURL.absoluteString]
        webView.callAsyncJavaScript("render(markdown, base)", arguments: arguments, in: nil, in: .page)
    }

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
        case "file" where ["md", "markdown"].contains(url.pathExtension.lowercased()):
            _ = try? await NSDocumentController.shared.openDocument(withContentsOf: url, display: true)
        case "file":
            NSWorkspace.shared.activateFileViewerSelecting([url]) // reveal, never launch, other local files
        default:
            break
        }
        return .cancel
    }
}
