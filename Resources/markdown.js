// Markdown files: rendered with marked, with math by KaTeX and code highlighted by highlight.js.
// Copying gives the Markdown behind the selection (see the end of this file).

const tex = (texSource, displayMode) => katex.renderToString(texSource, { displayMode, throwOnError: false });
const displayMath = (texSource) => `<div class="math">${tex(texSource, true)}</div>\n`;

// CommonMark won't close `**` between punctuation and a letter, as in `**'구절'**의` or `**용어(term)**을`;
// this lets bold, italics and strikethrough work next to Korean, Chinese and Japanese text.
marked.use(markedCjkFriendly());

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

// The Markdown on screen, with line endings normalized as marked does and front matter dropped.
// Copying slices it (see the end of this file).
let source = "";
const BLOCK = "rear-window-block"; // marks each block's range in the page's HTML while it's built

formats.markdown = (text) => ({ summary: "", views: { document: () => renderMarkdown(text) } });

function renderMarkdown(markdown) {
  source = markdown.replace(/^---\n[\s\S]*?\n---\n/, "");
  // Each top-level element notes where its blocks sit in `source`, for copying. The blocks' raw text
  // adds up to `source` exactly. The page is parsed as one piece, so HTML that spans blocks (like
  // <details> around Markdown) nests as written, with a comment before each block marking its range.
  let html = "", at = 0;
  for (const token of marked.lexer(source)) {
    html += `<!--${BLOCK} ${at} ${at + token.raw.length}-->` + marked.parser([token]);
    at += token.raw.length;
  }
  content.innerHTML = html;
  const markers = (root) => {
    const found = [], walker = document.createTreeWalker(root, NodeFilter.SHOW_COMMENT);
    while (walker.nextNode()) if (walker.currentNode.data.startsWith(BLOCK)) found.push(walker.currentNode);
    return found;
  };
  let range = [0, 0];
  for (const node of [...content.childNodes]) {
    if (node.nodeType === Node.COMMENT_NODE && node.data.startsWith(BLOCK)) range = node.data.split(" ").slice(1).map(Number);
    if (node.nodeType !== Node.ELEMENT_NODE) continue;
    const start = range[0];
    for (const inner of markers(node)) range = inner.data.split(" ").slice(1).map(Number); // blocks it holds
    Object.assign(node.dataset, { start, end: range[1] });
  }
  for (const marker of markers(content)) marker.remove();
  for (const h of content.querySelectorAll("h1, h2, h3, h4, h5, h6"))
    h.id ||= h.textContent.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-");
}

// Marks the formulas the selection covers so style.css can highlight each as one box.
document.addEventListener("selectionchange", () => {
  const selection = getSelection();
  for (const formula of content.querySelectorAll(".katex"))
    formula.classList.toggle("selected", !selection.isCollapsed && selection.containsNode(formula, true));
});

// Copying puts the Markdown behind the selection on the clipboard, exactly as the file has it, and
// the selected HTML alongside for rich-text apps. Each end of the selection is traced back into its
// block's source. Formatting the selection only partly covers (bold, links, inline code) is copied
// whole so its syntax stays intact; so is any formula, and any table or code block the selection
// runs into or out of.
addEventListener("copy", (event) => {
  if (shown.format !== "markdown") return;
  const range = getSelection().rangeCount ? getSelection().getRangeAt(0) : null;
  const blocks = [...content.children].filter((block) => block.dataset.start && range?.intersectsNode(block));
  if (!blocks.length || range.collapsed) return;
  let start = edge(range, blocks[0], true);
  const end = edge(range, blocks.at(-1), false);
  // A selection over several lines that starts at the beginning of one takes along its "- ", "## " or "> ".
  const lineStart = source.lastIndexOf("\n", start - 1) + 1;
  const lineBreak = source.indexOf("\n", start);
  if (lineBreak >= 0 && lineBreak < end && /^[ \t]*(?:(?:[-*+]|\d+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?|>[ \t]?|#{1,6}[ \t]+)*$/.test(source.slice(lineStart, start)))
    start = lineStart;
  if (end <= start) return; // nothing written to copy, like a lone image: leave it to the browser
  const html = document.createElement("div");
  html.append(range.cloneContents());
  event.clipboardData.setData("text/plain", source.slice(start, end).replace(/\n+$/, ""));
  event.clipboardData.setData("text/html", html.innerHTML);
  event.preventDefault();
});

// Where one end of the selection falls in `source`, within `block`.
function edge(range, block, isStart) {
  const blockStart = Number(block.dataset.start), blockEnd = Number(block.dataset.end);
  const [node, offset] = isStart ? [range.startContainer, range.startOffset] : [range.endContainer, range.endOffset];
  const other = isStart ? range.endContainer : range.startContainer;
  if (!block.contains(node)) {
    // Selected from before the first block or past the last: take the file's ends too, which can
    // hold what renders nothing, like link reference definitions.
    const blocks = content.querySelectorAll(":scope > [data-start]");
    if (isStart) return block === blocks[0] ? 0 : blockStart;
    return block === blocks[blocks.length - 1] ? source.length : blockEnd;
  }
  if (block.matches(".math") || (block.matches("pre, table") && !block.contains(other))) return isStart ? blockStart : blockEnd;
  const spots = trace(block);
  let outer = null; // the outermost formatting this end is inside and the selection doesn't stay within
  for (let el = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement; el !== block; el = el.parentElement)
    if (el.matches(".katex, strong, em, del, a, :not(pre) > code") && (el.matches(".katex") || !el.contains(other))) outer = el;
  if (outer) {
    const inside = spots.filter((spot) => outer.contains(spot.node));
    return isStart ? opening(inside.at(0)?.from ?? blockStart) : closing(inside.at(-1)?.to ?? blockEnd, blockEnd);
  }
  // Otherwise the nearest visible character on the selected side of the point.
  const point = document.createRange();
  point.setStart(node, offset);
  if (isStart) {
    const spot = spots.find((s) => (s.node === node ? s.index >= offset : point.comparePoint(s.node, s.index) >= 0));
    return spot?.from ?? blockEnd;
  }
  const spot = spots.findLast((s) => (s.node === node ? s.index < offset : point.comparePoint(s.node, s.index + 1) <= 0));
  return spot?.to ?? blockStart;
}

// Matches the block's visible text against its Markdown character by character, skipping whatever
// syntax the page doesn't show (`**`, `](url)`, list markers, `> `, escapes). Each formula is matched
// by its TeX source as a unit. Returns the matched characters in page order: the text node (or
// formula), the character's index in it, and the span [from, to) it came from in `source`.
function trace(block) {
  const blockEnd = Number(block.dataset.end), spots = [];
  let at = Number(block.dataset.start);
  (function walk(el) {
    for (const node of el.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) {
        // Skip the line breaks the HTML puts between tags; they'd match the wrong ones in the source.
        if (!node.data.trim() && !node.parentElement.closest("pre")) continue;
        for (let index = 0; index < node.data.length; index++) {
          const from = source.indexOf(node.data[index], at);
          if (from < 0 || from >= blockEnd) continue; // shown but not written, like an entity's character
          spots.push({ node, index, from, to: from + 1 });
          at = from + 1;
        }
      } else if (node.classList?.contains("katex")) {
        const texSource = node.querySelector("annotation")?.textContent ?? "";
        const from = source.indexOf(texSource, at);
        if (from < 0 || from >= blockEnd) continue;
        spots.push({ node, index: 0, from, to: from + texSource.length });
        at = from + texSource.length;
      } else if (node.nodeType === Node.ELEMENT_NODE) walk(node);
    }
  })(block);
  return spots;
}

// Widen a span of formatted text to take in its syntax: `**`, `_`, `~~`, backticks, `[`, math delimiters.
function opening(i) {
  while (i > 0 && "*_~`$[<".includes(source[i - 1])) i--;
  return source.startsWith("\\(", i - 2) || source.startsWith("\\[", i - 2) ? i - 2 : i;
}

// … and after it, including a link's `](url)` or `][ref]`.
function closing(i, limit) {
  for (;;) {
    while (i < limit && "*_~`$>".includes(source[i])) i++;
    if (source.startsWith("\\)", i) || source.startsWith("\\]", i)) i += 2;
    else if (source[i] === "]") i = linkTail(i + 1, limit);
    else return Math.min(i, limit);
  }
}

// After a link's `]`: past `(url)` or `[ref]` if one follows.
function linkTail(i, limit) {
  const close = { "(": ")", "[": "]" }[source[i]];
  if (!close) return i;
  for (let depth = 0, j = i; j < limit; j++) {
    if (source[j] === source[i]) depth++;
    else if (source[j] === close && --depth === 0) return j + 1;
  }
  return i;
}
