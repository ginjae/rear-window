<img src="Resources/AppIcon.png" width="128" alt="Rear Window app icon: a folded page seen through a pane of frosted glass">

# Rear Window

A small, read-only macOS viewer for Markdown, CSV, TSV, JSON, JSON Lines, and SVG. It supports live reload, search, and zoom, with offline math and code highlighting for Markdown.

It's named after Hitchcock's *Rear Window* (1954): a window you look through, not one you work in.

## Install

Rear Window runs on macOS 14 or later. Download the macOS ZIP from the [latest release](https://github.com/ginjae/rear-window/releases/latest), unzip it, and move `Rear Window.app` to Applications. The ZIP supports Apple Silicon and Intel Macs.

The app is ad-hoc signed and has no Apple notarization. If macOS blocks the first launch, see [Apple's guidance on opening apps](https://support.apple.com/en-us/102445).

To make Rear Window the default app for Markdown, select a `.md` file in Finder, choose **Get Info → Open with → Rear Window**, and click **Change All**.

## Features

- Opens `.md`, `.markdown`, `.csv`, `.tsv`, `.json`, `.jsonl`, `.ndjson`, and `.svg` files from Finder, the Dock, or **File → Open**. Recent files, tabs, and window titles come from SwiftUI's `DocumentGroup`.
- Quits automatically when the last document window closes.
- Re-renders as soon as the file changes on disk and keeps your scroll position. This works for editors that overwrite the file and for editors that save a new copy in its place.
- Renders GitHub Flavored Markdown: tables, task lists, strikethrough, and autolinks.
- Closes bold, italics, and strikethrough next to Korean, Chinese, and Japanese text, as in `**'구절'**의` or `**용어(term)**을`, which strict CommonMark leaves unformatted.
- Looks like a Notion page, in light and dark: Notion's colors, fonts, and page width, with its headings, to-do checkboxes, quotes, tables, and code blocks. A leading `# heading` becomes the page title.
- Uses Liquid Glass on macOS 26 and later. The toolbar's zoom buttons and search field are glass, and the page scrolls under the toolbar. On macOS 14 and 15 the toolbar is standard.
- Highlights code in fences that name a language and labels each block with the language, as Notion does. About 35 common languages are bundled. Fences with no language or an unknown one are labeled Plain Text.
- Each code block has a **Copy** button that copies just its code, preserving whitespace. It stays visible when the code scrolls horizontally and briefly shows **Copied** after success.
- Use **View ▸ as Source** (**⌘3**) or the toolbar to inspect the original text, including Markdown. **Copy** in Source copies the entire file text, including its original newlines. Each view remembers its reading position when you switch away.
- Renders math with KaTeX, offline:
  - Inline: `$e^{i\pi} + 1 = 0$` or `\(x^2\)`
  - Display: `$$ … $$` or `\[ … \]` on their own lines, or a ` ```math ` fence
  - `$5 and $10` stays plain text: an opening `$` must touch its content, and a closing `$` can't come right before a digit.
  - Invalid TeX shows in red with the error on hover.
  - A formula selects as a whole and highlights as one box.
- Finds text with the search field in the toolbar:
  - Typing highlights every match, with a count such as "2 of 11" inside the field.
  - **Return** or **⌘G** goes to the next match and **⇧⌘G** to the previous one. **Esc** clears the field.
  - **⌘F** (**Edit ▸ Find**) focuses the current window's search field and selects its existing query for replacement, including after clicking back into the document.
  - A native focus ring outlines the whole search field while it has the cursor in the active window, including when the query is empty.
- Zooms with **⌘+** (or **⌘=**), **⌘−**, and **⌘0**, or the toolbar's zoom out, actual size, and zoom in buttons. Every window shares the zoom level, and it persists between launches.
- Copies the Markdown behind the selection, exactly as the file has it: `**bold**`, links, list markers, `$…$` formulas and all. Formatting the selection only partly covers is copied whole, as is any formula, and any table or code block the selection runs into or out of. Rich-text apps get the formatted text instead. **⌘A** then **⌘C** copies the whole file, including hidden YAML front matter, reference definitions, and the final newline.
- Shows CSV and TSV files as a table, like a Notion database:
  - Quoted fields can hold commas, line breaks, and `""` for a quote, as RFC 4180 has them. A CSV file's delimiter can be a comma, a semicolon, or a tab.
  - The column names and row numbers stay in view as you scroll. Numbers are right-aligned.
  - Clicking a column's name, or focusing it with **Tab** and pressing **Return** or **Space**, cycles through ascending, descending, and file order. Numeric columns sort without rounding large integers.
  - The window's subtitle counts the rows and columns.
  - Copying cells gives their text separated by tabs and line breaks, which pastes into Numbers or Excel as cells. Embedded tabs and line breaks are quoted, and row numbers are omitted. **⌘A** includes every row in the current sort order, even rows not drawn yet; dragging copies only the selected range.
  - A big file draws a thousand rows at a time around where you are, more as you scroll or find text elsewhere, so even 100,000 rows open in a moment.
  - **View ▸ as Source** (**⌘3**) or the toolbar's view buttons show the file as written; **as Table** (**⌘1**) goes back.
- Shows JSON as a tree that folds:
  - Keys keep their order and numbers keep their digits, even integers too big for JavaScript and keys like `"2"`, which `JSON.parse` would move to the front.
  - Comments and trailing commas are fine, as in `tsconfig.json` and VS Code's settings.
  - A folded object or array shows how many keys or items it holds. A small file opens fully; a big one opens its top level.
  - A list of objects also shows as a table, with a column for each key and nested values folded in their cells. It opens as a table.
  - Copying from the tree gives the JSON behind the selected rows, exactly as the file has it. **⌘A** then **⌘C** copies the whole file.
  - Text that isn't valid JSON shows as written, with the line, column, and problem, and the spot marked.
- Shows JSON Lines (`.jsonl`, `.ndjson`) as a table of its objects, one row per line, or as a tree. A line that isn't JSON shows as written in red, and the rest still show.
- Shows SVG at its original size with a transparency checkerboard. Smaller windows scroll horizontally and vertically instead of shrinking the image; the zoom controls change its scale for inspecting details. **View ▸ as Preview** (**⌘4**) and **as Source** (**⌘3**), or the toolbar buttons, switch between the image and highlighted XML. Source supports text selection and Find; **⌘A** then **⌘C** in either view copies the SVG source. Invalid SVG shows its source with an error message. SVG uses the browser's isolated image mode: scripts and external resources do not run or load; embed any required images, styles, or fonts in the SVG itself.
- Reads files that aren't UTF-8: UTF-16 with a byte order mark, or the encoding Windows used for your language before UTF-8, which Excel still saves CSV in, such as CP949 for Korean.
- Follows the system light or dark appearance.
- Highlights selected text without filling the empty space between paragraphs or across the page. Formulas highlight as a single fitted box, and inactive windows use a subdued selection color.
- Loads relative image paths and hides YAML front matter.
- Gives every heading an anchor, so `[목차](#목차)` links work.
- Shows `<details>` as a collapsible toggle, with Markdown inside it rendered too. Find opens one to show a match.
- Opens web links in your browser and links to other files it can show in Rear Window. Other local files are revealed in Finder, never launched.
- Doesn't run scripts from a document, and a document can't navigate the window away. A Content Security Policy blocks inline handlers such as `onerror`.

## Build

Building needs the macOS 26 SDK or later, available with Xcode 26 or later or its Command Line Tools.

```bash
./scripts/bundle.sh            # builds build/Rear Window.app
./scripts/bundle.sh --install  # also replaces the installed app
./scripts/bundle.sh --arch arm64 --arch x86_64  # builds a universal app
```

Run the selection and clipboard regression checks with `./scripts/test-selection.sh`. They use a native WebKit window, exercise mouse drags and the Select All/Copy responder actions, and restore the clipboard after checking it. Pixel checks verify that selected text is painted while page margins and code padding stay clear. Visual snapshots for light/dark appearance, narrow windows, and zoom are written to `build/selection-tests/`.

## Bundled library licenses

- [marked](Resources/marked.LICENSE) and [marked-cjk-friendly](Resources/marked-cjk-friendly.LICENSE) use the MIT License.
- [KaTeX](Resources/katex/LICENSE) uses the MIT License.
- [highlight.js](Resources/highlight/LICENSE) uses the BSD 3-Clause License.

## How it works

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

To update the libraries:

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
