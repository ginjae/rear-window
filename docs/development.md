# Rear Window development

## Architecture

| File | Role |
| --- | --- |
| `Sources/RearWindow/RearWindow.swift` | App and menus, the window and find bar, and `Viewer`, which loads, watches, and searches a file |
| `Sources/RearWindow/FindInput.swift` | Native toolbar text field that receives focus on every Find request and keeps the text caret stable while match counts update |
| `Sources/RearWindow/SelectionWebView.swift` | Routes Select All through the page and provides native clipboard writes for code block Copy buttons |
| `Resources/index.html` | The page every window loads once |
| `Resources/render.js` | `render()`, which hands the file to its format's script and view, and `find()` |
| `Resources/selection.js` | Paints the native selection as text highlights and fitted formula boxes, with a native fallback for older WebKit |
| `Resources/code-copy.js` | Adds code block Copy controls and success/error feedback without including UI in selections or clipboard HTML |
| `Resources/markdown.js` | Markdown: marked with math and code highlighting, and copying as Markdown |
| `Resources/table.js` | CSV and TSV: parsing, and the sortable table JSON uses too |
| `Resources/json.js` | JSON and JSON Lines: a parser that keeps every value's place, the tree, and copying as JSON |
| `Resources/svg.js` | SVG: isolated image preview, dimensions, source fallback, and copying the original XML |
| `Resources/style.css` | The Notion-style page and code colors, edited like any web page |
| `Resources/marked.js` | marked 18.1.3 (UMD build) |
| `Resources/marked-cjk-friendly.js` | [marked-cjk-friendly](https://github.com/tats-u/markdown-cjk-friendly) 0.1.3, its closing `export` turned into a global for a classic `<script>` |
| `Resources/katex/` | KaTeX 0.19.1: script, stylesheet, and its fonts in WOFF2 only |
| `Resources/highlight/` | highlight.js 11.12.0 (common languages) |
| `Resources/AppIcon.png` | The app icon: a 1024 px tile on Apple's icon grid, cut from `AppIcon-source.png`. `bundle.sh` turns it into `AppIcon.icns` and leaves both PNGs out of the app |
| `Info.plist` | Registers Rear Window as a viewer for Markdown, CSV, TSV, JSON, JSON Lines, and SVG files, and declares the JSON Lines types macOS may not know |

Each window's web view loads `index.html` from the app bundle once. `Viewer` reads the file and passes its text to `render()` with `callAsyncJavaScript`, so nothing needs escaping, and it calls `render()` again when the file changes. Re-rendering replaces only the page's content, so the scroll position survives. `render()` points the page's `<base>` at the file, so relative links and images resolve beside it. On macOS 26 and later the web view extends under the toolbar, and `obscuredContentInsets` tells it how much the toolbar covers, so the page starts below the toolbar and scrolls beneath it. The web view can read any local file, so documents can show images from anywhere on disk.

`Viewer` watches the file and its parent directory with `DispatchSource`. After a burst of changes, it waits 100 ms for the editor to finish writing, then re-opens the path. The directory watcher catches atomic saves and files that reappear after a removal.

render.js picks the script for the file's format, which offers one or more views and a summary for the window's subtitle. The toolbar shows a view picker when there's more than one.

markdown.js tokenizes math before marked parses Markdown, so `_`, `*`, and `\` inside a formula stay as written. It renders the page in one piece, so HTML that spans blocks, like `<details>` around Markdown, nests as written, with a comment before each block marking where the block sits in the source. Those become each top-level element's range, and the blocks' raw text adds up to the file exactly. Partial copying builds a map from parsed tokens to visible characters and original source spans, retaining entities, escapes, formatting delimiters, and formulas without confusing link targets or HTML attributes with visible text. The map is cached for subsequent copies. Identical file reloads retain the existing DOM and selection.

A table's rows and a tree's top level are put in the page a thousand at a time, made only as they're drawn: laying out 100,000 rows takes WebKit seconds. Scrolling near either end draws more. Find counts matches in the rows not drawn from their text, which each format makes to match what its rows show, and going to one draws a fresh page around it. json.js's parser records where every value starts and ends, so tree rows can be copied as the file has them. A list of more than a thousand items starts folded and is made when it opens or find looks in it.

Find walks the page's text nodes, skipping the hidden MathML copy KaTeX keeps of each formula, and doesn't let a match run from one table cell or row into the next. It marks matches with the CSS Custom Highlight API, which never changes the page's DOM.

style.css takes its light values from Notion's own CSS, as used in its HTML export and reproduced by [react-notion-x](https://github.com/NotionX/react-notion-x). Its dark values follow Notion's current dark theme (`#191919`). Code colors use Prism's default light theme, the closest match found for Notion's light code blocks, and Prism's Tomorrow Night in dark mode.

## Updating the bundled libraries

```bash
curl -fL -o Resources/marked.js https://cdn.jsdelivr.net/npm/marked@<version>/lib/marked.umd.js
curl -fL https://cdn.jsdelivr.net/npm/marked-cjk-friendly@<version>/dist/index.js \
  | sed 's/^export { markedCjkFriendly as default };$/globalThis.markedCjkFriendly = markedCjkFriendly;/' \
  > Resources/marked-cjk-friendly.js   # then restore the two-line header comment

K=https://cdn.jsdelivr.net/npm/katex@<version>/dist
curl -fL -o Resources/katex/katex.min.js $K/katex.min.js
curl -fL -o Resources/katex/katex.min.css $K/katex.min.css
for f in Resources/katex/fonts/*.woff2; do curl -fL -o "$f" "$K/fonts/$(basename "$f")"; done

H=https://cdn.jsdelivr.net/npm/@highlightjs/cdn-assets@<version>
curl -fL -o Resources/highlight/highlight.min.js $H/highlight.min.js
```

If a KaTeX release adds or renames fonts, download the new ones too.
