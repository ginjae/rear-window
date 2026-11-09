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
  const body = content.querySelector(".sheet tbody");
  body.replaceChildren();
  drawPaged(body, {
    length: rows.length,
    html: (i) => {
      const row = rows[order[i]];
      return `<tr><td class="row-number" data-n="${row.n}"></td>${columns.map((_, c) => (numeric[c] ? '<td class="numeric">' : "<td>") + cell.html(row.cells[c]) + "</td>").join("")}</tr>`;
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
