// Shows a file in #content and searches what's shown. Viewer.swift calls render() once the page
// loads and again whenever the file changes or another view is picked. Each format registers
// itself in `formats` from its own script: markdown.js, table.js, json.js.

const content = document.getElementById("content");

// format name → (text) => { summary, views }, where views maps each way to show the file, the
// default first, to a function that fills #content. The summary becomes the window's subtitle.
const formats = {};
let shown = {}; // the format and view on screen

// base is the file's URL, so relative links and images resolve next to it.
// Returns what Viewer.swift needs for the toolbar: the views offered, the one shown, and the summary.
function render(text, base, format, view) {
  document.querySelector("base").href = base;
  const { summary, views } = formats[format](text.replace(/\r\n?/g, "\n"));
  if (!(view in views)) view = Object.keys(views)[0];
  // A reload keeps the reading position; another view starts at the top.
  const [x, y] = shown.format === format && shown.view === view ? [scrollX, scrollY] : [0, 0];
  shown = { format, view };
  document.body.dataset.view = view;
  undrawn = null;
  views[view]();
  refreshFind();
  scrollTo(x, y);
  // Again once images have their size.
  Promise.all([...content.querySelectorAll("img")].map((img) => img.decode().catch(() => {}))).then(() => scrollTo(x, y));
  return { summary, views: Object.keys(views), view, found: [current + 1, matches.length + more] };
}

const escapeHTML = (text) => text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const count = (n, noun) => `${n.toLocaleString("en-US")} ${noun}${n === 1 ? "" : "s"}`;

// The file as written, highlighted when highlight.js knows the language and the file is small
// enough to highlight quickly.
function showSource(text, language) {
  const code = language && text.length < 1e6 ? hljs.highlight(text, { language }).value : escapeHTML(text);
  content.innerHTML = `<pre class="source"><code class="hljs">${code}</code></pre>`;
}

// Find in page: highlights every match and steps through them.
// Returns [position, count], where position is 1-based and 0 when nothing matches.
let findQuery = "", matches = [], current = -1;
let more = 0; // matches in the part of a big file not drawn yet, which come after `matches`

// A view that draws only part of a big file (table.js) sets this while it's shown: count(needle) is
// how many matches there are in what isn't drawn, and reveal(needle, k) draws through the k-th of them.
let undrawn = null;

function find(query, backwards) {
  if (query !== findQuery) {
    findQuery = query;
    current = -1;
    searchAll();
  }
  const n = matches.length + more;
  if (n) current = current < 0 ? (backwards ? n - 1 : 0) : (current + (backwards ? n - 1 : 1)) % n;
  if (current >= matches.length) {
    undrawn.reveal(findQuery.toLowerCase(), current - matches.length);
    searchAll();
  }
  // Open any collapsed <details> around the match, as Safari's find does.
  for (let el = matches[current]?.startContainer.parentElement; el; el = el.parentElement?.closest("details"))
    if (el.matches("details:not([open])")) el.open = true;
  paint();
  const rect = matches[current]?.getBoundingClientRect();
  // Bring the match a third of the way down the window, and into view across a wide table.
  if (rect) scrollBy(rect.left < 0 || rect.right > innerWidth ? rect.left - innerWidth / 3 : 0, rect.top - innerHeight / 3);
  return [current + 1, n];
}

// Finds the query again in what's now on screen, keeping the current match's place if it can.
function refreshFind() {
  if (!findQuery) return;
  searchAll();
  const n = matches.length + more;
  current = n ? Math.min(Math.max(current, 0), n - 1) : -1;
  paint();
}

function searchAll() {
  matches = search(findQuery);
  more = findQuery && undrawn ? undrawn.count(findQuery.toLowerCase()) : 0;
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
    // A table's cells are searched one by one: a match can't run from one into the next.
    const within = walker.currentNode.parentElement.closest("td, th");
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
  CSS.highlights.clear(); // dropping the old highlights first makes WebKit repaint ranges that no longer match
  const all = new Highlight(); // not new Highlight(...matches): a big file can have too many to pass as arguments
  for (const match of matches) all.add(match);
  CSS.highlights.set("find", all);
  CSS.highlights.set("find-current", new Highlight(...matches.slice(current, current + 1)));
}

// <base> points #links at the file, so scroll within the page instead.
addEventListener("click", (e) => {
  const a = e.target.closest('a[href^="#"]');
  if (a) {
    e.preventDefault();
    document.getElementById(decodeURIComponent(a.hash.slice(1)))?.scrollIntoView();
  }
});
