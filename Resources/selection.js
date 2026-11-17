// Keep WebKit's mouse, keyboard and accessibility selection. Paint its text one node at a time:
// native cross-block selection also fills paragraph margins and the unused width of the page.
// Custom Highlights do not change the selection endpoints or the clipboard mapping.

// WebKit omits Custom Highlights in anonymous inline boxes, such as a list item's text before a
// nested list. Give just those text nodes a real inline parent. Spans keep text, layout and source
// tracing intact. Preserve both endpoints if lazy content is added during an existing selection.
function prepareSelection(roots = [content]) {
  if (!CSS.highlights || typeof Highlight === "undefined") return;
  const parents = new Set();
  for (const root of roots) {
    if (root.nodeType === Node.TEXT_NODE) parents.add(root.parentElement);
    else if (root.nodeType === Node.ELEMENT_NODE) {
      parents.add(root);
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) parents.add(walker.currentNode.parentElement);
    }
  }
  const selection = getSelection();
  const endpoints = selection.rangeCount ? [selection.anchorNode, selection.anchorOffset, selection.focusNode, selection.focusOffset] : null;
  let changed = false;
  for (const parent of parents) {
    if (!parent?.isConnected || !content.contains(parent) || parent.closest(".katex, .katex-error, script, style")) continue;
    const text = [...parent.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE && node.data.trim());
    if (!text.length) continue;
    const anonymous = /^(inline-)?(flex|grid)$/.test(getComputedStyle(parent).display) ||
      [...parent.children].some((el) => !/^(inline|contents|none)/.test(getComputedStyle(el).display));
    if (!anonymous) continue;
    for (const node of text) {
      const span = document.createElement("span");
      node.replaceWith(span);
      span.append(node);
      changed = true;
    }
  }
  if (changed && endpoints?.[0].isConnected && endpoints[2].isConnected) selection.setBaseAndExtent(...endpoints);
}

function paintSelection() {
  const selection = getSelection();
  const range = selection.rangeCount && !selection.isCollapsed ? selection.getRangeAt(0) : null;
  paintMathSelection(range);
  for (const atom of content.querySelectorAll(".size, img")) {
    const whole = document.createRange();
    whole.selectNode(atom);
    atom.classList.toggle("selection-atom", !!range &&
      range.compareBoundaryPoints(Range.START_TO_START, whole) <= 0 &&
      range.compareBoundaryPoints(Range.END_TO_END, whole) >= 0);
  }
  if (!CSS.highlights || typeof Highlight === "undefined") return; // macOS 14's original WebKit

  const highlight = new Highlight();
  highlight.priority = 1; // selection stays legible over Find highlights
  if (range && range.intersectsNode(content)) {
    const root = range.commonAncestorContainer;
    const within = content.contains(root) ? root : content;
    const add = (node) => {
      if (!node.length || node.parentElement.closest(".katex, .katex-error, script, style")) return;
      const part = dataSelectionPart(range, node);
      if (!part.collapsed) highlight.add(part);
    };
    if (within.nodeType === Node.TEXT_NODE) add(within);
    else {
      const walker = document.createTreeWalker(within, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
          if (!range.intersectsNode(node)) return NodeFilter.FILTER_REJECT;
          if (node.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
          return node.matches(".katex, .katex-error, script, style") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
        },
      });
      while (walker.nextNode()) add(walker.currentNode);
    }
  }
  // Deleting first also invalidates WebKit's old paint when a selection shrinks or moves.
  CSS.highlights.delete("viewer-selection");
  CSS.highlights.set("viewer-selection", highlight);
  // Enable transparent native paint only after its replacement is ready. Older WebKit keeps its
  // normal selection, and a selection outside the document keeps the browser's normal appearance.
  document.documentElement.classList.toggle("custom-selection", !!range && range.intersectsNode(content));
}

document.addEventListener("selectionchange", paintSelection);
// AppKit moves focus out of the page when the user enters Find or switches windows.
const selectionFocus = () => document.documentElement.classList.toggle("selection-inactive", !document.hasFocus());
addEventListener("focus", selectionFocus);
addEventListener("blur", selectionFocus);
selectionFocus();
// Paged rows, details and a file refresh can change the selected DOM without changing endpoints.
new MutationObserver((changes) => {
  prepareSelection(changes.flatMap((change) => [change.target, ...change.addedNodes]));
  paintSelection();
}).observe(content, { childList: true, subtree: true });
content.addEventListener("toggle", paintSelection, true);
// Marks the formulas the selection covers so style.css can highlight each as one box.
function paintMathSelection(range) {
  for (const formula of content.querySelectorAll(".katex, .katex-error")) {
    if (!range || !range.intersectsNode(formula)) {
      formula.classList.remove("selected");
      continue;
    }
    // containsNode/intersectsNode also match an endpoint just inside an empty formula boundary.
    // Paint only if the range actually covers some of the visible formula's text.
    const visible = formula.querySelector(".katex-html") ?? formula;
    const whole = document.createRange();
    whole.selectNodeContents(visible);
    // Rules, diagrams and spacing commands may have no text nodes at all.
    let selected = range.compareBoundaryPoints(Range.START_TO_START, whole) <= 0 && range.compareBoundaryPoints(Range.END_TO_END, whole) >= 0;
    const walker = document.createTreeWalker(visible, NodeFilter.SHOW_TEXT);
    while (!selected && walker.nextNode()) {
      const node = walker.currentNode;
      if (node.length && range.comparePoint(node, node.length) > -1 && range.comparePoint(node, 0) < 1) {
        const from = range.startContainer === node ? range.startOffset : 0;
        const to = range.endContainer === node ? range.endOffset : node.length;
        const textRange = document.createRange();
        textRange.selectNodeContents(node);
        if (to > from && range.compareBoundaryPoints(Range.END_TO_START, textRange) < 0 && range.compareBoundaryPoints(Range.START_TO_END, textRange) > 0) {
          selected = true;
          break;
        }
      }
    }
    formula.classList.toggle("selected", selected);
  }
}
