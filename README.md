<img src="Resources/AppIcon.png" width="128" alt="Rear Window app icon">

# Rear Window

<img src="docs/screenshot.png" width="860" alt="Rear Window previewing a Markdown field report with a table, a formula, and highlighted Python code">

## Overview

Rear Window is a read-only macOS viewer for Markdown, CSV, TSV, JSON, JSON Lines, and SVG. It follows the file on disk and keeps your place when the file changes.

- **Markdown** shows tables, task lists, math, and highlighted code in a page inspired by Notion.
- **CSV and TSV** open as sortable tables. **JSON and JSON Lines** can show expandable trees or tables.
- **SVG** fits the whole image in the window, with a checkerboard behind transparent areas.

The name comes from Alfred Hitchcock’s *Rear Window* (1954).

## Quick start

1. Download the macOS ZIP from the [latest release](https://github.com/ginjae/rear-window/releases/latest), unzip it, and move **Rear Window.app** to Applications.
2. Open the app. The release uses an ad-hoc signature. If macOS blocks the first launch, follow [Apple’s instructions](https://support.apple.com/en-us/102445).
3. Open a file from Finder or choose **File → Open**. Press **⌘F** to search or **⌘3** to see the source.

Requires macOS 14 or later on Apple Silicon or Intel. The toolbar uses Liquid Glass on macOS 26 and later.

## How it works

### Markdown

Markdown supports GitHub-style tables and task lists, emphasis next to Korean, Chinese, and Japanese text, and collapsible `<details>` sections. Math renders offline with KaTeX. Use `$...$` or `\(...\)` for inline math and `$$...$$`, `\[...\]`, or a `math` fence for display math.

Copying a selection keeps the original Markdown, including links and math. Rich-text apps receive the formatted selection. Use the **Copy** button on a code block to copy just its code. **⌘A** then **⌘C** copies the complete Markdown file, including its front matter.

### Tables and JSON

CSV and TSV tables keep column names and row numbers in view. Click a column heading to cycle through ascending, descending, and file order. Copy selected cells into Numbers or Excel. Quoted CSV fields can contain separators and line breaks.

JSON preserves key order and number precision. Arrays of objects open as tables, and you can switch to a tree to expand nested values. JSON Lines (`.jsonl` and `.ndjson`) also support both views. An invalid line is marked in place so you can keep reading the others.

### SVG

The preview sizes the window to the SVG within the display’s usable area. Use **⌘0** for actual size, **⌘9** to fit the window again, and **⌘3** for highlighted XML. SVG previews use embedded images, styles, and fonts. **⌘A** then **⌘C** copies the original SVG source from either view.

### Search, zoom, and links

Press **⌘F** to find text and **⌘G** or **⇧⌘G** to move between matches. Use **⌘+**, **⌘−**, and **⌘0** to zoom in, zoom out, or reset. Rear Window remembers the reading position for each view. Each SVG preview has its own zoom, and text views share a saved zoom level.

Links to supported local files open in Rear Window, other local links reveal the file in Finder, and web links open in your browser. Markdown can display local and remote images. Document scripts are blocked.

## Troubleshooting

- **Finder opens files in another app.** Select a file in Finder, choose **Get Info → Open with → Rear Window**, then click **Change All** to set the default for that file type.
- **A preview reports a parse error.** Switch to **View → as Source** to inspect the file as written. Rear Window also reads UTF-16 files with a byte-order mark and some legacy encodings, including CP949.

## Build from source

Requires Swift 6 and the macOS 26 SDK or later, available with Xcode or its Command Line Tools.

```bash
./scripts/bundle.sh                             # → build/Rear Window.app
./scripts/bundle.sh --arch arm64 --arch x86_64    # Apple Silicon and Intel
./scripts/bundle.sh --install                   # also replaces the installed app
./scripts/test-selection.sh
```

The WebKit tests exercise selection, clipboard, and rendering, and write snapshots to `build/selection-tests/`. See the [development notes](docs/development.md) for the rendering architecture and instructions for updating the bundled libraries.

## License

The project is available under the [MIT License](LICENSE). [Marked](Resources/marked.LICENSE), [marked-cjk-friendly](Resources/marked-cjk-friendly.LICENSE), and [KaTeX](Resources/katex/LICENSE) carry their own MIT notices. [highlight.js](Resources/highlight/LICENSE) uses the BSD 3-Clause License.
