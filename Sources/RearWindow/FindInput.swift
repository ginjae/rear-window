import SwiftUI

/// A toolbar lives in a separate native host from the document. Focus its actual field on every
/// Find request, even when WebKit took first responder without updating SwiftUI's focus state.
struct FindInput: NSViewRepresentable {
    @Binding var text: String
    let focusRequest: Int
    let onSubmit: () -> Void
    let onCancel: () -> Void

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeNSView(context: Context) -> FindTextField {
        let field = FindTextField()
        field.isBordered = false
        field.drawsBackground = false
        field.focusRingType = .none
        field.font = .systemFont(ofSize: NSFont.systemFontSize)
        field.placeholderString = "Find"
        field.setAccessibilityLabel("Find")
        field.identifier = NSUserInterfaceItemIdentifier("find-input")
        field.cell?.usesSingleLineMode = true
        field.setContentHuggingPriority(.defaultLow, for: .horizontal)
        field.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        field.delegate = context.coordinator
        return field
    }

    func updateNSView(_ field: FindTextField, context: Context) {
        context.coordinator.parent = self
        // Match-count updates must not reset the caret or interrupt text composition.
        if field.stringValue != text { field.stringValue = text }
        field.requestFocus(focusRequest)
    }

    final class Coordinator: NSObject, NSTextFieldDelegate {
        var parent: FindInput
        init(_ parent: FindInput) { self.parent = parent }

        func controlTextDidChange(_ notification: Notification) {
            guard let field = notification.object as? NSTextField else { return }
            parent.text = field.stringValue
        }

        func control(_ control: NSControl, textView: NSTextView, doCommandBy commandSelector: Selector) -> Bool {
            switch commandSelector {
            case #selector(NSResponder.insertNewline(_:)): parent.onSubmit()
            case #selector(NSResponder.cancelOperation(_:)): parent.onCancel()
            default: return false
            }
            return true
        }
    }
}

final class FindTextField: NSTextField {
    private var requestedFocus = 0
    private var handledFocus = 0

    func requestFocus(_ request: Int) {
        requestedFocus = request
        focusIfNeeded()
    }

    override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        focusIfNeeded()
    }

    private func focusIfNeeded() {
        guard requestedFocus != handledFocus, let window, window.makeFirstResponder(self) else { return }
        selectText(nil)
        handledFocus = requestedFocus
    }
}
