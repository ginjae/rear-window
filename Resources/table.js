// CSV and TSV files, shown as a table that sorts by any column. json.js shows JSON Lines in the same table.

formats.csv = (text) => delimited(text, sniffDelimiter(text));
formats.tsv = (text) => delimited(text, "\t");

function delimited(text, delimiter) {
  const [header = [], ...rows] = parseDelimited(text, delimiter);
  const width = rows.reduce((n, row) => Math.max(n, row.length), header.length);
  const columns = Array.from({ length: width }, (_, c) => header[c] ?? "");
  // A column whose every value is a number sorts as numbers; any other sorts as text.
  const numeric = columns.map((_, c) => rows.some((row) => row[c]) && rows.every((row) => !row[c] || NUMBER.test(row[c])));
  const key = (value, c) => (!value ? undefined : numeric[c] ? Number(value.replace(/[,%\s]/g, "")) : value);
  return {
    summary: `${count(rows.length, "row")}, ${count(width, "column")}`,
    views: {
      table: () => showTable(columns, rows.map((row, i) => ({ n: i + 1, cells: row.map((value, c) => [escapeHTML(value), key(value, c), value]) }))),
      source: () => showSource(text),
    },
  };
}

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

// The table on screen. columns: their names. rows: { n, cells }, where n labels the row and each cell
// is [html, key, text]: key is what it sorts by, a number or text, or undefined for an empty cell;
// text is what the html shows.
let sheet = null;
let sorting = null; // [column, 1 or -1] while sorted; kept when the file reloads

// A big table is drawn this many rows at a time, more as you scroll down or find text further on:
// the browser takes seconds to lay out a hundred thousand rows.
const PAGE = 1000;

function showTable(columns, rows) {
  const numeric = columns.map((_, c) => {
    const keys = rows.map((row) => row.cells[c]?.[1]).filter((key) => key !== undefined);
    return keys.length > 0 && keys.every((key) => typeof key === "number");
  });
  const cell = (c) => (numeric[c] ? '<td class="number">' : "<td>");
  for (const row of rows)
    row.html = `<tr><td class="n" data-n="${row.n}"></td>${columns.map((_, c) => cell(c) + (row.cells[c]?.[0] ?? "") + "</td>").join("")}</tr>`;
  const head = columns.map((name, c) => `<th data-column="${c}"${numeric[c] ? ' class="number"' : ""}>${escapeHTML(name)}</th>`);
  content.innerHTML = `<table class="sheet"><thead><tr><th class="n"></th>${head.join("")}</tr></thead><tbody></tbody></table>`;
  sheet = { rows, numeric, order: rows, drawn: 0 };
  if (sorting?.[0] >= columns.length) sorting = null;
  sortRows();
  undrawn = { count: (needle) => undrawnRows().reduce((n, row) => n + occurrences(row, needle).length, 0), reveal };
}

// Fills the table body in file order, or sorted by the chosen column with empty cells last.
function sortRows() {
  sheet.order = [...sheet.rows];
  if (sorting) {
    const [c, direction] = sorting, collator = new Intl.Collator(undefined, { numeric: true });
    sheet.order.sort((a, b) => {
      const x = a.cells[c]?.[1], y = b.cells[c]?.[1];
      if (x === undefined || y === undefined) return (x === undefined) - (y === undefined);
      return direction * (sheet.numeric[c] ? x - y : collator.compare(String(x), String(y)));
    });
  }
  content.querySelector(".sheet tbody").replaceChildren();
  sheet.drawn = 0;
  drawRows(PAGE);
  for (const th of content.querySelectorAll(".sheet th[data-column]")) {
    const sorted = sorting?.[0] === Number(th.dataset.column);
    if (sorted) th.setAttribute("aria-sort", sorting[1] > 0 ? "ascending" : "descending");
    else th.removeAttribute("aria-sort");
  }
}

function drawRows(upTo) {
  const rows = sheet.order.slice(sheet.drawn, upTo);
  content.querySelector(".sheet tbody").insertAdjacentHTML("beforeend", rows.map((row) => row.html).join(""));
  sheet.drawn += rows.length;
}

const undrawnRows = () => (sheet && document.contains(content.querySelector(".sheet")) ? sheet.order.slice(sheet.drawn) : []);

// Where the lowercased needle occurs in a row's text, as find counts them: one after another, not overlapping.
function occurrences(row, needle) {
  row.lower ??= row.cells.map((cell) => cell[2] ?? "").join("\n").toLowerCase(); // cells apart, as search() has them
  const found = [];
  for (let i = row.lower.indexOf(needle); i >= 0; i = row.lower.indexOf(needle, i + needle.length)) found.push(i);
  return found;
}

// Draws the rows through the one holding the k-th match not yet drawn.
function reveal(needle, k) {
  for (const [i, row] of undrawnRows().entries()) {
    k -= occurrences(row, needle).length;
    if (k < 0) return drawRows(sheet.drawn + i + 1);
  }
}

// Draws the next rows as the end of the table comes near.
addEventListener("scroll", () => {
  if (undrawnRows().length && scrollY + innerHeight * 2 > document.documentElement.scrollHeight) {
    drawRows(sheet.drawn + PAGE);
    refreshFind();
  }
});

// Clicking a column's name sorts by it, ascending, then descending, then back to file order.
content.addEventListener("click", (e) => {
  const th = e.target.closest(".sheet th[data-column]");
  if (!th || !getSelection().isCollapsed) return; // not when the click ends a text selection
  const c = Number(th.dataset.column);
  sorting = sorting?.[0] !== c ? [c, 1] : sorting[1] > 0 ? [c, -1] : null;
  sortRows();
  refreshFind();
});
