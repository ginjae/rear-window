// Turns the Markdown passed to render() into HTML inside #content.
// Loaded by index.html after marked, KaTeX and highlight.js; Viewer.swift calls render() on load and on every change.

const content = document.getElementById("content");

const tex = (source, displayMode) => katex.renderToString(source, { displayMode, throwOnError: false });
const displayMath = (source) => `<div class="math">${tex(source, true)}</div>\n`;

// Math is tokenized before Markdown so `_`, `*` and `\` inside it stay as written.
marked.use({
  extensions: [
    {
      // $$ … $$ or \[ … \] standing alone, possibly across several lines
      name: "blockMath",
      level: "block",
      start: (src) => src.match(/^ {0,3}(?:\$\$|\\\[)/m)?.index,
      tokenizer(src) {
        const m = /^ {0,3}(?:\$\$((?:(?!\$\$)[\s\S])+)\$\$|\\\[((?:(?!\\\])[\s\S])+)\\\])[ \t]*(?:\n+|$)/.exec(src);
        if (m) return { type: "blockMath", raw: m[0], text: m[1] ?? m[2] };
      },
      renderer: (token) => displayMath(token.text),
    },
    {
      // $ … $ and \( … \) in text, plus $$ … $$ in the middle of a paragraph.
      // `$` must hug its content and the closing `$` can't precede a digit, so "$5 and $10" stays text.
      name: "inlineMath",
      level: "inline",
      start: (src) => src.match(/\$|\\\(/)?.index,
      tokenizer(src) {
        const display = /^\$\$((?:(?!\$\$)[\s\S])+)\$\$/.exec(src);
        if (display) return { type: "inlineMath", raw: display[0], text: display[1], display: true };
        const m = /^\$(?![\s$])((?:\\.|[^\\$])+?)(?<!\s)\$(?!\d)|^\\\(((?:(?!\\\))[\s\S])+)\\\)/.exec(src);
        if (m) return { type: "inlineMath", raw: m[0], text: m[1] ?? m[2], display: false };
      },
      renderer: (token) => tex(token.text, token.display),
    },
  ],
  renderer: {
    // ```math fences render as math, as on GitHub. Other fences are highlighted when highlight.js
    // knows the language and labeled with its name, as Notion does; the rest are "Plain Text".
    code({ text, lang }) {
      const requested = (lang ?? "").match(/^\S*/)[0];
      if (requested === "math") return displayMath(text);
      const language = hljs.getLanguage(requested) ? requested : "plaintext";
      const names = hljs.getLanguage(language).name.split(", "); // e.g. "HTML, XML"
      const label = language === "plaintext" ? "Plain Text" : names.find((n) => n.toLowerCase() === language.toLowerCase()) ?? names[0];
      const html = hljs.highlight(text, { language }).value;
      return `<pre data-language="${label}"><code class="hljs language-${language}">${html}</code></pre>\n`;
    },
  },
});

// base is the Markdown file's URL, so relative links and images resolve next to it.
function render(markdown, base) {
  document.querySelector("base").href = base;
  const y = scrollY;
  content.innerHTML = marked.parse(markdown.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "")); // drop YAML front matter
  for (const h of content.querySelectorAll("h1, h2, h3, h4, h5, h6"))
    h.id ||= h.textContent.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-");
  if (findQuery) {
    matches = search(findQuery);
    current = Math.min(current, matches.length - 1);
    paint();
  }
  // Keep the reading position on re-render, again once images have their size.
  scrollTo(0, y);
  Promise.all([...content.querySelectorAll("img")].map((img) => img.decode().catch(() => {}))).then(() => scrollTo(0, y));
}

// Find in page: highlights every match and steps through them.
// Returns [position, count], where position is 1-based and 0 when nothing matches.
let findQuery = "", matches = [], current = -1;

function find(query, backwards) {
  if (query !== findQuery) {
    findQuery = query;
    matches = search(query);
    current = -1;
  }
  const n = matches.length;
  if (n) current = current < 0 ? (backwards ? n - 1 : 0) : (current + (backwards ? n - 1 : 1)) % n;
  paint();
  const rect = matches[current]?.getBoundingClientRect();
  if (rect) scrollBy(0, rect.top - innerHeight / 3);
  return [current + 1, n];
}

// Case-insensitive search over the page text. Matches may span elements, as in "foo **bar**".
function search(query) {
  if (!query) return [];
  const nodes = []; // [text node, offset of its first character in text]
  let text = "";
  const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT, {
    // KaTeX keeps a hidden MathML copy of every formula; search only what's on screen.
    acceptNode: (node) => (node.parentElement.closest(".katex-mathml") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  while (walker.nextNode()) {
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
  CSS.highlights?.clear(); // dropping the old highlights first makes WebKit repaint ranges that no longer match
  CSS.highlights?.set("find", new Highlight(...matches));
  CSS.highlights?.set("find-current", new Highlight(...matches.slice(current, current + 1)));
}

// <base> points #links at the .md file, so scroll within the page instead.
addEventListener("click", (e) => {
  const a = e.target.closest('a[href^="#"]');
  if (a) {
    e.preventDefault();
    document.getElementById(decodeURIComponent(a.hash.slice(1)))?.scrollIntoView();
  }
});
