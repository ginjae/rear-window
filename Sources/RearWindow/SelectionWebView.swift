import WebKit

/// Route both Edit > Select All and Command-A through the page, so paged views can distinguish
/// selecting the entire file from dragging across just the rows currently drawn.
final class SelectionWebView: WKWebView {
    override func selectAll(_ sender: Any?) {
        evaluateJavaScript("selectAllContent()", completionHandler: nil)
    }
}
