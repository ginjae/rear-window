import SwiftUI
import UniformTypeIdentifiers
import WebKit

@main
struct RearWindowApp: App {
    var body: some Scene {
        DocumentGroup(viewing: MarkdownFile.self) { file in
            MarkdownView(markdown: file.document.text, fileURL: file.fileURL)
                .frame(minWidth: 480, minHeight: 360)
        }
        .defaultSize(width: 860, height: 960)
    }
}

/// A read-only Markdown document. DocumentGroup handles opening, recents and window titles.
struct MarkdownFile: FileDocument {
    static let readableContentTypes = [UTType(importedAs: "net.daringfireball.markdown"), .plainText]
    let text: String

    init(configuration: ReadConfiguration) throws {
        text = String(decoding: configuration.file.regularFileContents ?? Data(), as: UTF8.self)
    }

    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper {
        throw CocoaError(.fileWriteNoPermission)
    }
}

/// Renders Markdown in a WKWebView with the bundled marked.js parser.
struct MarkdownView: NSViewRepresentable {
    let markdown: String
    let fileURL: URL?

    func makeNSView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.userContentController.addUserScript(
            WKUserScript(source: Self.resource("marked.js"), injectionTime: .atDocumentStart, forMainFrameOnly: true))
        let view = WKWebView(frame: .zero, configuration: config)
        view.navigationDelegate = context.coordinator
        view.setValue(false, forKey: "drawsBackground") // show the window background, no white flash in dark mode
        return view
    }

    func updateNSView(_ view: WKWebView, context: Context) {
        let coordinator = context.coordinator
        guard coordinator.rendered != markdown else { return }
        coordinator.rendered = markdown
        // loadHTMLString can't read local files, so load the page from a temp file instead;
        // <base href> still resolves relative image paths next to the Markdown file.
        try? html.write(to: coordinator.page, atomically: true, encoding: .utf8)
        view.loadFileURL(coordinator.page, allowingReadAccessTo: URL(fileURLWithPath: "/"))
    }

    func makeCoordinator() -> Coordinator { Coordinator() }

    private var html: String {
        // JSON-encode the Markdown and escape "<" so nothing in it can close the <script> tag.
        let source = String(decoding: (try? JSONEncoder().encode(markdown)) ?? Data("\"\"".utf8), as: UTF8.self)
            .replacingOccurrences(of: "<", with: "\\u003c")
        let nonce = UUID().uuidString
        return """
        <!doctype html>
        <meta charset="utf-8">
        <meta name="color-scheme" content="light dark">
        <base href="\(fileURL?.absoluteString ?? "")">
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-\(nonce)'; \
        style-src 'unsafe-inline'; img-src * data: file:; media-src * file:">
        <style>\(Self.resource("style.css"))</style>
        <article id="content"></article>
        <script nonce="\(nonce)">
          const md = \(source).replace(/^---\\r?\\n[\\s\\S]*?\\r?\\n---\\r?\\n/, ""); // drop YAML front matter
          content.innerHTML = marked.parse(md);
          for (const h of content.querySelectorAll("h1, h2, h3, h4, h5, h6"))
            h.id ||= h.textContent.trim().toLowerCase().replace(/[^\\p{L}\\p{N}\\s_-]/gu, "").replace(/\\s/g, "-");
          addEventListener("click", (e) => { // <base> points #links at the .md file, so scroll here instead
            const a = e.target.closest('a[href^="#"]');
            if (a) { e.preventDefault(); document.getElementById(decodeURIComponent(a.hash.slice(1)))?.scrollIntoView(); }
          });
        </script>
        """
    }

    private static func resource(_ name: String) -> String {
        Bundle.main.url(forResource: name, withExtension: nil).flatMap { try? String(contentsOf: $0, encoding: .utf8) } ?? ""
    }
}

/// Owns a window's rendered page and opens clicked links outside the viewer.
@MainActor
final class Coordinator: NSObject, WKNavigationDelegate {
    let page = FileManager.default.temporaryDirectory.appendingPathComponent("rear-window-\(UUID().uuidString).html")
    var rendered: String?

    deinit { try? FileManager.default.removeItem(at: page) }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard action.navigationType == .linkActivated, let url = action.request.url else { return .allow }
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
