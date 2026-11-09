// Turns the Markdown passed to render() into HTML inside #content.
// Loaded by index.html after marked.js and katex.min.js; Viewer.swift calls render() on load and on every change.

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
    // ```math fences, as GitHub renders them; other languages fall back to the default renderer
    code: ({ text, lang }) => (lang === "math" ? displayMath(text) : false),
  },
});

// base is the Markdown file's URL, so relative links and images resolve next to it.
function render(markdown, base) {
  document.querySelector("base").href = base;
  const y = scrollY;
  content.innerHTML = marked.parse(markdown.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "")); // drop YAML front matter
  for (const h of content.querySelectorAll("h1, h2, h3, h4, h5, h6"))
    h.id ||= h.textContent.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-");
  // Keep the reading position on re-render, again once images have their size.
  scrollTo(0, y);
  Promise.all([...content.querySelectorAll("img")].map((img) => img.decode().catch(() => {}))).then(() => scrollTo(0, y));
}

// <base> points #links at the .md file, so scroll within the page instead.
addEventListener("click", (e) => {
  const a = e.target.closest('a[href^="#"]');
  if (a) {
    e.preventDefault();
    document.getElementById(decodeURIComponent(a.hash.slice(1)))?.scrollIntoView();
  }
});
