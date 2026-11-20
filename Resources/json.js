// JSON and JSON Lines files, shown as a tree that folds, or as a table when they hold a list of objects.
// Copying from the tree gives the JSON behind the selection, exactly as the file has it.

let jsonSource = ""; // the file on screen, which tree rows point into
let openAll = true; // a small file's tree opens fully; a big one's only its top level

formats.json = (text) => {
  jsonSource = text;
  let root;
  try {
    root = parseJSON(text, 0, text.length);
  } catch (problem) {
    const summary = Number.isInteger(problem.at) ? "Not valid JSON" : "JSON tree unavailable";
    return { summary, views: { source: () => showSource(text, "json", Number.isInteger(problem.at) ? problem : undefined) } };
  }
  const list = root.children ?? [];
  const records = root.type === "array" && list.length && list.every((child) => child.type === "object");
  // The tree's top level is what the root holds, or the root alone when it holds nothing.
  const top = list.length ? list.map((child, i) => [child, ...label(root, child, i)]) : [[root, "", ""]];
  return {
    summary: root.type === "object" ? count(list.length, "key") : root.type === "array" ? count(list.length, "item") : root.type,
    // A list of objects is most likely records, so it shows as a table first.
    views: {
      ...(records && { table: () => showRecords(list.map((node, n) => ({ n: n + 1, node }))) }),
      tree: () => showTree(root.values, top),
      source: () => showSource(text, "json"),
    },
  };
};

// JSON Lines: one value a line. A line that isn't JSON shows as written and marked; the rest still show.
formats.jsonl = (text) => {
  jsonSource = text;
  const lines = [];
  const breaks = text.matchAll(/\r\n?|\n/g);
  for (let start = text[0] === "\uFEFF" ? 1 : 0, n = 1; start < text.length; n++) {
    const lineBreak = breaks.next().value;
    const end = lineBreak?.index ?? text.length;
    if (!/^[ \t]*$/.test(text.slice(start, end))) {
      try {
        lines.push({ n, node: parseJSON(text, start, end) });
      } catch ({ message }) {
        lines.push({ n, node: { type: "problem", start, end, message } });
      }
    }
    start = lineBreak ? end + lineBreak[0].length : text.length;
  }
  const invalid = lines.filter((line) => line.node.type === "problem").length;
  const objects = lines.filter((line) => line.node.type === "object").length;
  const values = lines.reduce((sum, line) => sum + (line.node.values ?? 1), 0);
  return {
    summary: count(lines.length, "line") + (invalid ? `, ${count(invalid, "invalid line")}` : ""),
    views: {
      ...(objects && objects + invalid === lines.length && { table: () => showRecords(lines) }),
      tree: () => showTree(values, lines.map(({ n, node }) => [node, indexLabel(n), ""])),
      source: () => showSource(text, "json"),
    },
  };
};

// Parses the JSON in text[from, to). Comments and trailing commas are allowed, as in tsconfig.json and
// VS Code's settings. Every value keeps its place in the text, and numbers keep their digits as
// written: JSON.parse would round big integers and move keys that look like numbers to the front.
// An object's children carry their key and where it starts. Throws { message, at } where the text
// stops being JSON.
function parseJSON(source, from, to) {
  const text = source.slice(from, to);
  let i = from === 0 && text[0] === "\uFEFF" ? 1 : 0, values = 0;
  const fail = (message) => {
    throw { message, at: from + i };
  };
  const GAP = /(?:[ \t\r\n]+|\/\/[^\r\n]*|\/\*[\s\S]*?\*\/)*/y;
  const STRING = /(?:[^"\\\x00-\x1F]|\\(?:["\\/bfnrt]|u[\da-fA-F]{4}))*/y;
  const NUMBER = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][-+]?\d+)?|true\b|false\b|null\b/y;
  const match = (pattern) => {
    pattern.lastIndex = i;
    return pattern.exec(text)?.[0] ?? null;
  };
  const skip = () => {
    i += match(GAP)?.length ?? 0;
    if (i >= text.length) fail("The text ends too soon");
  };
  const string = () => {
    if (text[i] !== '"') fail("Expected a string in double quotes");
    const start = i++;
    i += match(STRING).length;
    if (text[i] !== '"') {
      if (text[i] === "\\") fail("Invalid escape in string");
      if (i < text.length) fail("Unescaped control character in string");
      fail("Unterminated string");
    }
    const value = JSON.parse(text.slice(start, ++i));
    return { type: "string", start: from + start, end: from + i, value };
  };
  const value = () => {
    skip();
    values++;
    const start = from + i, c = text[i];
    if (c === '"') return string();
    if (c !== "{" && c !== "[") {
      const raw = match(NUMBER) ?? fail("Expected a value");
      i += raw.length;
      return { type: c === "t" || c === "f" ? "boolean" : c === "n" ? "null" : "number", start, end: from + i, raw };
    }
    const close = c === "{" ? "}" : "]", list = [];
    i++;
    for (;;) {
      skip();
      if (text[i] === close) break;
      if (c === "{") {
        const key = string();
        skip();
        if (text[i] !== ":") fail("Expected ':' after the key");
        i++;
        list.push(Object.assign(value(), { key: key.value, keyStart: key.start }));
      } else list.push(value());
      skip();
      if (text[i] === ",") i++;
      else if (text[i] !== close) fail(`Expected ',' or '${close}'`);
    }
    i++;
    return { type: c === "{" ? "object" : "array", start, end: from + i, children: list };
  };
  const root = value();
  i += match(GAP)?.length ?? 0;
  if (i < text.length) fail("Expected the end of the text after the value");
  root.values = values;
  return root;
}

// The tree. items: [node, label html, label text] for its top level, which is drawn a page at a time
// (see drawPaged).
function showTree(values, items) {
  openAll = values <= 5000;
  folded = [];
  beforeSearch = buildMatching;
  content.innerHTML = '<div class="tree"></div>';
  drawPaged(content.firstChild, {
    length: items.length,
    html: (i) => rows(items[i][0], 0, items[i][1]),
    text: (i) => rowsText(items[i][0], items[i][2]),
  });
}

// A child's label: its key in an object, its index in an array. Indices and line numbers are
// generated content, so find and copying pass over them.
const label = (parent, child, i) => (parent.type === "object" ? [`<span class="key">${escapeHTML(child.key)}</span><span class="colon">: </span>`, child.key + ": "] : [indexLabel(i), ""]);
const indexLabel = (i) => `<span class="index" data-index="${i}"></span>`;

// A value's rows: a toggle for an object or array with something in it, else one row. Each row notes
// where it sits in the source, from its key to the end of its value, for copying. The top level
// (depth 0) starts open, and everything does in a small file. A list too long to open quickly
// starts folded, and its rows are made when it opens or find looks in it.
function rows(node, depth, labelHTML = "") {
  const range = `data-start="${node.keyStart ?? node.start}" data-end="${node.end}"`;
  if (node.type === "problem")
    return `<div class="row problem" title="${escapeHTML(node.message)}" ${range}>${labelHTML}${escapeHTML(jsonSource.slice(node.start, node.end))}</div>`;
  if (!node.children?.length) return `<div class="row" ${range}>${labelHTML}${value(node)}</div>`;
  const long = node.children.length > 1000;
  const size = count(node.children.length, node.type === "object" ? "key" : "item");
  const summary = `<summary ${range} data-head="${node.start + 1}">${labelHTML}<span class="size" data-size="${size}"></span></summary>`;
  if (long) return `<details data-folded="${folded.push([node, depth]) - 1}">${summary}</details>`;
  return `<details${depth === 0 || openAll ? " open" : ""}>${summary}${childRows(node, depth + 1)}</details>`;
}

// In one <div>: WebKit takes time for each child added to a <details> that grows with how many it
// has, so 5,000 children directly in one would take seconds to add.
const childRows = (node, depth) => `<div>${node.children.map((child, i) => rows(child, depth, label(node, child, i)[0])).join("")}</div>`;

function value(node) {
  if (node.type === "string") return `<span class="string">${escapeHTML(valueText(node))}</span>`;
  if (node.type === "object" || node.type === "array") return `<span class="punctuation">${node.type === "object" ? "{}" : "[]"}</span>`;
  return `<span class="${node.type}">${node.raw}</span>`;
}

// What rows() shows, a line break between rows as search() has them, for finding in what isn't drawn.
function rowsText(node, labelText = "") {
  if (node.type === "problem") return labelText + jsonSource.slice(node.start, node.end);
  if (!node.children?.length) return labelText + valueText(node);
  return [labelText, ...node.children.map((child, i) => rowsText(child, label(node, child, i)[1]))].join("\n");
}

const valueText = (node) => (node.type === "string" ? JSON.stringify(node.value) : node.type === "object" ? "{}" : node.type === "array" ? "[]" : node.raw);

// Folded lists whose rows aren't made yet: [node, depth], by their details' data-folded.
let folded = [];

function unfold(details) {
  const index = details.dataset.folded;
  if (index === undefined) return;
  const [node, depth] = folded[index];
  delete folded[index];
  delete details.dataset.folded;
  details.insertAdjacentHTML("beforeend", childRows(node, depth + 1));
}

content.addEventListener("toggle", (e) => { if (e.target.open) unfold(e.target); }, true); // toggle can be captured

// Before find searches the page: makes the rows of folded lists that hold the needle.
function buildMatching(needle) {
  const pending = [...content.querySelectorAll("details[data-folded]")];
  for (const details of pending) {
    if (!rowsText(folded[details.dataset.folded][0]).toLowerCase().includes(needle)) continue;
    unfold(details);
    for (const nested of details.querySelectorAll("details[data-folded]")) pending.push(nested);
  }
}

// Objects as a table's rows, one column per key in the order keys first appear, with nested objects
// and arrays folded in their cells. records: [{ n, node }]; a line of JSON Lines that isn't JSON
// shows as written in the first column.
function showRecords(records) {
  const columns = [], column = new Map();
  for (const { node } of records) for (const { key } of node.children ?? []) if (!column.has(key)) column.set(key, columns.push(key) - 1);
  if (!columns.length && records.some(({ node }) => node.type === "problem")) columns.push("Value");
  openAll = false;
  folded = [];
  beforeSearch = buildMatching;
  const cells = (node) => {
    const cells = [];
    if (node.type === "problem") cells[0] = node;
    else for (const child of node.children) cells[column.get(child.key)] = child;
    return cells;
  };
  showTable(columns, records.map(({ n, node }) => ({ n, cells: cells(node) })), jsonCell);
}

// How the table shows a value (see showTable): strings without their quotes.
const jsonCell = {
  html(node) {
    if (!node) return "";
    if (node.type === "string") return escapeHTML(node.value);
    if (node.type === "problem") return `<span class="problem" title="${escapeHTML(node.message)}">${escapeHTML(jsonSource.slice(node.start, node.end))}</span>`;
    return node.children?.length ? `<div class="tree">${rows(node, 1)}</div>` : value(node);
  },
  key: (node) => (!node || node.type === "problem" || node.children?.length ? undefined : node.type === "number" ? decimalKey(node.raw) : node.type === "string" ? node.value || undefined : valueText(node)),
  text: (node) => (!node ? "" : node.type === "string" ? node.value.replace(/\r\n?/g, "\n") : rowsText(node)),
  copy: (node) => (!node ? "" : node.type === "string" ? node.value : jsonSource.slice(node.start, node.end)),
};

// Copying from the tree puts the JSON behind the selected rows on the clipboard, exactly as the file
// has it. A selection within one row copies its text, as usual; selecting everything copies the file.
addEventListener("copy", (event) => {
  if (!["json", "jsonl"].includes(shown.format) || shown.view !== "tree" || !getSelection().rangeCount) return;
  const range = getSelection().getRangeAt(0), tree = content.querySelector(".tree");
  if (range.collapsed || !tree || dataSelectionPart(range, tree).collapsed) return;
  let text;
  if (isWholeContentSelected(range) || (paged?.from === 0 && paged.to === paged.length && dataSelectionCovers(range, tree))) text = jsonSource;
  else {
    const selected = [...tree.querySelectorAll("[data-start]")]
      .filter((row) => dataElementVisible(row) && (dataSelectedText(range, row).length ||
        (!dataTextNodes(row).length && dataSelectionCovers(range, row) && !dataSelectionPart(range, row).collapsed)));
    const from = selected[0], to = selected.at(-1);
    if (!from) return;
    if (from === to) {
      // A folded array item may show only a generated index and size. Its selected summary still
      // represents an object/array, even though there is no DOM text for native copying.
      if (from.matches("summary") && !dataTextNodes(from).length && dataSelectionCovers(range, from))
        text = jsonSource.slice(Number(from.dataset.start), Number(from.dataset.end));
      else return;
    } else {
      // Ending on an open object's first line takes only its opening bracket.
      const end = to.matches("summary") && to.parentElement.open ? Number(to.dataset.head) : Number(to.dataset.end);
      text = jsonSource.slice(Number(from.dataset.start), end);
    }
  }
  event.clipboardData.setData("text/plain", text);
  event.preventDefault();
});
