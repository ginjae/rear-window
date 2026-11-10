// CSV and TSV files, shown as a table that sorts by any column. json.js shows JSON Lines in the same table.

formats.csv = (text) => delimited(text, sniffDelimiter(text));
formats.tsv = (text) => delimited(text, "\t");

function delimited(text, delimiter) {
  const [header = [], ...rows] = parseDelimited(text, delimiter);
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
  key: (value) => (!value ? undefined : NUMBER.test(value) ? Number(value.replace(/[,%\s]/g, "")) : value),
  text: (value) => value ?? "",
};

// 42, -3.5, 1,234,567, 1e-9, 12%
const NUMBER = /^\s*[-+]?(?=[.\d])(?:\d{1,3}(?:,\d{3})+|\d*)(?:\.\d+)?(?:[eE][-+]?\d+)?%?\s*$/;

// What separates a CSV file's fields: a comma, or the semicolon Excel writes where the comma is the
// decimal mark, or a tab. Whichever splits the first line most, ignoring quoted text.
function sniffDelimiter(text) {
  const line = text.slice(0, text.indexOf("\n") >>> 0).replace(/"[^"]*"/g, "");
  return [";", "\t"].reduce((best, d) => (line.split(d).length > line.split(best).length ? d : best), ",");
}

// Rows of fields, as RFC 4180 has them: a field in double quotes can hold the delimiter, line breaks,
// and "" for a quote. Quotes elsewhere are kept as written. Blank lines are skipped.
function parseDelimited(text, delimiter) {
  const rows = [], special = new RegExp(`["${delimiter}\\n]`, "g");
  let row = [], field = "", fieldStart = 0;
  const endRow = () => {
    if (row.length > 1 || row[0]) rows.push(row);
    row = [];
  };
  for (let i = 0; ; ) {
    if (text[i] === '"' && i === fieldStart) {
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
      row.push(field);
      field = "";
      fieldStart = i;
      if (m[0] === "\n") endRow();
    }
  }
  row.push(field);
  endRow();
  return rows;
}

// The table on screen. columns: their names. rows: { n, cells }, where n labels the row. cell says how
// to show a cell's value: html(value), text(value) for what that html shows, and key(value) to sort
// by: a number, text, or undefined for an empty cell. A column whose every key is a number sorts as
// numbers and lines up on the right. Rows are made as they're drawn (see drawPaged).
let sheet = null;
let sorting = null; // [column, 1 or -1] while sorted; kept when the file reloads

function showTable(columns, rows, cell) {
  const keys = columns.map((_, c) => rows.map((row) => cell.key(row.cells[c])));
  const numeric = keys.map((column) => column.some((key) => key !== undefined) && column.every((key) => key === undefined || typeof key === "number"));
  const head = columns.map((name, c) => `<th data-column="${c}"${numeric[c] ? ' class="numeric"' : ""}>${escapeHTML(name)}</th>`);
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
      return direction * (numeric[c] ? x - y : collator.compare(String(x), String(y)));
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

// Clicking a column's name sorts by it, ascending, then descending, then back to file order.
content.addEventListener("click", (e) => {
  const th = e.target.closest(".sheet th[data-column]");
  if (!th || !getSelection().isCollapsed) return; // not when the click ends a text selection
  const c = Number(th.dataset.column);
  sorting = sorting?.[0] !== c ? [c, 1] : sorting[1] > 0 ? [c, -1] : null;
  sortRows();
  refreshFind();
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
  const whole = document.createRange();
  whole.selectNodeContents(root);
  if (range.compareBoundaryPoints(Range.START_TO_START, whole) <= 0 && range.compareBoundaryPoints(Range.END_TO_END, whole) >= 0) return true;
  const nodes = dataTextNodes(root);
  return nodes.length > 0 && range.comparePoint(nodes[0], 0) === 0 && range.comparePoint(nodes.at(-1), nodes.at(-1).length) === 0;
}

function dataSelectedText(range, root) {
  let text = "", previousRow = null;
  for (const node of dataTextNodes(root)) {
    const selected = dataSelectionPart(range, node).toString();
    if (!selected) continue;
    const row = node.parentElement.closest(".tree [data-start]");
    if (text && row !== previousRow) text += "\n";
    text += selected;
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
  const quote = (value) => /[\t\n"]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
  let selectedRows;
  if (isWholeContentSelected(range) || (paged?.from === 0 && paged.to === paged.length && dataSelectionCovers(range, table))) {
    selectedRows = [columns, ...order.map((i) => columns.map((_, c) => field(rows[i].cells[c])))];
  } else {
    const selected = [...table.querySelectorAll("th[data-column], td:not(.row-number)")]
      .filter((td) => {
        if (dataSelectedText(range, td).length) return true;
        if (!dataTextNodes(td).length && dataSelectionCovers(range, td) && !dataSelectionPart(range, td).collapsed) return true;
        // Empty fields and folded objects have no selectable text, but still occupy a cell in TSV.
        const whole = document.createRange();
        whole.selectNode(td);
        return range.compareBoundaryPoints(Range.START_TO_START, whole) <= 0 && range.compareBoundaryPoints(Range.END_TO_END, whole) >= 0;
      });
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
      event.clipboardData.setData("text/plain", /[\t\n]/.test(value) ? quote(value) : value);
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
