import WebKit

/// Route both Edit > Select All and Command-A through the page, so paged views can distinguish
/// selecting the entire file from dragging across just the rows currently drawn.
final class SelectionWebView: WKWebView {
    override init(frame: NSRect, configuration: WKWebViewConfiguration) {
        configuration.userContentController.addScriptMessageHandler(CodeClipboard(), contentWorld: .page, name: "copyCode")
        super.init(frame: frame, configuration: configuration)
    }

    required init?(coder: NSCoder) {
        super.init(coder: coder)
        configuration.userContentController.addScriptMessageHandler(CodeClipboard(), contentWorld: .page, name: "copyCode")
    }

    override func selectAll(_ sender: Any?) {
        evaluateJavaScript("selectAllContent()", completionHandler: nil)
    }
}

/// Local-file WebKit pages don't consistently have the browser Clipboard API. A small handler
/// writes code directly, without changing the document's selection or entering the Copy responder.
/// It holds no web view reference, so the user content controller cannot keep a window alive.
@MainActor private final class CodeClipboard: NSObject, WKScriptMessageHandlerWithReply {
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping @MainActor @Sendable (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame, let text = message.body as? String else {
            replyHandler(nil, "Invalid code copy request")
            return
        }
        NSPasteboard.general.clearContents()
        replyHandler(NSPasteboard.general.setString(text, forType: .string), nil)
    }
}
