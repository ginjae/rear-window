const failures = [];
let passed = 0;
const check = (name, actual, expected) => {
  if (actual === expected) passed++;
  else failures.push({ name, actual, expected });
};
const reset = (text, format, view) => {
  getSelection().removeAllRanges();
  findQuery = "";
  sorting = null;
  render(text, "file:///tmp/selection-test." + format, format, view);
};
const select = (start, from, end = start, to = from) => {
  wholeSelection = null; // a new manual drag clears explicit Select All
  const range = document.createRange();
  range.setStart(start, from);
  range.setEnd(end, to);
  getSelection().removeAllRanges();
  getSelection().addRange(range);
  return range;
};
const all = (node = content) => {
  if (node === content) return selectAllContent();
  wholeSelection = null;
  const range = document.createRange();
  range.selectNodeContents(node);
  getSelection().removeAllRanges();
  getSelection().addRange(range);
};
const copy = () => {
  const data = new DataTransfer();
  const event = new ClipboardEvent("copy", { clipboardData: data, bubbles: true, cancelable: true });
  document.dispatchEvent(event);
  return event.defaultPrevented ? data.getData("text/plain") : null;
};
const text = (selector) => content.querySelector(selector).firstChild;

reset("name,value\nalpha,1\nbeta,2", "csv", "table");
select(text("tbody tr:first-child td:nth-child(2)"), 0, text("tbody tr:first-child td:nth-child(2)"), 2);
check("range before unrelated cell clamps empty", dataSelectionPart(getSelection().getRangeAt(0), content.querySelector("tbody tr:nth-child(2) td:nth-child(2)")).collapsed, true);
select(text("tbody tr:nth-child(2) td:nth-child(2)"), 0, text("tbody tr:nth-child(2) td:nth-child(2)"), 2);
check("range after unrelated cell clamps empty", dataSelectionPart(getSelection().getRangeAt(0), content.querySelector("tbody tr:first-child td:nth-child(2)")).collapsed, true);
all();
check("CSV full copy omits row numbers", copy(), "name\tvalue\nalpha\t1\nbeta\t2");
select(text("tbody tr:first-child td:nth-child(2)"), 1, text("tbody tr:first-child td:nth-child(2)"), 4);
check("partial cell uses native copy", copy(), null);
select(text("tbody tr:first-child td:nth-child(2)"), 2, text("tbody tr:nth-child(2) td:nth-child(3)"), 1);
check("cross-cell partial endpoints", copy(), "pha\t1\nbeta\t2");
select(text("tbody tr:first-child td:nth-child(2)"), 0, text("tbody tr:nth-child(2) td:nth-child(2)"), 0);
check("range ending at next row start excludes its first cell text", copy(), "alpha\t1");
getSelection().collapse(content, 0);
check("collapsed table range does not override clipboard", copy(), null);

reset('name,note\nalpha,"line 1\nline 2"\nbeta,"a""b"', "csv", "table");
all();
check("TSV quotes embedded line breaks and quotes", copy(), 'name\tnote\nalpha\t"line 1\nline 2"\nbeta\t"a""b"');
all(content.querySelector("tbody tr:first-child td:nth-child(3)"));
check("single complete CSV cell quotes embedded newline", copy(), '"line 1\nline 2"');
reset("name,value\nalpha,\nbeta,2", "csv", "table");
select(text("tbody tr:first-child td:nth-child(2)"), 1, text("tbody tr:nth-child(2) td:nth-child(3)"), 1);
check("empty cells remain in cross-row TSV", copy(), "lpha\t\nbeta\t2");

const legacyCSV = '\uFEFF\r"multi\nline";"some, commas, here"\r1;"first\r\nsecond"\r2;last';
reset(legacyCSV, "csv", "table");
all();
check("CSV detects separators across quoted header breaks and preserves field line endings", copy(), '"multi\nline"\tsome, commas, here\n1\t"first\r\nsecond"\n2\tlast');
reset('"name"\n""\n\nvalue\n', "csv", "table");
check("a quoted empty field is a row, and empty lines are skipped", content.querySelectorAll("tbody tr").length, 2);
reset("id\n9007199254740993\n9007199254740992\n1e1000\n2e999\n-2\n-4", "csv", "table");
const header = content.querySelector("th[data-column]");
header.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
check("Enter sorts decimals, exact integers and exponents in ascending order", content.querySelector("tbody").textContent, "-4-2900719925474099290071992547409932e9991e1000");
header.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
check("Space reverses the sort", header.getAttribute("aria-sort"), "descending");
header.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
check("the third activation returns to file order", content.querySelector("tbody tr:first-child td:nth-child(2)").textContent, "9007199254740993");

const csv = "n,v\n" + Array.from({length: 1505}, (_, i) => `${i},value-${i}`).join("\n");
reset(csv, "csv", "table");
check("large table remains paged before copy", paged.to, 1000);
all();
const wholeCSV = copy();
check("paged table full copy includes all rows", wholeCSV.split("\n").length, 1506);
check("paged table full copy reaches final row", wholeCSV.endsWith("1504\tvalue-1504"), true);
check("copy does not force all rows into DOM", paged.to, 1000);
const mounted = dataTextNodes(content.querySelector(".sheet"));
select(mounted[0], 0, mounted.at(-1), mounted.at(-1).length);
check("manual visible-page selection copies only mounted rows", copy().split("\n").length, 1001);
check("manual visible-page selection stops at last mounted row", copy().endsWith("999\tvalue-999"), true);
sorting = [0, -1]; sortRows();
all();
check("full copy respects sorted model order", copy().split("\n")[1], "1504\tvalue-1504");

const json = '{\n  "first": "alpha",\n  "second": {"nested": "beta"},\n  "last": 9007199254740993\n}\n';
reset(json, "json", "tree");
all();
check("JSON tree container select all keeps source", copy(), json);
const nodes = dataTextNodes(content.querySelector(".tree"));
select(nodes[0], 0, nodes.at(-1), nodes.at(-1).length);
check("JSON tree text endpoints select all keeps outer braces", copy(), json);
getSelection().collapse(content, 0);
check("collapsed JSON container does not copy whole file", copy(), null);
select(text(".tree .row .string"), 1, text(".tree .row .string"), 4);
check("JSON partial single row uses native copy", copy(), null);
const outside = document.createElement("div"); outside.textContent = "outside"; document.body.append(outside);
select(outside.firstChild, 0, outside.firstChild, 7);
check("selection outside JSON does not copy file", copy(), null);
outside.remove();

reset('{"a":1,"b":2,"c":3}', "json", "tree");
const firstRow = content.querySelector(".row"), secondRow = content.querySelectorAll(".row")[1];
select(firstRow.querySelector(".number").firstChild, 0, secondRow.querySelector(".key").firstChild, 0);
check("JSON range ends before next row uses native one-row copy", copy(), null);
select(firstRow.querySelector(".key").firstChild, 0, content.querySelectorAll(".row")[2].querySelector(".key").firstChild, 0);
check("JSON row boundary avoids copying untouched third row", copy(), '"a":1,"b":2');

const largeJSON = JSON.stringify(Array.from({length: 1505}, (_, i) => i));
reset(largeJSON, "json", "tree");
all();
check("paged JSON tree select all includes complete source", copy(), largeJSON);
const mountedJSON = dataTextNodes(content.querySelector(".tree"));
select(mountedJSON[0], 0, mountedJSON.at(-1), mountedJSON.at(-1).length);
check("manual paged JSON selection does not include unmounted values", copy(), Array.from({length: 1000}, (_, i) => i).join(","));
const jsonl = '{"a":1}\nnot-json\n{"a":2}\n';
reset(jsonl, "jsonl", "tree");
all();
check("JSONL select all preserves malformed lines and newlines", copy(), jsonl);

reset("{invalid JSON", "json", "source");
all();
check("source select all excludes invalid-JSON diagnostic", copy(), "{invalid JSON");
reset('{"bad":"abc\\x"}', "json", "tree");
check("an invalid string escape shows the source diagnostic", content.querySelector("p.problem").textContent.includes("Invalid escape"), true);
check("the source highlights the invalid escape", content.querySelector("mark.problem").textContent, "\\");
reset('{"bad":"abc\t"}', "json", "tree");
check("unescaped control characters are invalid", content.querySelector("p.problem").textContent.includes("Unescaped control character"), true);
reset('{"legal": "quote\\\" and newline\\n", // comment\r\n}', "json", "tree");
check("JSONC comments and trailing commas continue to work", content.querySelector(".tree .string").textContent, '"quote\\" and newline\\n"');
reset('\uFEFF{"key":1}', "json", "tree");
check("JSON accepts a BOM at the start of a file", content.querySelector(".tree .number").textContent, "1");
reset('{"key":\uFEFF1}', "json", "tree");
check("JSON rejects a BOM inside the document", content.querySelector("mark.problem").textContent, "\uFEFF");
reset('{"key":\u00A01}', "json", "tree");
check("JSON rejects non-JSON whitespace outside strings", content.querySelector("mark.problem").textContent, "\u00A0");
reset('  {}  \r\n\rnot-json\r{} // comment\r', "jsonl", "table");
check("JSON Lines handles spaced values and mixed line endings", content.querySelectorAll("tbody tr").length, 3);
check("JSON Lines keeps invalid rows visible beside empty objects", content.querySelector(".sheet .problem").textContent, "not-json");
check("JSON Lines uses physical line numbers", content.querySelector("tbody tr:nth-child(2) .row-number").dataset.n, "3");
reset('\uFEFF{}\r\n \t\n\uFEFF{}\r\u00A0', "jsonl", "table");
check("JSON Lines accepts a file BOM and rejects stray BOMs and whitespace", content.querySelectorAll("tbody .problem").length, 2);
check("JSON Lines skips rows with only spaces and tabs", content.querySelectorAll("tbody tr").length, 3);
const nestedLarge = JSON.stringify({ outer: [...Array(1000).fill(0), [...Array(1000).fill(0), "last-nested-value"]] });
reset(nestedLarge, "json", "tree");
check("Find looks through nested lazy JSON lists", find("last-nested-value").join(","), "1,1");
check("Find opens each lazy ancestor of a match", content.querySelectorAll("details[open]").length, 2);

reset('[{"name":"alpha","data":{"x":1,"y":[2,3]},"large":9007199254740993}]', "json", "table");
all();
check("folded JSON cells copy source with exact large integers", copy(), 'name\tdata\tlarge\nalpha\t"{""x"":1,""y"":[2,3]}"\t9007199254740993');

all(content.querySelector("tbody td:nth-child(3)"));
check("single whole folded JSON cell copies actual JSON", copy(), '{"x":1,"y":[2,3]}');

reset('{"a":{"hidden":"secret"},"b":2}', "json", "tree");
content.querySelector("details").open = false;
await new Promise((resolve) => requestAnimationFrame(resolve));
check("folded tree descendants are excluded from visible nodes", dataTextNodes(content).some((n) => n.data.includes("secret")), false);
const visibleNodes = dataTextNodes(content);
select(visibleNodes[0], 0, visibleNodes.at(-1), visibleNodes.at(-1).length);
check("visible tree select all includes folded source", copy(), '{"a":{"hidden":"secret"},"b":2}');

if (window.webkit?.messageHandlers.selectionTest) {
  reset(csv, "csv", "table");
  await window.webkit.messageHandlers.selectionTest.postMessage("selectAll:");
  const nativeCSV = await window.webkit.messageHandlers.selectionTest.postMessage("copy:");
  check("native Cmd+A/C copies all paged table rows", nativeCSV.split("\n").length, 1506);
  reset(json, "json", "tree");
  await window.webkit.messageHandlers.selectionTest.postMessage("selectAll:");
  const nativeJSON = await window.webkit.messageHandlers.selectionTest.postMessage("copy:");
  check("native Cmd+A/C keeps exact JSON source", nativeJSON, json);
  const arrays = JSON.stringify([Array.from({length: 1001}, (_, i) => i), Array.from({length: 1001}, (_, i) => i)]);
  reset(arrays, "json", "tree");
  check("generated-only summary fixture has no visible text", dataTextNodes(content).length, 0);
  all(content.querySelector("summary"));
  check("single generated-only folded summary copies its JSON value", copy(), JSON.stringify(Array.from({length: 1001}, (_, i) => i)));
  await window.webkit.messageHandlers.selectionTest.postMessage("selectAll:");
  const nativeArrays = await window.webkit.messageHandlers.selectionTest.postMessage("copy:");
  check("native select all copies generated-only folded arrays", nativeArrays, arrays);
}
return { passed, failures };
