# Rear Window

A tiny, read-only Markdown viewer for macOS: about 100 lines of Swift, a stylesheet, and the [marked](https://github.com/markedjs/marked) parser. The built app is about 200 KB.

It's named after Hitchcock's *Rear Window* (1954): a window you look through, not one you work in.

## Features

- Opens `.md` and `.markdown` files from Finder, the Dock, or **File → Open**. Recent files, tabs, and window titles come from SwiftUI's `DocumentGroup`.
- Renders GitHub Flavored Markdown: tables, task lists, strikethrough, and autolinks.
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
| `Resources/style.css` | Page styles, edited like any web page |
| `Resources/marked.js` | marked 18.1.3 (UMD build), injected as a user script |
| `Info.plist` | Registers Rear Window as a viewer for `net.daringfireball.markdown` |

The view JSON-encodes the Markdown into a small HTML page, writes it to a temp file, and loads it with `loadFileURL` so the page can read local images. `<base href>` points at the Markdown file, so relative paths resolve beside it.

To update marked:

```bash
curl -fL -o Resources/marked.js https://cdn.jsdelivr.net/npm/marked@<version>/lib/marked.umd.js
```
