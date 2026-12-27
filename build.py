#!/usr/bin/env python3
"""Turn an official Firefox into Sill: remove Mozilla's branding, add Sill's interface.

  python build.py ENGINE_DIR OUT_DIR      ENGINE_DIR holds firefox(.exe), omni.ja and browser/omni.ja

Nothing is compiled. The engine binaries are Mozilla's; only the interface layer (omni.ja) changes.
"""
import io, re, shutil, struct, subprocess, sys, zipfile, zlib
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
        text = re.sub(r"(-vendor-short-name = ).*", r"\1MJA GRAPHICS", text)
        files[name] = re.sub(r"trademarkInfo = .*", "trademarkInfo = Sill is built on Mozilla’s open-source Gecko engine. It is not made or endorsed by Mozilla.", text).encode()
    for name in [n for n in files if n.endswith("branding/brand.properties")]:
        files[name] = re.sub(r"(brand\w*Name=).*", r"\1Sill", files[name].decode()).encode()


def add_sill(files):
    for f in sorted((ROOT / "sill").rglob("*")):
        if f.is_file() and f.name != "prefs.js":
            files["chrome/sill/" + f.relative_to(ROOT / "sill").as_posix()] = f.read_bytes()
    swap(files, "chrome/sill/Sill.sys.mjs", "@SILL_VERSION@", SILL_VERSION)
    files["chrome/sill/icon.png"] = icon(256)
    files["chrome/chrome.manifest"] += b"\ncontent sill sill/ contentaccessible=no\n"
    files["defaults/preferences/zz-sill.js"] = (ROOT / "sill/prefs.js").read_bytes()
    page = "chrome/browser/content/browser/browser.xhtml"
    swap(files, page, "</head>", '<link rel="stylesheet" href="chrome://sill/content/sill.css" />\n<script src="chrome://sill/content/window.mjs" type="module"></script>\n</head>')


def main(engine, out):
    engine, out = Path(engine), Path(out)
    shutil.rmtree(out, ignore_errors=True)
    shutil.copytree(engine, out, symlinks=False)
    version = re.search(r"^Version=(.+)$", (engine / "application.ini").read_text(), re.M)[1]
    build_id = re.search(r"^BuildID=(.+)$", (engine / "application.ini").read_text(), re.M)[1]

    omni = out / "browser/omni.ja"
    files = read_omni(omni)
    brand(files)
    add_sill(files)
    write_omni(omni, files)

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
    for junk in ("updater", "updater.exe", "updater.ini", "update-settings.ini", "precomplete", "removed-files", "pingsender", "pingsender.exe", "crashreporter", "crashreporter.exe", "crashreporter.ini", "crashhelper", "crashhelper.exe", "default-browser-agent.exe", "defaultagent.ini", "defaultagent_localized.ini", "maintenanceservice.exe", "maintenanceservice_installer.exe", "private_browsing.exe", "firefox.VisualElementsManifest.xml", "private_browsing.VisualElementsManifest.xml", "browser/VisualElements", "uninstall", "installation_telemetry.json", "postSigningData", "distribution"):
        p = out / junk
        shutil.rmtree(p, ignore_errors=True) if p.is_dir() else p.unlink(missing_ok=True)
    print(f"Sill {SILL_VERSION} on engine {version} in {out}")


if __name__ == "__main__":
    main(*sys.argv[1:3])
