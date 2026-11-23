// Keep WebKit's mouse, keyboard and accessibility selection. Paint its text one node at a time:
// native cross-block selection also fills paragraph margins and the unused width of the page.
// Custom Highlights do not change the selection endpoints or the clipboard mapping.
//
// Highlights hold StaticRanges, and the checks below compare boundary points instead of making
// Ranges: WebKit updates every live Range on each DOM change, so the tens of thousands a long
// document's selection or Find makes would slow every later change, even copying, by seconds.

const UNPAINTED = ".katex, .katex-error, script, style"; // formulas are painted whole, by class

// The [start, end) offsets of text node `node` that `range` covers, or null when it covers none.
function coveredOffsets(range, node) {
  let start = 0, end = node.length;
  // An endpoint outside a text node can't fall between its characters: either all or none is in range.
  if (node === range.startContainer) start = range.startOffset;
  else if (range.comparePoint(node, 0) < 0) return null;
  if (node === range.endContainer) end = range.endOffset;
  else if (range.comparePoint(node, end) > 0) return null;
  return start < end ? [start, end] : null;
}

// Whether `range` takes in all of node's contents.
const coversContents = (range, node) =>
  range.comparePoint(node, 0) === 0 && range.comparePoint(node, node.childNodes.length) === 0;

// Whether `range` takes in the node itself, from just before it to just after it.
function coversNode(range, node) {
  const parent = node.parentNode;
  if (!parent) return false;
  const index = Array.prototype.indexOf.call(parent.childNodes, node);
  return range.comparePoint(parent, index) === 0 && range.comparePoint(parent, index + 1) === 0;
}

// WebKit omits Custom Highlights in anonymous inline boxes, such as a list item's text before a
// nested list. Give just those text nodes a real inline parent. Spans keep text, layout and source
// tracing intact. Preserve both endpoints if lazy content is added during an existing selection.
// roots are walked whole; parents are checked themselves, for a change to their own children.
function prepareSelection(roots = [content], parents = new Set()) {
  if (!CSS.highlights || typeof Highlight === "undefined") return;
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
    if (!parent?.isConnected || !content.contains(parent) || parent.closest(UNPAINTED)) continue;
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

// After render() replaces the page: prepare and paint it now, rather than again when the
// observer below reports the replacement.
function prepareContent() {
  prepareSelection();
  selectionObserver.takeRecords();
  paintSelection();
}

// The next node in document order after node and everything in it.
function nodeAfter(node) {
  while (node && !node.nextSibling) node = node.parentNode;
  return node?.nextSibling ?? null;
}

// The formulas and generated labels painted whole, by class, so they can be unpainted.
let paintedWhole = new Set();

// Paints the selection: its text one node at a time, and formulas, folded sizes and images whole.
// Walks the nodes from one end of the selection to the other rather than testing nodes against
// it: WebKit compares a node with a range by counting the siblings before it and before each
// ancestor, so testing every block of a long document would take each drag step a while.
function paintSelection() {
  const selection = getSelection();
  const selected = selection.rangeCount && !selection.isCollapsed ? selection.getRangeAt(0) : null;
  // A selection outside the document keeps the browser's normal appearance.
  const range = selected?.intersectsNode(content) ? selected : null;
  const highlights = CSS.highlights && typeof Highlight !== "undefined"; // not macOS 14's original WebKit
  const ranges = [], whole = new Set();
  if (range) {
    const { startContainer: sc, startOffset: so, endContainer: ec, endOffset: eo } = range;
    // The first node in the selection, and the first one past it.
    let node = !content.contains(sc) ? content : sc instanceof CharacterData ? sc : sc.childNodes[so] ?? nodeAfter(sc);
    const stop = !content.contains(ec) ? nodeAfter(content) : ec instanceof CharacterData ? nodeAfter(ec) : ec.childNodes[eo] ?? nodeAfter(ec);
    const inside = (element) => element.contains(ec); // the selection ends within it
    // An end within a formula selects it only if it takes in some of its visible text.
    const partly = (formula) => {
      const visible = formula.querySelector(".katex-html") ?? formula;
      if (coversContents(range, visible)) return true; // rules and spacing may have no text at all
      const walker = document.createTreeWalker(visible, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) if (coveredOffsets(range, walker.currentNode)) return true;
      return false;
    };
    const skip = node?.parentElement?.closest(UNPAINTED);
    if (skip && content.contains(skip)) {
      if (skip.matches(".katex, .katex-error") && partly(skip)) whole.add(skip);
      node = inside(skip) ? null : nodeAfter(skip);
    }
    while (node && node !== stop) {
      if (node.nodeType === Node.TEXT_NODE) {
        const start = node === sc ? so : 0, end = node === ec ? eo : node.length;
        if (highlights && start < end)
          ranges.push(new StaticRange({ startContainer: node, startOffset: start, endContainer: node, endOffset: end }));
      } else if (node.nodeType === Node.ELEMENT_NODE && node.matches(UNPAINTED)) {
        if (node.matches(".katex, .katex-error") && (!inside(node) || partly(node))) whole.add(node);
        node = inside(node) ? null : nodeAfter(node); // its text is never painted
        continue;
      } else if (node.nodeType === Node.ELEMENT_NODE && node.matches(".size, img") && !inside(node)) {
        whole.add(node);
      }
      node = node.firstChild ?? nodeAfter(node);
    }
  }
  for (const element of paintedWhole) if (!whole.has(element)) element.classList.remove("selected", "selection-atom");
  for (const element of whole) element.classList.add(element.matches(".size, img") ? "selection-atom" : "selected");
  paintedWhole = whole;
  if (!highlights) return;
  const highlight = highlightOf(ranges);
  highlight.priority = 1; // selection stays legible over Find highlights
  // Deleting first also invalidates WebKit's old paint when a selection shrinks or moves.
  CSS.highlights.delete("viewer-selection");
  CSS.highlights.set("viewer-selection", highlight);
  // Enable transparent native paint only after its replacement is ready. Older WebKit keeps its
  // normal selection.
  document.documentElement.classList.toggle("custom-selection", !!range);
}

document.addEventListener("selectionchange", paintSelection);
// AppKit moves focus out of the page when the user enters Find or switches windows.
const selectionFocus = () => document.documentElement.classList.toggle("selection-inactive", !document.hasFocus());
addEventListener("focus", selectionFocus);
addEventListener("blur", selectionFocus);
selectionFocus();
// Paged rows, details and a file refresh can change the selected DOM without changing endpoints.
// Added nodes are new throughout; a changed parent only needs checking itself.
const selectionObserver = new MutationObserver((changes) => {
  prepareSelection(changes.flatMap((change) => [...change.addedNodes]), new Set(changes.map((change) => change.target)));
  paintSelection();
});
selectionObserver.observe(content, { childList: true, subtree: true });
content.addEventListener("toggle", paintSelection, true);
