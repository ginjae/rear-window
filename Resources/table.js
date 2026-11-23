// CSV and TSV files, shown as a table that sorts by any column. json.js shows JSON Lines in the same table.

formats.csv = (text) => delimited(text, sniffDelimiter(text));
formats.tsv = (text) => delimited(text, "\t");

function delimited(text, delimiter) {
  const [header = [], ...rows] = parseDelimited(text.replace(/^\uFEFF/, ""), delimiter);
  const width = rows.reduce((n, row) => Math.max(n, row.length), header.length);
  return {
    summary: `${count(rows.length, "row")}, ${count(width, "column")}`,
    views: {
      table: () => showTable(Array.from({ length: width }, (_, c) => header[c] ?? ""), rows.map((cells, i) => ({ n: i + 1, cells })), delimitedField),
      source: () => showSource(text),
    },
  };
}

// How the table shows a field, and sorts by it: a field that reads as a number sorts as one.
const delimitedField = {
  html: (value) => (value ? escapeHTML(value) : ""),
  key: (value) => (!value ? undefined : NUMBER.test(value) ? decimalKey(value.replace(/[,%\s]/g, "")) : value),
  text: (value) => value?.replace(/\r\n?/g, "\n") ?? "",
  copy: (value) => value ?? "",
};

// 42, -3.5, 1,234,567, 1e-9, 12%
const NUMBER = /^\s*[-+]?(?=[.\d])(?:\d{1,3}(?:,\d{3})+|\d*)(?:\.\d+)?(?:[eE][-+]?\d+)?%?\s*$/;

// Decimal sort keys preserve the order of large integers and exponents without floating-point rounding.
function decimalKey(text) {
  const [, sign, whole, fraction = "", exponent = "0"] = /^([-+]?)(\d*)(?:\.(\d+))?(?:e([-+]?\d+))?$/i.exec(text);
  const digits = (whole + fraction).replace(/^0+/, "");
  return {
    text,
    sign: digits ? (sign === "-" ? -1 : 1) : 0,
    magnitude: digits ? BigInt(exponent) + BigInt(digits.length - fraction.length) : 0n,
    digits: digits.replace(/0+$/, ""),
  };
}

function compareDecimals(a, b) {
  if (a.sign !== b.sign) return a.sign - b.sign;
  if (a.magnitude !== b.magnitude) return a.sign * (a.magnitude < b.magnitude ? -1 : 1);
  return a.sign * (a.digits === b.digits ? 0 : a.digits < b.digits ? -1 : 1);
}

// What separates a CSV file's fields: a comma, or the semicolon Excel writes where the comma is the
// decimal mark, or a tab. Count separators in the first record, including a multiline header.
function sniffDelimiter(text) {
  const counts = { ",": 0, ";": 0, "\t": 0 };
  let fieldStart = true, quoted = false, recordStarted = false;
  for (let i = text.charCodeAt(0) === 0xFEFF ? 1 : 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') i++;
      else if (c === '"') quoted = false;
      continue;
    }
    if (c === "\r" || c === "\n") {
      if (recordStarted) break;
      continue;
    }
    recordStarted = true;
    if (c in counts) {
      counts[c]++;
      fieldStart = true;
    } else {
      quoted = fieldStart && c === '"';
      fieldStart = false;
    }
  }
  return Object.keys(counts).reduce((best, delimiter) => counts[delimiter] > counts[best] ? delimiter : best);
}

// Rows of fields, as RFC 4180 has them: a field in double quotes can hold the delimiter, line breaks,
// and "" for a quote. Quotes elsewhere are kept as written. Blank lines are skipped.
function parseDelimited(text, delimiter) {
  const rows = [], special = new RegExp(`["${delimiter}\\r\\n]`, "g");
  let row = [], field = "", fieldStart = 0, hasQuote = false;
  const endRow = () => {
    if (row.length > 1 || row[0] || hasQuote) rows.push(row);
    row = [];
    hasQuote = false;
  };
  for (let i = 0; ; ) {
    if (text[i] === '"' && i === fieldStart) {
      hasQuote = true;
      // A quoted field runs to the quote not followed by another.
      for (let from = i + 1; ; ) {
        const quote = text.indexOf('"', from);
        field += text.slice(from, quote < 0 ? undefined : quote);
        if (quote < 0) i = text.length;
        else if (text[quote + 1] === '"') {
          field += '"';
          from = quote + 2;
          continue;
        } else i = quote + 1;
        break;
      }
      continue;
    }
    special.lastIndex = i;
    const m = special.exec(text);
    field += text.slice(i, m?.index);
    if (!m) break;
    i = m.index + 1;
    if (m[0] === '"') field += '"';
    else {
      if (m[0] === "\r" && text[i] === "\n") i++;
      row.push(field);
      field = "";
      fieldStart = i;
      if (m[0] !== delimiter) endRow();
    }
  }
  row.push(field);
  endRow();
  return rows;
}

// The table on screen. columns: their names. rows: { n, cells }, where n labels the row. cell says how
// to show a cell's value: html(value), text(value) for what that html shows, and key(value) to sort
// by: a decimal key, text, or undefined for an empty cell. Numeric columns line up on the right.
// Rows are made as they're drawn (see drawPaged).
let sheet = null;
let sorting = null; // [column, 1 or -1] while sorted; kept when the file reloads

function showTable(columns, rows, cell) {
  const keys = columns.map((_, c) => rows.map((row) => cell.key(row.cells[c])));
  const numeric = keys.map((column) => column.some((key) => key !== undefined) && column.every((key) => key === undefined || typeof key === "object"));
  const head = columns.map((name, c) => `<th scope="col" tabindex="0" data-column="${c}"${numeric[c] ? ' class="numeric"' : ""}>${escapeHTML(name)}</th>`);
  content.innerHTML = `<table class="sheet"><thead><tr><th class="row-number"></th>${head.join("")}</tr></thead><tbody></tbody></table>`;
  sheet = { columns, rows, cell, keys, numeric };
  if (sorting?.[0] >= columns.length) sorting = null;
  sortRows();
}

// Fills the table body in file order, or sorted by the chosen column with empty cells last.
function sortRows() {
  const { columns, rows, cell, keys, numeric } = sheet;
  const order = rows.map((_, i) => i);
  if (sorting) {
    const [c, direction] = sorting, collator = new Intl.Collator(undefined, { numeric: true });
    order.sort((a, b) => {
      const x = keys[c][a], y = keys[c][b];
      if (x === undefined || y === undefined) return (x === undefined) - (y === undefined);
      return direction * (numeric[c] ? compareDecimals(x, y) : collator.compare(x.text ?? x, y.text ?? y));
    });
  }
  sheet.order = order;
  const body = content.querySelector(".sheet tbody");
  body.replaceChildren();
  drawPaged(body, {
    length: rows.length,
    html: (i) => {
      const row = rows[order[i]];
      return `<tr data-row="${i}"><td class="row-number" data-n="${row.n}"></td>${columns.map((_, c) => (numeric[c] ? '<td class="numeric">' : "<td>") + cell.html(row.cells[c]) + "</td>").join("")}</tr>`;
    },
    text: (i) => columns.map((_, c) => cell.text(rows[order[i]].cells[c])).join("\n"), // cells apart, as search() has them
  });
  for (const th of content.querySelectorAll(".sheet th[data-column]")) {
    const sorted = sorting?.[0] === Number(th.dataset.column);
    if (sorted) th.setAttribute("aria-sort", sorting[1] > 0 ? "ascending" : "descending");
    else th.removeAttribute("aria-sort");
  }
}

// Activating a column's name sorts by it, ascending, then descending, then back to file order.
function sortColumn(th) {
  const c = Number(th.dataset.column);
  sorting = sorting?.[0] !== c ? [c, 1] : sorting[1] > 0 ? [c, -1] : null;
  sortRows();
  refreshFind();
}

content.addEventListener("click", (e) => {
  const th = e.target.closest(".sheet th[data-column]");
  if (th && getSelection().isCollapsed) sortColumn(th);
});

content.addEventListener("keydown", (e) => {
  const th = e.target.closest(".sheet th[data-column]");
  if (!th || e.repeat || ![" ", "Enter"].includes(e.key) || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
  e.preventDefault();
  sortColumn(th);
});

// Clamp a selection to an element or text node. Comparing the clamped endpoints also excludes a
// cell/row that the selection merely touches, such as ending at the next row's first character.
function dataSelectionPart(range, node) {
  const part = document.createRange();
  part.selectNodeContents(node);
  if (range.compareBoundaryPoints(Range.END_TO_START, part) >= 0 || range.compareBoundaryPoints(Range.START_TO_END, part) <= 0) {
    part.collapse(true);
    return part;
  }
  if (range.compareBoundaryPoints(Range.START_TO_START, part) > 0) part.setStart(range.startContainer, range.startOffset);
  if (range.compareBoundaryPoints(Range.END_TO_END, part) < 0) part.setEnd(range.endContainer, range.endOffset);
  return part;
}

function dataTextNodes(root) {
  const nodes = [], walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode, parent = node.parentElement;
    if (node.data.length && dataElementVisible(parent)) nodes.push(node);
  }
  return nodes;
}

function dataElementVisible(element) {
  if (!element.getClientRects().length || getComputedStyle(element).visibility === "hidden") return false;
  // WebKit can keep descendant rectangles immediately after a details toggle. Only its first
  // summary is visible when closed; checking the ancestor also excludes generated-only children.
  for (let ancestor = element; ancestor; ancestor = ancestor.parentElement) {
    if (ancestor.tagName !== "DETAILS" || ancestor.open) continue;
    const summary = [...ancestor.children].find((child) => child.tagName === "SUMMARY");
    if (!summary?.contains(element)) return false;
  }
  return true;
}

// Native Select All can use text-node endpoints instead of selecting the container itself. Check
// both forms, ignoring the unrendered children of folded JSON objects. This also lets a paged view
// copy all its data without drawing thousands of extra rows just to put them on the clipboard.
function dataSelectionCovers(range, root) {
  if (coversContents(range, root)) return true;
  const nodes = dataTextNodes(root);
  return nodes.length > 0 && range.comparePoint(nodes[0], 0) === 0 && range.comparePoint(nodes.at(-1), nodes.at(-1).length) === 0;
}

// Whether copying takes in everything: Select All, or a selection over every row of a list drawn whole.
const dataSelectsAll = (range, root) =>
  isWholeContentSelected(range) || (paged?.from === 0 && paged.to === paged.length && dataSelectionCovers(range, root));

// Whether a selection takes in some of a cell or tree row that it intersects: some of its text, or
// all of one with none, like an empty field or a folded object.
function dataSelectionIncludes(range, element) {
  const nodes = dataTextNodes(element);
  if (nodes.length) return nodes.some((node) => coveredOffsets(range, node));
  return dataSelectionCovers(range, element) && !dataSelectionPart(range, element).collapsed;
}

function dataSelectedText(range, root) {
  let text = "", previousRow = null;
  for (const node of dataTextNodes(root)) {
    const part = coveredOffsets(range, node);
    if (!part) continue;
    const row = node.parentElement.closest(".tree [data-start]");
    if (text && row !== previousRow) text += "\n";
    text += node.data.slice(...part);
    previousRow = row;
  }
  return text;
}

// A table selection copies cells as TSV, leaving out the generated row-number column. Whole-table
// selection includes rows not drawn yet and follows the current sort order. Quoting preserves tabs,
// line breaks and quotes inside a field when pasted into a spreadsheet.
addEventListener("copy", (event) => {
  if (shown.view !== "table" || !sheet || !getSelection().rangeCount) return;
  const range = getSelection().getRangeAt(0), table = content.querySelector(".sheet");
  if (range.collapsed || !table || dataSelectionPart(range, table).collapsed) return;
  const { columns, rows, cell, order } = sheet;
  const field = (value) => (cell.copy ?? cell.text)(value);
  const quote = (value) => /[\t\r\n"]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
  let selectedRows;
  if (dataSelectsAll(range, table)) {
    selectedRows = [columns, ...order.map((i) => columns.map((_, c) => field(rows[i].cells[c])))];
  } else {
    // Empty fields and folded objects have no selectable text, but still occupy a cell in TSV.
    const selected = [...table.querySelectorAll("th[data-column], td:not(.row-number)")]
      .filter((td) => range.intersectsNode(td) && (dataSelectionIncludes(range, td) || coversNode(range, td)));
    const valueAt = (td) => {
      const c = td.cellIndex - 1;
      return td.tagName === "TH" ? columns[c] : field(rows[order[Number(td.parentElement.dataset.row)]].cells[c]);
    };
    // A whole cell copies its value, including an object whose collapsed label has no text nodes.
    // Let the browser copy an ordinary substring inside one cell, including its rich text.
    if (selected.length < 2) {
      const td = selected[0];
      if (!td || !dataSelectionCovers(range, td)) return;
      const value = valueAt(td);
      event.clipboardData.setData("text/plain", /[\t\r\n]/.test(value) ? quote(value) : value);
      event.preventDefault();
      return;
    }
    selectedRows = [];
    let previousRow;
    for (const td of selected) {
      const tr = td.parentElement;
      if (tr !== previousRow) selectedRows.push([]);
      selectedRows.at(-1).push(dataSelectionCovers(range, td) ? valueAt(td) : dataSelectedText(range, td));
      previousRow = tr;
    }
  }
  event.clipboardData.setData("text/plain", selectedRows.map((row) => row.map(quote).join("\t")).join("\n"));
  event.preventDefault();
});
