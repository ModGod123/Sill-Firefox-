#!/usr/bin/env python3
"""Turn an official Firefox into Sill: remove Mozilla's branding, add Sill's interface.

  python build.py ENGINE_DIR OUT_DIR      ENGINE_DIR holds firefox(.exe), omni.ja and browser/omni.ja

Nothing is compiled. The engine binaries are Mozilla's; only the interface layer (omni.ja) changes.
"""
import io, re, shutil, struct, subprocess, sys, zipfile, zlib
from datetime import datetime, timezone
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).parent
SILL_VERSION = (ROOT / "VERSION").read_text().strip()


def read_omni(path):
    """Mozilla puts the zip directory at the front of the file, which Python's zipfile can't read."""
    data = path.read_bytes()
    end = data.rfind(b"PK\5\6")
    count, _size, at = struct.unpack("<HLL", data[end + 10:end + 20])
    files = {}
    for _ in range(count):
        sig, method, csize, nlen, xlen, clen, local = struct.unpack("<L6xH8xL4xHHH8xL", data[at:at + 46])
        assert sig == 0x02014B50, f"{path}: unexpected zip layout"
        name = data[at + 46:at + 46 + nlen].decode()
        lname, lextra = struct.unpack("<HH", data[local + 26:local + 30])
        start = local + 30 + lname + lextra
        raw = data[start:start + csize]
        files[name] = zlib.decompress(raw, -15) if method == 8 else raw
        at += 46 + nlen + xlen + clen
    return files


def write_omni(path, files):
    with zipfile.ZipFile(path, "w", zipfile.ZIP_STORED) as z:
        for name in files:
            z.writestr(zipfile.ZipInfo(name, (2010, 1, 1, 0, 0, 0)), files[name])


def swap(files, name, old, new, count=1):
    """Edit one file, and fail loudly if a new Firefox version no longer matches."""
    text = files[name].decode()
    assert text.count(old) >= 1, f"{name}: can't find {old[:60]!r}. Firefox changed; update build.py."
    files[name] = text.replace(old, new, count).encode()


def icon(size):
    out = io.BytesIO()
    Image.open(ROOT / "branding/icon.png").convert("RGBA").resize((size, size), Image.LANCZOS).save(out, "PNG")
    return out.getvalue()


def brand(files):
    base = "chrome/browser/content/branding/"
    sizes = {"about-logo.png": 192, "about-logo@2x.png": 384, "about-logo-private.png": 192, "about-logo-private@2x.png": 384, "about.png": 210}
    for name in [n for n in files if n.startswith(base)]:
        leaf = name[len(base):]
        if leaf.endswith(".png"):
            m = re.match(r"icon(\d+)\.png", leaf)
            files[name] = icon(int(m[1]) if m else sizes.get(leaf, 192))
        elif leaf == "about-logo.svg":
            import base64
            files[name] = b'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="192" height="192" viewBox="0 0 192 192"><image width="192" height="192" xlink:href="data:image/png;base64,' + base64.b64encode(icon(384)) + b'"/></svg>'
        elif leaf.endswith("wordmark.svg"):
            files[name] = b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 48" fill="context-fill"><text x="0" y="37" font-family="Hanken Grotesk,Segoe UI,sans-serif" font-weight="650" font-size="42">Sill</text></svg>'
        elif leaf.endswith(".ico"):
            files[name] = (ROOT / "branding/icon.ico").read_bytes()
    for name in [n for n in files if n.endswith("branding/brand.ftl")]:
        text = files[name].decode()
        text = re.sub(r"(-brand-(?:shorter|short|shortcut|full|product)-name = ).*", r"\1Sill", text)
        # -vendor-short-name stays Mozilla: those sentences say who receives data or vets add-ons, and that's true.
        files[name] = re.sub(r"trademarkInfo = .*", "trademarkInfo = Sill is built on Mozilla’s open-source Gecko engine. It is not made or endorsed by Mozilla.", text).encode()
    for name in [n for n in files if n.endswith("branding/brand.properties")]:
        files[name] = re.sub(r"(brand\w*Name=).*", r"\1Sill", files[name].decode()).encode()


# Mozilla's drawings and logos. Its other services (VPN, Relay, Monitor) keep their own marks where they're named.
ART = re.compile(r"(^|[-_])(kit|fox|foxy|firefox|mozilla)([-_.@]|$)|^(splash-logo|pbm-logo|focus-logo|history-empty|foxy)\."
    # Found by looking: these show the fox or the Firefox logo without saying so in their names.
    r"|^(line|no-connection|security-error|download-qr-code.*|widget-non-worldcup|widgets-cta|person-typing|agent-watch-empty|set-default-onboarding|smart-window-promo-default|synced-tabs-empty|vpn-settings-get-started|extensions-panel-empty.*|trustpanel-graphic-.*)\."
    r"|^tab-groups\.svg$", re.I)
WINDOW = b'<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d" viewBox="0 0 16 16" fill="none" stroke="context-fill" stroke-opacity="context-fill-opacity" stroke-width="1.25"><path d="M2.6 2.6h10.8v9H2.600zM8 2.600v9M2.600 7h10.800M1.500 13.500h13"/></svg>'


def remove_art(files):
    for name in files:
        leaf = name.rsplit("/", 1)[-1]
        if not ART.search(leaf) or any(x in name for x in ("/webcompat/", "/branding/", "/devtools/", "/dirListing/", "/tabbrowser/")):
            continue
        kind = leaf.rsplit(".", 1)[-1].lower()
        if kind == "svg":
            head = files[name][:3000].decode("utf8", "ignore")
            tag = re.search(r"<svg[^>]*>", head)
            size = [re.search(rf'\s{a}="([\d.]+)', tag[0]) if tag else None for a in ("width", "height")]
            w, h = (int(float(m[1])) if m else 0 for m in size)
            box = re.search(r'viewBox="[\d.-]+ [\d.-]+ ([\d.]+) ([\d.]+)', head)
            if not (w and h):
                w, h = (int(float(box[1])), int(float(box[2]))) if box else (16, 16)
            # Small ones are icons that need to show something; large ones are illustrations.
            files[name] = WINDOW % (w, h) if w <= 32 else b'<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d"/>' % (w, h)
        elif kind in ("png", "webp", "gif"):
            old = Image.open(io.BytesIO(files[name]))
            out = io.BytesIO()
            Image.new("RGBA" if kind != "gif" else "P", old.size, 0).save(out, kind.upper(), **({"transparency": 0} if kind == "gif" else {}))
            files[name] = out.getvalue()
        elif kind == "ico":
            files[name] = (ROOT / "branding/icon.ico").read_bytes()


def rename(files):
    """Text that spells the product name out instead of using the brand variable."""
    for name in [n for n in files if n.endswith("browser/appstrings.properties")]:
        files[name] = re.sub(r"(?<!\.)\bFirefox\b", "Sill", files[name].decode()).encode()
    for name in [n for n in files if n.endswith(("toolkit/branding/brandings.ftl", "browser/appExtensionFields.ftl", "toolkit/about/aboutAddons.ftl"))]:
        text = files[name].decode()
        for old, new in {"Firefox View": "Tab overview", "Firefox Labs": "Labs", "Firefox Home": "Sill Home", "Firefox Suggest": "From Sill", "Firefox Screenshots": "Screenshots", "Firefox Translations": "Translations", "Firefox Alpenglow": "Alpenglow", "a selection Firefox <a": "a selection Mozilla <a", ".title = Firefox only": ".title = Mozilla only"}.items():
            text = text.replace(old, new)
        files[name] = text.encode()
    about = next((n for n in files if n.endswith("browser/aboutDialog.ftl")), None)
    if about:
        text = files[about].decode()
        text = re.sub(r"community-2 = .*", '{x} is made by MJA GRAPHICS on the Gecko engine from <label data-l10n-name="community-mozillaLink">Mozilla</label> and its <label data-l10n-name="community-creditsLink">global community</label>. Mozilla doesn’t make or endorse it.'.replace("{x}", "community-2 = { -brand-short-name }"), text)
        text = re.sub(r"(aboutDialog-version|aboutdialog-version-arch) = (?=\{ \$version \} \(\{ \$(?:bits|arch))", rf"\1 = {SILL_VERSION}, engine ", text)
        files[about] = text.encode()
        page = "chrome/browser/content/browser/aboutDialog.xhtml"
        # These are Firefox's update check, terms, donation and feedback pages.
        for id_ in ("contributeDesc", "currentChannelText", "submit-feedback", "updateDeck", "releasenotes"):
            swap(files, page, f'id="{id_}"', f'id="{id_}" style="display:none"')
        for l10n in ("bottom-links-terms", "bottom-links-privacy"):
            swap(files, page, f'data-l10n-id="{l10n}"', f'data-l10n-id="{l10n}" style="display:none"')


def replace_icons(files):
    """Draw the engine's icons in Sill's style. icons/ holds only the shapes; size comes from the original."""
    for f in (ROOT / "icons").rglob("*.svg"):
        leaf = f.relative_to(ROOT / "icons").as_posix()
        for name in [n for n in files if n.endswith("skin/classic/" + leaf)]:
            old = files[name].decode()
            size = [(re.search(rf'<svg[^>]*?\s{a}="([\d.]+)', old, re.S) or [0, "16"])[1] for a in ("width", "height")]
            files[name] = f"""<svg xmlns="http://www.w3.org/2000/svg" width="{size[0]}" height="{size[1]}" viewBox="0 0 24 24" fill="none" stroke="context-fill" stroke-opacity="context-fill-opacity" stroke-width="{2.4 if float(size[0]) <= 12 else 1.9}" stroke-linecap="round" stroke-linejoin="round">{f.read_text().strip()}</svg>""".encode()


def add_sill(files):
    for f in sorted((ROOT / "sill").rglob("*")):
        if f.is_file() and f.name != "prefs.js":
            files["chrome/sill/" + f.relative_to(ROOT / "sill").as_posix()] = f.read_bytes()
    swap(files, "chrome/sill/Sill.sys.mjs", "@SILL_VERSION@", SILL_VERSION)
    files["chrome/sill/icon.png"] = icon(256)
    files["chrome/chrome.manifest"] += b"\ncontent sill sill/ contentaccessible=no\n"
    # Added to the end of the engine's own file: the order separate files load in isn't alphabetical.
    files["defaults/preferences/firefox.js"] += b"\n" + (ROOT / "sill/prefs.js").read_bytes()
    # New profiles start without Mozilla's own bookmarks.
    files["chrome/browser/content/browser/default-bookmarks.html"] = b"<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<title>Bookmarks</title><h1>Bookmarks</h1><dl><p></dl>\n"
    page = "chrome/browser/content/browser/browser.xhtml"
    swap(files, page, "</head>", '<link rel="stylesheet" href="chrome://sill/content/sill.css" />\n<script src="chrome://sill/content/window.mjs" type="module"></script>\n</head>')


def default_browser(core):
    """Windows only knows Sill by the name the installer registers, not by the one compiled into the engine."""
    shell = "moz-src/browser/components/shell/ShellService.sys.mjs"
    for method in ("isDefaultBrowser(startupCheck, forAllTypes) {", "isDefaultBrowserAsync(startupCheck, forAllTypes) {"):
        swap(core, shell, method, method + """
    if (AppConstants.platform == "win") {
      this._checkedThisSession ||= startupCheck;
      const key = Cc["@mozilla.org/windows-registry-key;1"].createInstance(Ci.nsIWindowsRegKey);
      try {
        key.open(key.ROOT_KEY_CURRENT_USER, "Software\\\\Microsoft\\\\Windows\\\\Shell\\\\Associations\\\\UrlAssociations\\\\https\\\\UserChoice", key.ACCESS_READ);
        return key.readStringValue("ProgId") == "SillGeckoHTML";
      } catch {
        return false;
      } finally {
        key.close();
      }
    }""")
    swap(core, shell, "async setDefaultBrowser(forAllUsers) {", """async setDefaultBrowser(forAllUsers) {
    if (AppConstants.platform == "win") {
      // Windows lets only the person choose, so take them to the right page.
      Cc["@mozilla.org/uriloader/external-protocol-service;1"].getService(Ci.nsIExternalProtocolService).loadURI(Services.io.newURI("ms-settings:defaultapps?registeredAppUser=Sill%20Gecko"), Services.scriptSecurityManager.getSystemPrincipal());
      return;
    }""")


def main(engine, out):
    engine, out = Path(engine), Path(out)
    shutil.rmtree(out, ignore_errors=True)
    shutil.copytree(engine, out, symlinks=False)
    version = re.search(r"^Version=(.+)$", (engine / "application.ini").read_text(), re.M)[1]
    # The engine keeps compiled copies of Sill's scripts in the profile until this number changes, so each build needs its own.
    build_id = datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S")

    omni = out / "browser/omni.ja"
    files = read_omni(omni)
    brand(files)
    rename(files)
    remove_art(files)
    replace_icons(files)
    add_sill(files)
    write_omni(omni, files)

    # The engine's own switches for features that belong to Mozilla: its updater would turn Sill back into
    # Firefox, and the rest report to Mozilla or let it change settings remotely.
    core = read_omni(out / "omni.ja")
    flags = "modules/AppConstants.sys.mjs"
    for flag in ("MOZ_UPDATER", "MOZ_CRASHREPORTER", "MOZ_NORMANDY", "MOZ_DATA_REPORTING"):
        swap(core, flags, f"{flag}: true", f"{flag}: false")
    text, n = re.subn(r"(MOZ_TELEMETRY_REPORTING:\s*(?://[^\n]*\n\s*)?)true", r"\1false", core[flags].decode())
    assert n == 1, "can't find MOZ_TELEMETRY_REPORTING"
    core[flags] = text.encode()
    default_browser(core)
    brand(core)
    rename(core)
    remove_art(core)
    replace_icons(core)
    write_omni(out / "omni.ja", core)

    for size in (16, 32, 48, 64, 128):
        f = out / f"browser/chrome/icons/default/default{size}.png"
        if f.exists():
            f.write_bytes(icon(size))
    # Started with -app, the engine takes its name, profile folder and update address from here.
    # The ID stays Firefox's, because that is what add-ons from addons.mozilla.org are made for.
    (out / "browser/application.ini").write_text(f"""[App]
Vendor=MJA GRAPHICS
Name=Sill
RemotingName=sill
UAName=Firefox
Version={version}
BuildID={build_id}
ID={{ec8030f7-c20a-464f-9b0e-13a3a9e97384}}
Profile=SillFirefox

[Gecko]
MinVersion={version}
MaxVersion={version}

[XRE]
EnableProfileMigrator=1

[Crash Reporter]
Enabled=0
""")
    # Mozilla's updater would replace Sill with Firefox, and its helpers report home.
    for junk in ("updater", "updater.exe", "updater.ini", "update-settings.ini", "precomplete", "removed-files", "pingsender", "pingsender.exe", "crashreporter", "crashreporter.exe", "crashreporter.ini", "crashhelper", "crashhelper.exe", "default-browser-agent.exe", "defaultagent.ini", "defaultagent_localized.ini", "maintenanceservice.exe", "maintenanceservice_installer.exe", "private_browsing.exe", "firefox.VisualElementsManifest.xml", "private_browsing.VisualElementsManifest.xml", "browser/VisualElements", "uninstall", "desktop-launcher", "installation_telemetry.json", "postSigningData", "distribution"):
        p = out / junk
        shutil.rmtree(p, ignore_errors=True) if p.is_dir() else p.unlink(missing_ok=True)
    print(f"Sill {SILL_VERSION} on engine {version} in {out}")


if __name__ == "__main__":
    main(*sys.argv[1:3])
