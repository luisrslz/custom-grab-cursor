<img src="icon.svg" width="72" alt="">

# Custom Grab Cursor

[![Firefox Add-ons](https://img.shields.io/amo/v/custom-grab-cursor)](https://addons.mozilla.org/firefox/addon/custom-grab-cursor/)
[![Issues](https://img.shields.io/github/issues/luisrslz/custom-grab-cursor)](https://github.com/luisrslz/custom-grab-cursor/issues)
[![License](https://img.shields.io/github/license/luisrslz/custom-grab-cursor)](LICENSE)

Firefox extension that replaces the grab and grabbing cursors on every website.

![The popup with a test area, four hands and a size slider](store/screenshot-1.png)

- Comes with its own hand in four colors.
- Import your own as SVG, PNG, WebP, GIF or CUR, and share it as a file.
- Set the size from 50% to 300%. It stays sharp at any display scaling.
- Optionally covers draggable things without a grab cursor, like the pieces on lichess.
- Hide the cursors you don't use from the popup.
- Ignore a site with one click in the popup. Subdomains are included.

No data collection, no network requests. It needs access to all websites to see which cursor a page sets.

## Install

Get it from [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/custom-grab-cursor/). Updates install automatically.

## Your own cursor

Click **+** in the popup, then choose an image for the open and the closed hand. Click on each hand to set the point that clicks.

![The editor with an open and a closed hand](store/screenshot-2.png)

## Limits

- Firefox shows the normal cursor near the window edge if yours is larger than 32px.
- Dragging files or links uses the system cursor.
- Extensions can't run on `about:` pages or addons.mozilla.org.

## Build it yourself

There is no build step. To run your local copy, open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on** and select `manifest.json`. Firefox removes it again on restart.

This packs the files into `custom-grab-cursor.zip`:

```powershell
.\build.ps1
```

| File | Purpose |
|---|---|
| `content.js` | Swaps the cursor of the hovered element |
| `background.js` | Tells content scripts the address and zoom of their tab |
| `cursors.js` | Built-in hands, shared helpers, creates the cursor image |
| `popup.*` | Toolbar popup |
| `options.*` | Editor, import, export and ignored sites |

## License

[MIT](LICENSE)
