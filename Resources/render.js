// Shows a file in #content and searches what's shown. Viewer.swift calls render() once the page
// loads and again whenever the file changes or another view is picked. Each format registers
// itself in `formats` from its own script: markdown.js, table.js, json.js, svg.js.

const content = document.getElementById("content");

// format name → (text) => { summary, views }, where views maps each way to show the file, the
// default first, to a function that fills #content. The summary becomes the window's subtitle.
const formats = {};
let shown = {}; // the format and view on screen
let rendered = null; // identical file notifications must not destroy the user's selection
let wholeSelection = null;

// Native Select All (including the menu) calls this. A drag across one mounted page is different:
// copying it must not silently include thousands of rows that the user never selected.
function selectAllContent() {
  const range = document.createRange();
  range.selectNodeContents(content);
  const selection = getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
  wholeSelection = [range.startContainer, range.startOffset, range.endContainer, range.endOffset];
}

function isWholeContentSelected(range) {
  return !!wholeSelection && !range.collapsed &&
    range.startContainer === wholeSelection[0] && range.startOffset === wholeSelection[1] &&
    range.endContainer === wholeSelection[2] && range.endOffset === wholeSelection[3];
}

document.addEventListener("selectionchange", () => {
  const selection = getSelection();
  if (!selection.rangeCount || !isWholeContentSelected(selection.getRangeAt(0))) wholeSelection = null;
});
document.addEventListener("pointerdown", (event) => {
  if (event.button === 0 && !event.target.closest(".code-copy")) wholeSelection = null;
}, true);
document.addEventListener("keydown", (event) => {
  if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "a" &&
      !event.target.closest("input, textarea, [contenteditable='true']")) {
    event.preventDefault();
    selectAllContent();
  }
});
addEventListener("copy", (event) => {
  const selection = getSelection();
  if (shown.view !== "source" || !selection.rangeCount || !isWholeContentSelected(selection.getRangeAt(0))) return;
  // Error diagnostics are UI, not part of the file shown in Source view.
  event.clipboardData.setData("text/plain", rendered.text);
  event.clipboardData.setData("text/html", content.querySelector("pre.source").outerHTML);
  event.preventDefault();
});

// base is the file's URL, so relative links and images resolve next to it.
// Returns what Viewer.swift needs for the toolbar: the views offered, the one shown, and the summary.
function render(text, base, format, view) {
  text = text.replace(/\r\n?/g, "\n");
  if (rendered?.text === text && rendered.base === base && shown.format === format) {
    const nextView = view in rendered.views ? view : Object.keys(rendered.views)[0];
    if (nextView === shown.view)
      return { summary: rendered.summary, views: Object.keys(rendered.views), view: nextView, found: [current + 1, before + matches.length + after] };
  }
  document.querySelector("base").href = base;
  wholeSelection = null;
  const { summary, views } = formats[format](text);
  if (!(view in views)) view = Object.keys(views)[0];
  // A reload keeps the reading position; another view starts at the top.
  const [x, y] = shown.format === format && shown.view === view ? [scrollX, scrollY] : [0, 0];
  shown = { format, view };
  document.body.dataset.view = view;
  paged = beforeSearch = null;
  views[view]();
  prepareSelection();
  rendered = { text, base, summary, views };
  refreshFind();
  scrollTo(x, y);
  // Again once images have their size.
  Promise.all([...content.querySelectorAll("img")].map((img) => img.decode().catch(() => {}))).then(() => scrollTo(x, y));
  return { summary, views: Object.keys(views), view, found: [current + 1, before + matches.length + after] };
}

const escapeHTML = (text) => text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const count = (n, noun) => `${n.toLocaleString("en-US")} ${noun}${n === 1 ? "" : "s"}`;

// The file as written, highlighted when highlight.js knows the language and the file is small
// enough to highlight quickly. A problem's position, if given, is marked instead.
function showSource(text, language, problem) {
  const code = problem
    ? escapeHTML(text.slice(0, problem.at)) + `<mark class="problem">${escapeHTML(text[problem.at] ?? " ")}</mark>` + escapeHTML(text.slice(problem.at + 1))
    : language && text.length < 1e6 ? hljs.highlight(text, { language }).value : escapeHTML(text);
  content.innerHTML = `<pre class="source"><code class="hljs">${code}</code></pre>`;
  if (problem) {
    const before = text.slice(0, problem.at).split("\n");
    const where = `Line ${before.length}, column ${before.at(-1).length + 1}`;
    content.insertAdjacentHTML("afterbegin", `<p class="problem">${where}: ${escapeHTML(problem.message)}</p>`);
  }
}

// A long list, like a table's rows or a tree's top level, is in the page a thousand items at a time,
// around where you are: WebKit takes seconds to lay out 100,000 rows. Scrolling near either end
// draws more, and find draws its way to a match.
const PAGE = 1000;
let paged = null; // the list on screen: { parent, length, html(i), text(i), from, to, texts }

// list: { length, html(i), text(i) }, where text(i) is what the i-th item's html shows, with a line
// break wherever search() puts one, between rows and cells. Items are made only as they're needed.
function drawPaged(parent, list) {
  paged = { ...list, parent, from: 0, to: 0, texts: [] };
  draw(0, Math.min(PAGE, list.length));
}

// Grows what's drawn to items [from, to), keeping what's on screen where it is.
function draw(from, to) {
  const items = (a, b) => Array.from({ length: b - a }, (_, k) => paged.html(a + k)).join("");
  if (to > paged.to) paged.parent.insertAdjacentHTML("beforeend", items(paged.to, to));
  if (from < paged.from) {
    const height = document.documentElement.scrollHeight;
    paged.parent.insertAdjacentHTML("afterbegin", items(from, paged.from));
    scrollBy(0, document.documentElement.scrollHeight - height);
  }
  paged.from = Math.min(from, paged.from);
  paged.to = Math.max(to, paged.to);
}

// Draws item i: on from what's drawn if it's near, or else a fresh page around it.
function drawAround(i) {
  if (i >= paged.from - PAGE && i < paged.to + PAGE) return draw(Math.min(paged.from, i), Math.max(paged.to, i + 1));
  paged.parent.replaceChildren();
  paged.from = paged.to = Math.max(0, Math.min(i - PAGE / 2, paged.length - PAGE));
  draw(paged.from, Math.min(paged.length, paged.from + PAGE));
}

addEventListener("scroll", () => {
  if (!paged) return;
  if (paged.to < paged.length && scrollY + innerHeight * 2 > document.documentElement.scrollHeight)
    draw(paged.from, Math.min(paged.length, paged.to + PAGE));
  else if (paged.from > 0 && scrollY < innerHeight) draw(Math.max(0, paged.from - PAGE), paged.to);
  else return;
  refreshFind();
});

// How often the lowercased needle occurs in the i-th item, counted as search() counts.
function occurrences(i, needle) {
  const text = (paged.texts[i] ??= paged.text(i).toLowerCase());
  let n = 0;
  for (let at = text.indexOf(needle); at >= 0; at = text.indexOf(needle, at + needle.length)) n++;
  return n;
}

// Find in page: highlights every match and steps through them.
// Returns [position, count], where position is 1-based and 0 when nothing matches.
// Matches in a paged list's items not drawn count too: `before` and `after` those drawn.
let findQuery = "", matches = [], current = -1, before = 0, after = 0;

// A view that holds content back, like a folded list too long to build up front (json.js), sets
// this to build what holds the lowercased needle before the page is searched.
let beforeSearch = null;

function find(query, backwards) {
  if (query !== findQuery) {
    findQuery = query;
    current = -1;
    searchAll();
  }
  const n = before + matches.length + after;
  if (n) current = current < 0 ? (backwards ? n - 1 : 0) : (current + (backwards ? n - 1 : 1)) % n;
  if (n && (current < before || current >= before + matches.length)) {
    drawAround(itemWith(current));
    searchAll();
  }
  const match = matches[current - before];
  // Open any collapsed <details> around the match, as Safari's find does.
  for (let el = match?.startContainer.parentElement; el; el = el.parentElement?.closest("details"))
    if (el.matches("details:not([open])")) el.open = true;
  paint();
  const rect = match?.getBoundingClientRect();
  // Bring the match a third of the way down the window, and into view across a wide table.
  if (rect) scrollBy(rect.left < 0 || rect.right > innerWidth ? rect.left - innerWidth / 3 : 0, rect.top - innerHeight / 3);
  return [current + 1, n];
}

// The paged item that holds the k-th match, which isn't drawn.
function itemWith(k) {
  const needle = findQuery.toLowerCase();
  let i = 0;
  if (k >= before) {
    k -= before + matches.length;
    i = paged.to;
  }
  while ((k -= occurrences(i, needle)) >= 0) i++;
  return i;
}

// Finds the query again in what's now on screen, keeping the current match's place if it can.
function refreshFind() {
  if (!findQuery) return;
  searchAll();
  const n = before + matches.length + after;
  current = n ? Math.min(Math.max(current, 0), n - 1) : -1;
  paint();
}

function searchAll() {
  const needle = findQuery.toLowerCase();
  if (needle) beforeSearch?.(needle);
  matches = search(findQuery);
  before = after = 0;
  if (!needle || !paged) return;
  for (let i = 0; i < paged.from; i++) before += occurrences(i, needle);
  for (let i = paged.to; i < paged.length; i++) after += occurrences(i, needle);
}

// Case-insensitive search over the page text. Matches may span elements, as in "foo **bar**".
// The query is one line, so it never matches the line breaks added below.
function search(query) {
  if (!query) return [];
  const nodes = []; // [text node, offset of its first character in text]
  let text = "";
  const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT, {
    // KaTeX keeps a hidden MathML copy of every formula; search only what's on screen.
    acceptNode: (node) => (node.parentElement.closest(".katex-mathml") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  let cell = null;
  while (walker.nextNode()) {
    // Table cells and rows (a tree's, a document's blocks) are searched one by one: a match can't
    // run from one into the next.
    const within = walker.currentNode.parentElement.closest("td, th, [data-start]");
    if (within !== cell) text += "\n";
    cell = within;
    nodes.push([walker.currentNode, text.length]);
    text += walker.currentNode.data;
  }
  const at = (offset) => {
    let i = nodes.length - 1;
    while (nodes[i][1] > offset) i--;
    return [nodes[i][0], offset - nodes[i][1]];
  };
  const haystack = text.toLowerCase(), needle = query.toLowerCase(), found = [];
  for (let i = haystack.indexOf(needle); i >= 0; i = haystack.indexOf(needle, i + needle.length)) {
    const range = new Range();
    range.setStart(...at(i));
    range.setEnd(...at(i + needle.length));
    found.push(range);
  }
  return found;
}

function paint() {
  if (!CSS.highlights) return; // WebKit before Safari 17.2
  // Drop only our find highlights: selection has its own highlight in the same registry.
  CSS.highlights.delete("find");
  CSS.highlights.delete("find-current");
  const all = new Highlight(); // not new Highlight(...matches): a big file can have too many to pass as arguments
  for (const match of matches) all.add(match);
  CSS.highlights.set("find", all);
  const shownCurrent = matches[current - before]; // none while it's in a part not drawn
  CSS.highlights.set("find-current", shownCurrent ? new Highlight(shownCurrent) : new Highlight());
}

// Finishing a text drag over a link or toggle should not navigate or fold away the selection.
// Keyboard activation and an ordinary click still work, even after selecting text elsewhere.
let selectionPointer = null;
content.addEventListener("pointerdown", (event) => {
  selectionPointer = event.button === 0 ? { x: event.clientX, y: event.clientY, dragged: false } : null;
});
addEventListener("pointermove", (event) => {
  if (selectionPointer && event.buttons & 1 && Math.hypot(event.clientX - selectionPointer.x, event.clientY - selectionPointer.y) > 3)
    selectionPointer.dragged = true;
});
content.addEventListener("click", (event) => {
  const dragged = selectionPointer?.dragged;
  selectionPointer = null;
  if (event.detail && dragged && !getSelection().isCollapsed && event.target.closest("a, summary, th[data-column]")) {
    event.preventDefault();
    event.stopPropagation();
  }
}, true);
addEventListener("pointercancel", () => { selectionPointer = null; });

// <base> points #links at the file, so scroll within the page instead.
addEventListener("click", (e) => {
  const a = e.target.closest('a[href^="#"]');
  if (a) {
    e.preventDefault();
    document.getElementById(decodeURIComponent(a.hash.slice(1)))?.scrollIntoView();
  }
});
