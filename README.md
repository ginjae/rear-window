# Rear Window

A tiny, read-only Markdown viewer for macOS: about 100 lines of Swift, a small render script, and two bundled libraries, [marked](https://github.com/markedjs/marked) for Markdown and [KaTeX](https://katex.org) for math. The built app is about 800 KB, most of it KaTeX.

It's named after Hitchcock's *Rear Window* (1954): a window you look through, not one you work in.

## Features

- Opens `.md` and `.markdown` files from Finder, the Dock, or **File → Open**. Recent files, tabs, and window titles come from SwiftUI's `DocumentGroup`.
- Renders GitHub Flavored Markdown: tables, task lists, strikethrough, and autolinks.
- Renders math with KaTeX, offline:
  - Inline: `$e^{i\pi} + 1 = 0$` or `\(x^2\)`
  - Display: `$$ … $$` or `\[ … \]` on their own lines, or a ` ```math ` fence
  - `$5 and $10` stays plain text: an opening `$` must touch its content, and a closing `$` can't come right before a digit.
  - Invalid TeX shows in red with the error on hover.
- Follows the system light or dark appearance.
- Loads relative image paths and hides YAML front matter.
- Gives every heading an anchor, so `[목차](#목차)` links work.
- Opens web links in your browser and links to other `.md` files in Rear Window. Other local files are revealed in Finder, never launched.
- Doesn't run scripts from a document. A Content Security Policy blocks inline handlers such as `onerror`.

## Build

Requires macOS 14 or later and Xcode or the Command Line Tools.

```bash
./scripts/bundle.sh            # builds build/Rear Window.app
./scripts/bundle.sh --install  # also copies it to /Applications
```

To make Rear Window the default app for Markdown, select a `.md` file in Finder, choose **Get Info → Open with → Rear Window**, and click **Change All**.

## How it works

| File | Role |
| --- | --- |
| `Sources/RearWindow/RearWindow.swift` | App, read-only `FileDocument`, `WKWebView` wrapper, and link handling |
| `Resources/render.js` | Math syntax for marked, heading anchors, and the `render()` the page calls |
| `Resources/style.css` | Page styles, edited like any web page |
| `Resources/marked.js` | marked 18.1.3 (UMD build) |
| `Resources/katex/` | KaTeX 0.19.1: script, stylesheet, and its fonts in WOFF2 only |
| `Info.plist` | Registers Rear Window as a viewer for `net.daringfireball.markdown` |

The view builds a small HTML page that loads the bundled scripts and stylesheets by absolute `file://` URL and passes the Markdown, JSON-encoded, to `render()`. It writes the page to a temp file and loads it with `loadFileURL`, so the page can read local images. `<base href>` points at the Markdown file, so relative paths resolve beside it.

render.js tokenizes math before marked parses Markdown, so `_`, `*`, and `\` inside a formula stay as written.

To update the libraries:

```bash
curl -fL -o Resources/marked.js https://cdn.jsdelivr.net/npm/marked@<version>/lib/marked.umd.js

K=https://cdn.jsdelivr.net/npm/katex@<version>/dist
curl -fL -o Resources/katex/katex.min.js $K/katex.min.js
curl -fL -o Resources/katex/katex.min.css $K/katex.min.css
for f in Resources/katex/fonts/*.woff2; do curl -fL -o "$f" "$K/fonts/$(basename "$f")"; done
```

If a KaTeX release adds or renames fonts, download the new ones too.
