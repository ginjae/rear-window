// Markdown files: rendered with marked, with math by KaTeX and code highlighted by highlight.js.
// Copying gives the Markdown behind the selection (see the end of this file).

const tex = (texSource, displayMode) => katex.renderToString(texSource, { displayMode, throwOnError: false });
const displayMath = (texSource) => `<div class="math">${tex(texSource, true)}</div>\n`;
const MAX_HIGHLIGHTED_BLOCK = 100_000;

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
      const requested = (lang ?? "").match(/^\S*/)[0].toLowerCase();
      if (requested === "math") return displayMath(text);
      const language = hljs.getLanguage(requested) ? requested : "plaintext";
      const names = hljs.getLanguage(language).name.split(", "); // e.g. "HTML, XML"
      const label = language === "plaintext" ? "Plain Text" : names.find((n) => n.toLowerCase() === language.toLowerCase()) ?? names[0];
      const html = language !== "plaintext" && text.length <= MAX_HIGHLIGHTED_BLOCK
        ? hljs.highlight(text, { language }).value : escapeHTML(text);
      return `<pre data-language="${escapeHTML(label)}"><code class="hljs language-${escapeHTML(language)}">${html}</code></pre>\n`;
    },
  },
});

// The Markdown on screen, with line endings normalized as marked does and front matter dropped.
// Copying slices it (see the end of this file).
let source = "", sourceText = null, sourceTokens = [], bodyStart = 0, crlfOffsets = [];
let tracedBlocks = new WeakMap();

formats.markdown = (text) => ({
  summary: "",
  views: { document: () => renderMarkdown(text), source: () => showSource(text, "markdown") },
});

function renderMarkdown(markdown) {
  crlfOffsets = [];
  const normalized = markdown.replace(/\r\n?/g, (newline, offset) => {
    if (newline.length === 2) crlfOffsets.push(offset - crlfOffsets.length);
    return "\n";
  });
  bodyStart = normalized.startsWith("\uFEFF") ? 1 : 0;
  const body = normalized.slice(bodyStart);
  const frontMatter = body.startsWith("---") && /^---[ \t]*\n([\s\S]*?)^(?:---|\.\.\.)[ \t]*(?:\n|$)/m.exec(body);
  // Front matter is a YAML mapping. A pair of Markdown horizontal rules can surround ordinary text.
  if (frontMatter?.index === 0 && /^(?:[ \t]*(?:#[^\n]*)?\n)*(?:[\w\p{L}-]+[ \t]*:(?:\s|$)|["'][^\n]+["'][ \t]*:|\{)/u.test(frontMatter[1]))
    bodyStart += frontMatter[0].length;
  source = normalized.slice(bodyStart);
  // Each top-level element notes where its blocks sit in `source`, for copying. The blocks' raw text
  // adds up to `source` exactly. The page is parsed as one piece, so HTML that spans blocks (like
  // <details> around Markdown) nests as written, with a comment before each block marking its range.
  const tokens = marked.lexer(source);
  sourceTokens = tokens;
  sourceText = null;
  tracedBlocks = new WeakMap();
  let markerPrefix = `rear-window-block-${source.length} `;
  while (source.includes(markerPrefix)) markerPrefix = "-" + markerPrefix;
  let html = "", at = 0;
  for (const token of tokens) {
    html += `<!--${markerPrefix}${at} ${at + token.raw.length}-->` + marked.parser([token]);
    at += token.raw.length;
  }
  const template = document.createElement("template");
  template.innerHTML = html;
  const fragment = template.content;
  prepareMarkdownHTML(fragment);
  const isMarker = (node) => node.nodeType === Node.COMMENT_NODE && node.data.startsWith(markerPrefix);
  const markerRange = (node) => node.data.slice(markerPrefix.length).split(" ").map(Number);
  const markers = (root) => {
    const found = [], walker = document.createTreeWalker(root, NodeFilter.SHOW_COMMENT);
    while (walker.nextNode()) if (isMarker(walker.currentNode)) found.push(walker.currentNode);
    return found;
  };
  let range = [0, 0];
  for (let node of [...fragment.childNodes]) {
    if (isMarker(node)) {
      range = markerRange(node);
      continue;
    }
    // A raw HTML block can end with plain text beside its elements rather than inside a paragraph.
    if (node.nodeType === Node.TEXT_NODE && node.data.trim()) {
      const span = document.createElement("span");
      node.before(span);
      span.append(node);
      node = span;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) continue;
    const start = range[0];
    for (const inner of markers(node)) range = markerRange(inner); // blocks it holds
    node.setAttribute("data-start", start);
    node.setAttribute("data-end", range[1]);
  }
  for (const marker of markers(fragment)) marker.remove();
  addHeadingIDs(fragment);
  content.replaceChildren(fragment);
  prepareCodeBlocks();
}

function prepareMarkdownHTML(fragment) {
  // Work in an inert template so document-level tags never enter the viewer or start loading.
  for (const node of fragment.querySelectorAll("base, link, meta, script, style, iframe, frame, frameset, object, embed, template")) node.remove();
  for (const form of fragment.querySelectorAll("form")) {
    while (form.firstChild) form.before(form.firstChild);
    form.remove();
  }
  for (const control of fragment.querySelectorAll("button, input, select, textarea")) control.disabled = true;
  for (const node of fragment.querySelectorAll("*")) {
    for (const { name, value } of [...node.attributes]) {
      if (/^on/i.test(name) || /^(?:action|autofocus|contenteditable|data-start|data-end|formaction|ping|srcdoc)$/.test(name)) {
        node.removeAttribute(name);
      } else if (node.matches("a, area") && (name === "href" || name === "xlink:href")) {
        try {
          const url = new URL(value, document.baseURI);
          if (!["file:", "http:", "https:", "mailto:"].includes(url.protocol)) node.removeAttribute(name);
        } catch { node.removeAttribute(name); }
      }
    }
  }
}

function addHeadingIDs(fragment) {
  const used = new Set([...fragment.querySelectorAll("[id]")].map((node) => node.id));
  for (const heading of fragment.querySelectorAll("h1, h2, h3, h4, h5, h6")) {
    if (heading.id) continue;
    const stem = heading.textContent.trim().toLowerCase().replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, "").replace(/\s/g, "-") || "section";
    let id = stem;
    for (let n = 1; used.has(id); n++) id = `${stem}-${n}`;
    heading.id = id;
    used.add(id);
  }
}

// Convert a position in the normalized Markdown body to a position in the opened file.
function originalOffset(offset) {
  const position = bodyStart + offset;
  let from = 0, to = crlfOffsets.length;
  while (from < to) {
    const mid = Math.floor((from + to) / 2);
    if (crlfOffsets[mid] < position) from = mid + 1;
    else to = mid;
  }
  return position + from;
}

// Copying puts the Markdown behind the selection on the clipboard, exactly as the file has it, and
// the selected HTML alongside for rich-text apps. Each end of the selection is traced back into its
// block's source. Formatting the selection only partly covers (bold, links, inline code) is copied
// whole so its syntax stays intact; so is any formula, and any table or code block the selection
// runs into or out of.
addEventListener("copy", (event) => {
  if (shown.format !== "markdown" || shown.view !== "document") return;
  const range = getSelection().rangeCount ? getSelection().getRangeAt(0) : null;
  if (!range || range.collapsed || !range.intersectsNode(content)) return;
  if (isWholeContentSelected(range)) {
    event.clipboardData.setData("text/plain", rendered.text);
    event.clipboardData.setData("text/html", markdownSelectionHTML(range));
    event.preventDefault();
    return;
  }
  const blocks = endBlocks(range);
  if (!blocks) return;
  let start = edge(range, blocks[0], true);
  let end = edge(range, blocks[1], false);
  // A selection over several lines that starts at the beginning of one takes along its "- ", "## " or "> ".
  const lineStart = source.lastIndexOf("\n", start - 1) + 1;
  const lineBreak = source.indexOf("\n", start);
  if (lineBreak >= 0 && lineBreak < end && /^[ \t]*(?:(?:[-*+]|\d+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?|>[ \t]?|#{1,6}[ \t]+)*$/.test(source.slice(lineStart, start)))
    start = lineStart;
  if (end <= start) return; // nothing written to copy, like a lone image: leave it to the browser
  while (end > start && source[end - 1] === "\n") end--;
  event.clipboardData.setData("text/plain", rendered.text.slice(originalOffset(start), originalOffset(end)));
  event.clipboardData.setData("text/html", markdownSelectionHTML(range));
  event.preventDefault();
});

// The first and last top-level blocks a selection in #content touches, or null when it touches
// none. Found from its ends: testing every block against it takes a while in a long document.
function endBlocks(range) {
  const topLevel = (container, offset, isStart) => {
    if (container === content) return content.childNodes[isStart ? offset : offset - 1];
    if (!content.contains(container)) return isStart ? content.firstChild : content.lastChild;
    while (container.parentNode !== content) container = container.parentNode;
    return container;
  };
  const block = (node, forward) => {
    for (; node; node = forward ? node.nextSibling : node.previousSibling)
      if (node.nodeType === Node.ELEMENT_NODE && node.hasAttribute("data-start")) return node;
  };
  const first = block(topLevel(range.startContainer, range.startOffset, true), true);
  const last = block(topLevel(range.endContainer, range.endOffset, false), false);
  return first && last && range.intersectsNode(first) ? [first, last] : null;
}

// Where one end of the selection falls in `source`, within `block`.
function edge(range, block, isStart) {
  const blockStart = Number(block.getAttribute("data-start")), blockEnd = Number(block.getAttribute("data-end"));
  const [node, offset] = isStart ? [range.startContainer, range.startOffset] : [range.endContainer, range.endOffset];
  const other = isStart ? range.endContainer : range.startContainer;
  if (!block.contains(node)) {
    // Selected from before the first block or past the last: take the file's ends too, which can
    // hold what renders nothing, like link reference definitions.
    const blocks = content.querySelectorAll(":scope > [data-start]");
    if (isStart) return block === blocks[0] ? 0 : blockStart;
    return block === blocks[blocks.length - 1] ? source.length : blockEnd;
  }
  if (block.matches(".math") || (block.matches("pre, .code-block, table") && !block.contains(other))) return isStart ? blockStart : blockEnd;
  const spots = trace(block);
  let outer = null; // the outermost formatting this end is inside and the selection doesn't stay within
  for (let el = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement; el !== block; el = el.parentElement)
    if (el.matches(".katex, .katex-error, strong, em, del, a, :not(pre) > code") && (el.matches(".katex, .katex-error") || !el.contains(other))) outer = el;
  if (outer) {
    const selected = document.createRange();
    selected.selectNodeContents(outer);
    if (range.compareBoundaryPoints(Range.START_TO_START, selected) > 0) selected.setStart(range.startContainer, range.startOffset);
    if (range.compareBoundaryPoints(Range.END_TO_END, selected) < 0) selected.setEnd(range.endContainer, range.endOffset);
    if (selected.collapsed || !selected.toString()) outer = null; // touching a token is not selecting it
  }
  if (outer) {
    const inside = spots.filter((spot) => outer.contains(spot.node));
    const tag = { STRONG: "strong", B: "strong", EM: "em", I: "em", DEL: "del", A: "link", CODE: "codespan" }[outer.tagName];
    const groups = inside.flatMap((spot) => spot.groups ?? []);
    const group = groups.find((g) => g.type === tag || (outer.matches(".katex, .katex-error") && /Math$/.test(g.type)));
    if (group) return isStart ? group.from : group.to;
    return isStart ? inside.at(0)?.from ?? blockStart : inside.at(-1)?.to ?? blockEnd;
  }
  // Otherwise the nearest visible character on the selected side of the point.
  const point = document.createRange();
  point.setStart(node, offset);
  if (isStart) {
    const spot = spots.find((s) => (s.node === node ? s.index >= offset : point.comparePoint(s.node, s.index) >= 0));
    return spot ? expanded(spot, true) : blockEnd;
  }
  const spot = spots.findLast((s) => (s.node === node ? s.index < offset : point.comparePoint(s.node, s.index + 1) <= 0));
  return spot ? expanded(spot, false) : blockStart;

  function expanded(spot, start) {
    // Element-boundary selections (including Select All) do not have a formatting ancestor.
    // Include delimiters when the full formatted token is selected, even at those boundaries.
    for (const group of spot.groups ?? []) {
      const members = spots.filter((s) => s.groups?.includes(group));
      const first = members[0], last = members.at(-1);
      if (first && last && range.isPointInRange(first.node, first.index) &&
          range.isPointInRange(last.node, last.index + (last.node.nodeType === Node.TEXT_NODE ? 1 : 0)))
        return start ? group.from : group.to;
    }
    return start ? spot.from : spot.to;
  }
}

const ENTITY = /&(?:#x[\da-f]+|#\d+|[a-z][\da-z]*);?/iy;
const entityDecoder = document.createElement("span");
const decodedEntities = new Map();

// What an entity as written decodes to: { length, value }, the characters of it the HTML parser
// takes and the text they make, or null when it isn't one. Each spelling is decoded once.
function decodeEntity(entity) {
  if (decodedEntities.has(entity)) return decodedEntities.get(entity);
  const decode = (html) => ((entityDecoder.innerHTML = html), entityDecoder.textContent);
  const decoded = decode(entity);
  let found = null;
  if (decoded !== entity) {
    // Legacy entities need not end in a semicolon: &copycat is © followed by literal cat.
    // Find the actual decoded prefix rather than assigning those trailing letters to ©.
    found = { length: entity.length, value: decoded };
    for (let n = 2; n <= entity.length; n++) {
      const prefix = decode(entity.slice(0, n));
      if (prefix !== entity.slice(0, n) && decoded.startsWith(prefix)) {
        found = { length: n + (entity[n] === ";" ? 1 : 0), value: prefix };
        break;
      }
    }
  }
  decodedEntities.set(entity, found);
  return found;
}

// Build the visible text from parsed tokens, carrying each character's original source span.
// Advancing through raw tokens consumes link targets, HTML attributes and syntax before matching
// DOM text, so repeated letters in hidden syntax cannot steal the next visible character's place.
function projectSource(tokens) {
  const result = [];
  const positions = (text, raw, map, start = 0) => {
    const exact = raw.indexOf(text, start);
    if (exact >= 0) return map.slice(exact, exact + text.length);
    // Block quotes and list items remove a prefix from each line before their children are parsed.
    // Match complete lines before falling back to characters: their leading content spaces must
    // not match the spaces removed with the quote/list prefix.
    if (text.includes("\n")) {
      const found = [], lines = text.split("\n");
      let at = start;
      for (const [i, line] of lines.entries()) {
        const lineMap = positions(line, raw, map, at);
        for (const position of lineMap) found.push(position);
        if (lineMap.length) at = map.indexOf(lineMap.at(-1), at) + 1;
        if (i < lines.length - 1) {
          const newline = raw.indexOf("\n", at);
          found.push(map[newline]);
          at = newline + 1;
        }
      }
      return found;
    }
    const found = [];
    let at = start;
    for (const ch of text.split("")) {
      const next = raw.indexOf(ch, at);
      if (next < 0) { found.push(map[Math.min(at, map.length - 1)]); continue; }
      found.push(map[next]);
      at = next + 1;
    }
    return found;
  };
  const emit = (text, map, groups, entities = false, legacyEntities = false) => {
    for (let i = 0; i < text.length;) {
      ENTITY.lastIndex = i;
      const candidate = entities && text[i] === "&" && ENTITY.exec(text)?.[0];
      const entity = candidate && (legacyEntities || candidate.endsWith(";")) && decodeEntity(candidate);
      if (entity) {
        const { length, value } = entity;
        for (let j = 0; j < value.length; j++) result.push({ char: value[j], from: map[i], to: map[i + length - 1] + 1, groups });
        i += length;
        continue;
      }
      if (map[i] !== undefined) {
        // marked removes the slash in escaped table pipes before tokenizing the cell.
        const from = text[i] === "|" && source[map[i] - 1] === "\\" && (i === 0 || map[i - 1] < map[i] - 1) ? map[i] - 1 : map[i];
        result.push({ char: text[i], from, to: map[i] + 1, groups });
      }
      i++;
    }
  };
  const walk = (list, raw, map, groups = []) => {
    let at = 0;
    for (const token of list) {
      const ownMap = positions(token.raw, raw, map, at);
      const last = ownMap.at(-1);
      if (last !== undefined) at = Math.max(at, map.indexOf(last, at) + 1);
      const mathFence = token.type === "code" && (token.lang ?? "").match(/^\S*/)[0].toLowerCase() === "math";
      const span = { type: mathFence ? "blockMath" : token.type, from: ownMap[0], to: last + 1 };
      const nested = ["strong", "em", "del", "link", "codespan", "inlineMath", "blockMath"].includes(span.type) ? [...groups, span] : groups;
      if (span.type === "inlineMath" || span.type === "blockMath") {
        result.push({ math: token.text, from: span.from, to: span.to, groups: nested });
      } else if (token.type === "escape") {
        for (const char of token.text) result.push({ char, from: span.from, to: span.to, groups });
      } else if (token.type === "codespan") {
        const prefix = /^`+/.exec(token.raw)?.[0].length ?? 0;
        emit(token.text, positions(token.text, token.raw.replace(/\n/g, " "), ownMap, prefix), nested);
      } else if (token.type === "code") {
        let lineAt = /^ {0,3}(?:`{3,}|~{3,})[^\n]*\n/.exec(token.raw)?.[0].length ?? 0;
        const codeMap = [];
        for (const line of token.text.split("\n")) {
          const next = token.raw.indexOf("\n", lineAt), lineEnd = next < 0 ? token.raw.length : next;
          const original = token.raw.slice(lineAt, lineEnd);
          const from = Math.max(0, original.lastIndexOf(line));
          for (let k = lineAt + from; k < lineAt + from + line.length; k++) codeMap.push(ownMap[k]);
          codeMap.push(ownMap[lineEnd]);
          lineAt = lineEnd + 1;
        }
        emit(token.text, codeMap, nested);
      } else if (token.type === "html") {
        // HTML tokens can span blocks (including <details>). Only their text is visible.
        const re = /<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>|<(?:(?:"[^"]*"|'[^']*')|[^'">])*>/gi;
        let from = 0;
        for (const match of token.raw.matchAll(re)) {
          emit(token.raw.slice(from, match.index), ownMap.slice(from, match.index), groups, true, true);
          from = match.index + match[0].length;
        }
        emit(token.raw.slice(from), ownMap.slice(from), groups, true, true);
      } else if (token.type === "table") {
        const lines = token.raw.split("\n");
        let lineAt = 0;
        for (let row = 0; row < token.rows.length + 1; row++) {
          // Skip the alignment row: its dashes are syntax, not a possible cell value.
          if (row === 1) lineAt += lines[1].length + 1;
          const line = lines[row ? row + 1 : 0], lineMap = ownMap.slice(lineAt, lineAt + line.length);
          const spans = [];
          let cellStart = 0, slashes = 0;
          for (let i = 0; i < line.length; i++) {
            if (line[i] === "|" && slashes % 2 === 0) { spans.push([cellStart, i]); cellStart = i + 1; }
            slashes = line[i] === "\\" ? slashes + 1 : 0;
          }
          spans.push([cellStart, line.length]);
          if (!line.slice(...spans[0]).trim()) spans.shift();
          if (spans.length && !line.slice(...spans.at(-1)).trim()) spans.pop();
          for (const [column, cell] of (row ? token.rows[row - 1] : token.header).entries()) {
            const [from, to] = spans[column] ?? [line.length, line.length];
            const cellMap = positions(cell.text, line.slice(from, to), lineMap.slice(from, to));
            walk(cell.tokens, cell.text, cellMap, nested);
          }
          lineAt += line.length + 1;
        }
      } else if (token.items) {
        walk(token.items, token.raw, ownMap, nested);
      } else if (token.tokens && token.type !== "image") {
        walk(token.tokens, token.raw, ownMap, nested);
      } else if (token.type === "text") {
        emit(token.raw, ownMap, nested, !token.escaped);
      }
    }
  };
  walk(tokens, source, Array.from({ length: source.length }, (_, i) => i));
  return result;
}

// Match DOM text only against the token projection, never against Markdown syntax. Keep one map
// per rendered block: dragging/copying repeatedly need not parse or walk the source again.
function trace(block) {
  if (tracedBlocks.has(block)) return tracedBlocks.get(block);
  sourceText ??= projectSource(sourceTokens); // ordinary rendering and Select All need no character map
  const start = block.getAttribute("data-start"), end = block.getAttribute("data-end");
  const from = Number(start), to = Number(end);
  const projected = sourceText.filter((item) => item.from >= from && item.to <= to);
  let at = 0;
  const walk = (el, spots) => {
    for (const node of el.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) {
        if (!node.data.trim() && !node.parentElement.closest("pre, code") && /\n/.test(node.data)) continue;
        for (let index = 0; index < node.data.length; index++) {
          let match = at;
          while (match < projected.length && projected[match].char !== node.data[index]) match++;
          if (match === projected.length) continue; // whitespace inserted by the renderer
          spots.push({ ...projected[match], node, index });
          at = match + 1;
        }
      } else if (node.matches?.(".katex, .katex-error")) {
        let match = at;
        while (match < projected.length && projected[match].math === undefined) match++;
        if (match < projected.length) { spots.push({ ...projected[match], node, index: 0 }); at = match + 1; }
      } else if (node.nodeType === Node.ELEMENT_NODE && !node.matches("script, style")) walk(node, spots);
    }
  };
  // A single HTML token may render several siblings. Walk them in order so text from the first
  // cannot be mistaken for the same text in the next, including differently spelled entities.
  for (const sibling of content.children) {
    if (sibling.getAttribute("data-start") !== start || sibling.getAttribute("data-end") !== end) continue;
    const spots = [];
    walk(sibling, spots);
    tracedBlocks.set(sibling, spots);
  }
  return tracedBlocks.get(block);
}
