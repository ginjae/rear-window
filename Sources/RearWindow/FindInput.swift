import SwiftUI

/// A toolbar lives in a separate native host from the document. Focus its actual field on every
/// Find request, even when WebKit took first responder without updating SwiftUI's focus state.
struct FindInput: NSViewRepresentable {
    @Binding var text: String
    let focusRequest: Int
    let focusRing: FindFocusRingView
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
        focusRing.field = field
        field.focusRing = focusRing
        return field
    }

    func updateNSView(_ field: FindTextField, context: Context) {
        context.coordinator.parent = self
        field.isEnabled = context.environment.isEnabled
        // Match-count updates must not reset the caret or interrupt text composition.
        if field.stringValue != text { field.stringValue = text }
        field.requestFocus(focusRequest)
    }

    final class Coordinator: NSObject, NSTextFieldDelegate {
        var parent: FindInput
        init(_ parent: FindInput) { self.parent = parent }

        func controlTextDidBeginEditing(_ notification: Notification) {
            parent.focusRing.needsDisplay = true
        }

        func controlTextDidEndEditing(_ notification: Notification) {
            parent.focusRing.needsDisplay = true
        }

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

/// Draw the system focus ring around the whole search capsule, including its icon and count.
/// Visibility follows AppKit's actual editor and key window, rather than a separate focus flag.
struct FindFocusRing: NSViewRepresentable {
    let view: FindFocusRingView
    func makeNSView(context: Context) -> FindFocusRingView { view }
    func updateNSView(_ view: FindFocusRingView, context: Context) { view.needsDisplay = true }
}

final class FindFocusRingView: NSView {
    weak var field: NSTextField?

    override func hitTest(_ point: NSPoint) -> NSView? { nil }

    override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        NotificationCenter.default.removeObserver(self)
        if let window {
            for name in [NSWindow.didBecomeKeyNotification, NSWindow.didResignKeyNotification] {
                NotificationCenter.default.addObserver(self, selector: #selector(focusChanged), name: name, object: window)
            }
        }
        needsDisplay = true
    }

    @objc private func focusChanged(_ notification: Notification) { needsDisplay = true }

    override func draw(_ dirtyRect: NSRect) {
        guard window?.isKeyWindow == true, let editor = field?.currentEditor(),
              window?.firstResponder === editor else { return }
        let capsule = bounds.insetBy(dx: 4, dy: 4)
        NSFocusRingPlacement.only.set()
        NSBezierPath(roundedRect: capsule, xRadius: capsule.height / 2, yRadius: capsule.height / 2).fill()
    }
}

final class FindTextField: NSTextField {
    weak var focusRing: FindFocusRingView?
    private var requestedFocus = 0
    private var handledFocus = 0
    private var inputCursorArea: NSTrackingArea?

    override func updateTrackingAreas() {
        if let inputCursorArea { removeTrackingArea(inputCursorArea) }
        super.updateTrackingAreas()
        // The borderless toolbar host does not reliably provide the text field's cursor.
        // AppKit tracks the visible input bounds and restores the cursor when it leaves.
        let area = NSTrackingArea(rect: .zero, options: [.cursorUpdate, .activeInKeyWindow, .inVisibleRect],
                                  owner: self, userInfo: nil)
        addTrackingArea(area)
        inputCursorArea = area
    }

    override func cursorUpdate(with event: NSEvent) {
        if isEnabled && isEditable {
            NSCursor.iBeam.set()
        } else {
            super.cursorUpdate(with: event)
        }
    }

    // Editing notifications start with the first typed character. Redraw on focus itself too,
    // whether it comes from a click, keyboard navigation, or the Find command.
    override func becomeFirstResponder() -> Bool {
        let accepted = super.becomeFirstResponder()
        focusRing?.needsDisplay = true
        return accepted
    }

    override func mouseDown(with event: NSEvent) {
        super.mouseDown(with: event)
        focusRing?.needsDisplay = true
    }

    override func selectText(_ sender: Any?) {
        super.selectText(sender)
        focusRing?.needsDisplay = true
    }

    func requestFocus(_ request: Int) {
        requestedFocus = request
        focusIfNeeded()
    }

    override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        focusIfNeeded()
    }

    private func focusIfNeeded() {
        guard isEnabled, requestedFocus != handledFocus, let window, window.makeFirstResponder(self) else { return }
        selectText(nil)
        handledFocus = requestedFocus
    }
}
