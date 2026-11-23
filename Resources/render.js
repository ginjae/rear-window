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
const readingPositions = new Map();

// Native Select All (including the menu) calls this. A drag across one mounted page is different:
// copying it must not silently include thousands of rows that the user never selected.
function selectAllContent() {
  const range = document.createRange();
  range.selectNodeContents(content.querySelector("pre.source") ?? content);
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

function resetDocument() {
  shown = {};
  rendered = wholeSelection = paged = beforeSearch = null;
  readingPositions.clear();
  getSelection().removeAllRanges();
  content.replaceChildren();
  copyStatus.textContent = "";
  delete document.body.dataset.view;
  document.querySelector("base").removeAttribute("href");
  resetFind();
  scrollTo(0, 0);
}

// base is the file's URL, so relative links and images resolve next to it.
// Returns what Viewer.swift needs for the toolbar: the views offered, the one shown, and the summary.
function render(text, base, format, view) {
  const sameFile = rendered?.base === base && shown.format === format;
  // Reuse the parsed document when only the view changes.
  const { summary, views } = sameFile && rendered.text === text ? rendered : formats[format](text);
  if (!Object.hasOwn(views, view)) view = Object.keys(views)[0];
  if (sameFile && rendered.text === text && shown.view === view)
    return { summary, views: Object.keys(views), view, found: findPosition() };

  if (sameFile) readingPositions.set(shown.view, readingPosition());
  else readingPositions.clear();
  document.querySelector("base").href = base;
  wholeSelection = null;
  getSelection().removeAllRanges();
  copyStatus.textContent = "";
  shown = { format, view };
  document.body.dataset.view = view;
  paged = beforeSearch = null;
  views[view]();
  const { x = 0, y = 0, item, top } = readingPositions.get(view) ?? {};
  let restoreY = y;
  if (paged && item !== undefined && paged.length) {
    const index = Math.min(item, paged.length - 1);
    drawAround(index);
    restoreY = scrollY + paged.parent.children[index - paged.from].getBoundingClientRect().top - top;
  }
  prepareContent();
  const generation = rendered = { text, base, summary, views };
  refreshFind();
  scrollTo(x, restoreY);
  // A late image may make a clamped reading position reachable. Respect newer views and scrolling.
  const [initialX, initialY] = [scrollX, scrollY];
  const images = [...content.querySelectorAll("img")].filter((img) => !img.complete);
  if (images.length && (initialX < x || initialY < restoreY)) {
    Promise.allSettled(images.map((img) => img.decode())).then(() => {
      if (rendered === generation && scrollX === initialX && scrollY === initialY) scrollTo(x, restoreY);
    });
  }
  return { summary, views: Object.keys(views), view, found: findPosition() };
}

const escapeHTML = (text) => text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const count = (n, noun) => `${n.toLocaleString("en-US")} ${noun}${n === 1 ? "" : "s"}`;

// The file as written, highlighted when highlight.js knows the language and the file is small
// enough to highlight quickly. A problem's position, if given, is marked instead.
function showSource(text, language, problem) {
  content.innerHTML = '<pre class="source"><code class="hljs"></code></pre>';
  const code = content.querySelector("code");
  if (problem) {
    const at = Math.min(Math.max(problem.at, 0), text.length);
    const character = String.fromCodePoint(text.codePointAt(at) ?? 32);
    const mark = document.createElement("mark");
    mark.className = "problem";
    if (at < text.length) mark.textContent = character;
    else mark.classList.add("end-of-source");
    code.append(text.slice(0, at), mark, text.slice(at + character.length));
    const before = text.slice(0, at).split(/\r\n?|\n/);
    const where = `Line ${before.length}, column ${before.at(-1).length + 1}`;
    content.insertAdjacentHTML("afterbegin", `<p class="problem">${where}: ${escapeHTML(problem.message)}</p>`);
  } else if (language && hljs.getLanguage(language) && text.length < 100_000 && !text.includes("\0")) {
    // HTML parsing normally changes CR and CRLF to LF, even inside highlighted tokens.
    code.innerHTML = hljs.highlight(text, { language }).value.replace(/\r/g, "&#13;");
    if (code.textContent !== text) code.textContent = text;
  } else {
    code.textContent = text;
  }
  prepareCodeBlocks(content.querySelectorAll("pre.source"), text);
}

// A long list, like a table's rows or a tree's top level, is in the page a thousand items at a time,
// around where you are: WebKit takes seconds to lay out 100,000 rows. Scrolling near either end
// draws more, and find draws its way to a match.
const PAGE = 1000;
let paged = null; // the list on screen: { parent, length, html(i), text(i), from, to, texts }

function readingPosition() {
  const position = { x: scrollX, y: scrollY };
  if (!paged?.parent.children.length || scrollY === 0) return position;
  const rows = paged.parent.children;
  let low = 0, high = rows.length - 1;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (rows[mid].getBoundingClientRect().bottom <= 0) low = mid + 1;
    else high = mid;
  }
  return { ...position, item: paged.from + low, top: rows[low].getBoundingClientRect().top };
}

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
// Matches in a paged list's items not drawn count too: `before` and `after` those drawn. The ones
// drawn are StaticRanges, as selection.js explains.
let findQuery = "", matches = [], current = -1, before = 0, after = 0;
const findPosition = () => [current + 1, before + matches.length + after];

// A view that holds content back, like a folded list too long to build up front (json.js), sets
// this to build what holds the lowercased needle before the page is searched.
let beforeSearch = null;

function resetFind() {
  findQuery = "";
  matches = [];
  current = -1;
  before = after = 0;
  paint();
  return [0, 0];
}

function find(query, backwards, advance = true) {
  if (!query) return resetFind();
  if (query !== findQuery) {
    findQuery = query;
    current = -1;
    searchAll();
  }
  const n = before + matches.length + after;
  if (current >= 0 && !advance) return findPosition();
  if (n) current = current < 0 ? (backwards ? n - 1 : 0) : (current + (backwards ? n - 1 : 1)) % n;
  if (n && (current < before || current >= before + matches.length)) {
    const item = itemWith(current);
    if (item !== undefined) {
      drawAround(item);
      searchAll();
    }
  }
  const match = matches[current - before];
  // Open any collapsed <details> around the match, as Safari's find does.
  for (let el = match?.startContainer.parentElement; el; el = el.parentElement?.closest("details"))
    if (el.matches("details:not([open])")) el.open = true;
  paint();
  if (match) revealMatch(match);
  return findPosition();
}

function revealMatch({ startContainer, startOffset, endContainer, endOffset }) {
  const match = new Range(); // a StaticRange has no layout to measure
  match.setStart(startContainer, startOffset);
  match.setEnd(endContainer, endOffset);
  // Code blocks and Markdown tables scroll independently of the page.
  for (let el = match.startContainer.parentElement; el && el !== document.body; el = el.parentElement) {
    if (el.scrollWidth <= el.clientWidth || !["auto", "scroll"].includes(getComputedStyle(el).overflowX)) continue;
    const box = el.getBoundingClientRect();
    const rect = match.getBoundingClientRect();
    if (rect.left < box.left || rect.right > box.left + el.clientWidth)
      el.scrollLeft += rect.left - box.left - el.clientWidth / 3;
  }
  const rect = match.getBoundingClientRect();
  scrollBy(rect.left < 0 || rect.right > innerWidth ? rect.left - innerWidth / 3 : 0, rect.top - innerHeight / 3);
}

// The paged item that holds the k-th match, which isn't drawn.
function itemWith(k) {
  if (!paged) return;
  const needle = findQuery.toLowerCase();
  const preceding = k < before;
  if (!preceding) k -= before + matches.length;
  for (let i = preceding ? 0 : paged.to; i < (preceding ? paged.from : paged.length); i++) {
    if ((k -= occurrences(i, needle)) < 0) return i;
  }
}

// Finds the query again in what's now on screen, keeping the current match's place if it can.
function refreshFind() {
  if (!findQuery) return resetFind();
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
  // Exclude Source diagnostics and KaTeX's hidden MathML duplicate.
  const ignored = shown.view === "source" ? "p.problem" : ".katex-mathml, [hidden]";
  const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => node.length && !node.parentElement.closest(ignored) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT,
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
  const at = (offset, end = false) => {
    // A range ending at the boundary of two nodes must end in the preceding node.
    const target = end ? offset - 1 : offset;
    let low = 0, high = nodes.length;
    while (low + 1 < high) {
      const mid = (low + high) >>> 1;
      if (nodes[mid][1] <= target) low = mid;
      else high = mid;
    }
    const [node, start] = nodes[low];
    if (target >= start && target < start + node.length) return [node, offset - start];
  };
  const haystack = text.toLowerCase(), needle = query.toLowerCase(), found = [];
  // Some letters expand when lowercased (for example İ becomes i + combining dot).
  // Map folded offsets back to UTF-16 offsets for DOM ranges when that happens.
  let offsets;
  if (haystack.length !== text.length) {
    offsets = new Uint32Array(haystack.length * 2);
    let offset = 0, folded = 0;
    for (const char of text) {
      const length = char.toLowerCase().length;
      for (let i = 0; i < length; i++) {
        offsets[folded++] = offset;
        offsets[folded++] = offset + char.length;
      }
      offset += char.length;
    }
  }
  for (let i = haystack.indexOf(needle); i >= 0; i = haystack.indexOf(needle, i + needle.length)) {
    const start = at(offsets?.[i * 2] ?? i);
    const end = at(offsets?.[(i + needle.length) * 2 - 1] ?? i + needle.length, true);
    if (start && end) found.push(new StaticRange({ startContainer: start[0], startOffset: start[1], endContainer: end[0], endOffset: end[1] }));
  }
  return found;
}

// A Highlight of many ranges. WebKit's add() looks through the ranges already added, so adding
// 40,000 one at a time takes half a second; the constructor takes them all at once. Only far more
// than that can be too many to pass as arguments.
function highlightOf(ranges) {
  try {
    return new Highlight(...ranges);
  } catch {
    const highlight = new Highlight();
    for (const range of ranges) highlight.add(range);
    return highlight;
  }
}

function paint() {
  if (!CSS.highlights || typeof Highlight === "undefined") return; // WebKit before Safari 17.2
  // Drop only our find highlights: selection has its own highlight in the same registry.
  CSS.highlights.delete("find");
  CSS.highlights.delete("find-current");
  CSS.highlights.set("find", highlightOf(matches));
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
    const fragment = a.getAttribute("href").slice(1);
    if (!fragment) return scrollTo(0, 0);
    let id;
    try { id = decodeURIComponent(fragment); }
    catch { id = fragment; }
    const target = content.querySelector(`#${CSS.escape(id)}`);
    if (!target) return;
    for (let el = target.parentElement?.closest("details"); el; el = el.parentElement?.closest("details")) el.open = true;
    target.scrollIntoView();
  }
});
