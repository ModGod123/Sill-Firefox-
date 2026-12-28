# Progress

Working means it was run and checked, on Windows by the build workflow unless noted.

## Working
Installer, upgrade in place, uninstaller, portable copy, own profile folder, links from other apps, taskbar identity, themes and theme editor, workspaces and restoring them after a restart, toolbar buttons, main menu, sidebar, bookmarks, history and downloads pages, every settings section, notes, custom CSS, side tabs, split view, tab groups, extensions (a test add-on), downloads, private windows, new tab page, readable text on every built-in page in light and dark themes. Mozilla's updater, crash reporter, studies and telemetry are off.

## Not tested
- Signing in to Google. It needs a real account.
- Installing an add-on from addons.mozilla.org, and sync.
- Choosing Sill as the default browser in Windows Settings.
- Dragging a tab onto a workspace with a real mouse.

## Known limits
- No automatic updates. See README.
- Not code-signed.
- Protected video (Netflix and similar) may refuse to play or play in lower quality, because changing the name and icon of the engine's programs removes Mozilla's signature.
- Pinning the portable copy to the taskbar pins the engine instead of Sill. Pin `Sill.exe` itself.
- Interface text is English only.
- Differences from the Chromium version: no built-in assistant with your own key, no reading list, tabs and bars can't move to the bottom, and Chrome extensions need their Firefox edition.

## Before sharing it widely
The engine is Mozilla's official build, which contains service keys issued to Firefox (for example for Safe Browsing). Personal use is one thing. Ask Mozilla, or compile the engine with your own keys, before distributing Sill to the public.
