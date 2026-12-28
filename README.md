# Sill on Gecko

A customizable desktop browser for Windows, built on Gecko, the engine behind Firefox. It has the look and tools of [Sill](https://github.com/ModGod123/Browser), which is built on Chromium. This version exists because Google refuses sign-ins from the framework the Chromium version uses.

Sill is not made or endorsed by Mozilla.

## Download

Get the newest build from [Releases](https://github.com/ModGod123/Sill-Firefox-/releases):

- `Sill-Gecko-Setup-….exe` installs it for your Windows account. It sits beside the Chromium version and shares nothing with it.
- `Sill-Gecko-Portable-….zip` needs no installation. Unzip it and open `Sill.exe`; its data stays in the `Data` folder next to it.

The builds aren't code-signed, so Windows shows "Windows protected your PC". Choose **More info**, then **Run anyway**.

## What Sill adds

- Seven themes, an editor for every color and measurement, background pictures, and import and export. Theme files work in both versions of Sill.
- Workspaces that each keep their own tabs, on the ledge at the bottom. Switch with Ctrl+Alt+1 to 9, or Ctrl+Alt+Up and Down. Drag a tab onto one to move it.
- A sidebar (Ctrl+B) with bookmarks, history, downloads, notes and any websites you add.
- Toolbar buttons for bookmarks, tracker protection, reader view and split screen, and one compact menu.
- One settings page for the browser and its look. Settings, Advanced opens everything else the engine offers.
- Tabs on top or at the side, a movable sidebar, and custom CSS for the interface. Ctrl+Alt+Shift+C turns the CSS off if it goes wrong.
- Its own new tab page, without ads or sponsored stories.

The engine brings split view, tab groups, add-ons from addons.mozilla.org, reader view, tracking protection, private windows, downloads, passwords, sync, translation and picture-in-picture.

## Updates

Sill does not update itself. Security fixes arrive when a new build is made and installed. To make one:

1. Put the newest release number from <https://www.mozilla.org/firefox/releases/> in `ENGINE_VERSION`, and raise `VERSION`.
2. Run **Actions > Windows build > Run workflow**. It builds, tests and publishes.

Firefox releases about once a month, with fixes in between. `build.py` stops with a message if a new version moves something it changes.

## How it works

`build.py` takes an official Firefox build, checked against Mozilla's checksum and signature. It replaces the name, logos and artwork, turns off Mozilla's updater and reporting, and adds the files in `sill/`. The engine's compiled code isn't changed, apart from the name and icon on its `.exe` files. `launcher/` is the small `Sill.exe` that starts the engine as Sill.

| Path | What's there |
| --- | --- |
| `sill/window.mjs`, `sill.css` | Ledge, workspaces, panels, look |
| `sill/Sill.sys.mjs`, `theme.sys.mjs` | Saved data and themes |
| `sill/settings.*`, `newtab.*`, `library.*` | Settings, new tab, bookmarks, history and downloads pages |
| `icons/` | Icons drawn over the engine's own, from [Lucide](https://lucide.dev) (ISC license) |
| `sill/prefs.js` | Changed defaults |
| `scripts/windows.ps1`, `installer/` | Windows build |
| `tests/test_sill.py` | End-to-end checks: `python tests/test_sill.py out/Sill/engine` |

## License

[MPL 2.0](LICENSE). The engine is Mozilla's, also under MPL 2.0; its source is at <https://github.com/mozilla-firefox/firefox>. The interface font is Hanken Grotesk, under the SIL Open Font License.
