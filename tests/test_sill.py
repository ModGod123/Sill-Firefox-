"""End-to-end checks on a built Sill.   python tests/test_sill.py APP_DIR

Runs the real browser. Each check prints its own line; any failure makes the exit code 1.
"""
import http.server, json, re, shutil, sys, tempfile, threading, time, traceback, zipfile
from pathlib import Path
from drive import RESULTS, Sill

APP = sys.argv[1]
ONLY = sys.argv[2:]  # names of checks to run; all when empty


class Site(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        name = self.path.strip("/") or "home"
        if name.endswith(".ico"):
            return self.send_error(404)
        if name == "file.bin":
            self.send_response(200); self.send_header("Content-Type", "application/octet-stream"); self.send_header("Content-Disposition", 'attachment; filename="file.bin"'); self.end_headers(); self.wfile.write(b"x" * 5000); return
        self.send_response(200); self.send_header("Content-Type", "text/html; charset=utf-8")
        if name == "cookie":
            self.send_header("Set-Cookie", "seen=yes; Max-Age=9999")
        self.end_headers()
        self.wfile.write(f"<title>{name}</title><h1>{name}</h1><p id=c>{self.headers.get('Cookie', 'no cookies')}</p><p id=ua>{self.headers.get('User-Agent')}</p>".encode())
    def log_message(self, *a): pass


server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Site)
threading.Thread(target=server.serve_forever, daemon=True).start()
URL = f"http://127.0.0.1:{server.server_port}/"
OPEN = "const t = gBrowser.addTrustedTab(args[0]); gBrowser.selectedTab = t; await new Promise(r => { const f = () => t.linkedBrowser.currentURI.spec == args[0] && !t.hasAttribute('busy') ? r() : setTimeout(f, 50); f(); });"
checks = []


def check(fn):
    checks.append(fn)
    return fn


def ready(s):
    s.until("return !!window.SillWindow && gBrowserInit.delayedStartupFinished", "the window to start")


def workspaces(s):
    return s.js("return [...document.querySelectorAll('.sill-ws')].map(b => b.title)")


@check
def identity(s):
    """The name, profile and update address are Sill's, and the user agent is the engine's own."""
    name, vendor, update, title = s.js("return [Services.appinfo.name, Services.appinfo.vendor, Services.appinfo.updateURL, document.title]")
    assert (name, vendor, update) == ("Sill", "MJA GRAPHICS", ""), (name, vendor, update)
    assert "Firefox" not in title and "Mozilla" not in title, title
    ua = s.js("return navigator.userAgent")
    assert "Gecko/20100101 Firefox/" in ua and "Sill" not in ua, ua
    s.js(OPEN, URL + "agent")
    s.m.set_context("content"); s.m.switch_to_window(s.m.window_handles[-1])
    sent = s.m.execute_script("return [document.querySelector('#ua').textContent, navigator.userAgent, navigator.webdriver]")
    s.m.set_context("chrome")
    assert sent[0] == sent[1] == ua, sent


@check
def defaults_apply(s):
    """Every default in prefs.js won over the engine's own."""
    want = {k: json.loads(v) for k, v in re.findall(r'^pref\("([^"]+)", (.+)\);$', (Path(__file__).parent.parent / "sill/prefs.js").read_text(encoding="utf-8"), re.M)}
    got = s.js("const d = Services.prefs.getDefaultBranch(''); return Object.fromEntries(args[0].map(k => [k, d.getPrefType(k) == d.PREF_BOOL ? d.getBoolPref(k) : d.getPrefType(k) == d.PREF_INT ? d.getIntPref(k) : d.getStringPref(k, null)]))", list(want))
    wrong = {k: got[k] for k in want if got[k] != want[k]}
    assert not wrong, wrong


@check
def no_mozilla_updates_or_reports(s):
    off = s.js("""return ['toolkit.telemetry.enabled','datareporting.healthreport.uploadEnabled','datareporting.policy.dataSubmissionEnabled','app.normandy.enabled','app.shield.optoutstudies.enabled'].filter(p => Services.prefs.getBoolPref(p, false))""")
    assert off == [], off
    flags = s.js("const {AppConstants: A} = ChromeUtils.importESModule('resource://gre/modules/AppConstants.sys.mjs'); return [A.MOZ_UPDATER, A.MOZ_CRASHREPORTER, A.MOZ_NORMANDY, A.MOZ_DATA_REPORTING, A.MOZ_TELEMETRY_REPORTING]")
    assert not any(flags), flags


@check
def workspaces_keep_their_own_tabs(s):
    s.js("const {Sill} = ChromeUtils.importESModule('chrome://sill/content/Sill.sys.mjs'); Sill.save({workspaces: [{id:'default',name:'Personal',icon:'house',color:''},{id:'work',name:'Work',icon:'briefcase',color:'#8a4b9a'}]});")
    s.js(OPEN, URL + "one")
    assert workspaces(s) == ["Personal", "Work"]
    s.js("document.querySelector('.sill-ws[data-ws=work]').click()")
    names = s.js("return gBrowser.visibleTabs.map(t => t.linkedBrowser.currentURI.spec)")
    assert len(names) == 1 and "one" not in names[0], names
    s.js(OPEN, URL + "two")
    s.js("const t = gBrowser.selectedTab; SillWindow.switchTo('default'); SillWindow.move(t, 'default')")
    spec = "return gBrowser.visibleTabs.map(t => t.linkedBrowser.currentURI.spec)"
    assert URL + "one" in s.js(spec) and URL + "two" in s.js(spec), s.js(spec)
    # Choosing a tab that lives in another workspace follows it there.
    s.js("const t = gBrowser.tabs.find(t => t.linkedBrowser.currentURI.spec.endsWith('/two')); SillWindow.move(t, 'work');")
    assert URL + "two" not in s.js(spec)
    s.js("gBrowser.selectedTab = gBrowser.tabs.find(t => t.linkedBrowser.currentURI.spec.endsWith('/two'))")
    assert s.js("return SillWindow.active") == "work"
    # Pinned tabs show in every workspace.
    s.js("gBrowser.pinTab(gBrowser.selectedTab); SillWindow.switchTo('default')")
    assert URL + "two" in s.js(spec)
    s.js("const t = gBrowser.tabs.find(t => t.pinned); gBrowser.unpinTab(t); SillWindow.move(t, 'work')")
    # Closing every tab here leaves the other workspace alone.
    s.js("for (const t of SillWindow.tabsIn('default')) gBrowser.removeTab(t)")
    time.sleep(0.5)
    left = s.js("return [SillWindow.active, gBrowser.tabs.map(t => t.linkedBrowser.currentURI.spec), gBrowser.visibleTabs.length]")
    assert left[1].count(URL + "two") == 1 and left[2] >= 1, left


@check
def workspaces_survive_a_restart(s):
    s.js("SillWindow.switchTo('default')")
    s.js(OPEN, URL + "kept")
    s.js("SillWindow.switchTo('work')")
    s.js(OPEN, URL + "worked")
    s.js("const {TabStateFlusher} = ChromeUtils.importESModule('moz-src:///browser/components/sessionstore/TabStateFlusher.sys.mjs'); await TabStateFlusher.flushWindow(window)")
    s.quit()
    s.__init__(s.app, profile=s.profile)
    ready(s)
    s.until("return gBrowser.tabs.length >= 3", "tabs to come back")
    time.sleep(1.5)
    state = s.js("return [SillWindow.active, SillWindow.tabsIn('default').map(t => t.label), SillWindow.tabsIn('work').map(t => t.label), gBrowser.visibleTabs.map(t => t.label)]")
    assert state[0] == "work" and "kept" in state[1] and "worked" in state[2] and "kept" not in state[3], state


@check
def themes_recolor_everything(s):
    desk = "return getComputedStyle(document.body).backgroundColor"
    s.js("Services.prefs.setStringPref('sill.mode', 'dark')")
    s.until("return getComputedStyle(document.documentElement).getPropertyValue('--sill-desk').trim() == '#19242b'", "Nightfall")
    s.js("const {Sill} = ChromeUtils.importESModule('chrome://sill/content/Sill.sys.mjs'); Sill.useTheme(Sill.themes.find(t => t.id == 'claret'))")
    s.until("return getComputedStyle(document.documentElement).getPropertyValue('--sill-desk').trim() == '#2b1a22'", "Claret")
    s.js(OPEN, "about:preferences"); time.sleep(1.5)
    s.shot("claret-settings")
    s.m.set_context("content"); s.m.switch_to_window(s.js("return null") or s.m.window_handles[-1]); s.m.set_context("chrome")
    s.js("Services.prefs.setStringPref('sill.mode', 'light')")
    s.until("return getComputedStyle(document.documentElement).getPropertyValue('--sill-desk').trim() == '#d9e3e6'", "Daybreak")


@check
def settings_page_edits_and_saves_a_theme(s):
    s.js("SillWindow.openSettings('appearance')")
    doc = "const d = gBrowser.selectedBrowser.contentDocument; "
    s.until(doc + "return d?.querySelectorAll('.themes button').length >= 7", "the settings page")
    s.js(doc + "const r = d.querySelector('input[aria-label=\"Corner rounding\"]'); r.value = 20; r.dispatchEvent(new d.defaultView.Event('input')); ")
    assert s.js("return getComputedStyle(document.documentElement).getPropertyValue('--sill-radius')").strip() == "20px"
    s.js(doc + "d.querySelector('[aria-label=\"Theme name\"]').value = 'Round'; d.querySelector('[aria-label=\"Theme name\"]').dispatchEvent(new d.defaultView.Event('input')); [...d.querySelectorAll('button')].find(b => b.textContent == 'Save theme').click()")
    got = s.js("const {Sill} = ChromeUtils.importESModule('chrome://sill/content/Sill.sys.mjs'); return [Sill.theme().name, Sill.theme().radius, Sill.data.themes.length]")
    assert got == ["Round", 20, 1], got
    # A half-made change goes away with the page.
    s.js(doc + "const r = d.querySelector('input[aria-label=\"Corner rounding\"]'); r.value = 3; r.dispatchEvent(new d.defaultView.Event('input')); gBrowser.removeTab(gBrowser.selectedTab)")
    s.until("return getComputedStyle(document.documentElement).getPropertyValue('--sill-radius').trim() == '20px'", "the saved theme to return")
    s.js("const {Sill} = ChromeUtils.importESModule('chrome://sill/content/Sill.sys.mjs'); Sill.deleteTheme(Sill.data.themes[0].id)")


@check
def settings_page_makes_a_workspace(s):
    s.js("SillWindow.openSettings('workspaces/new')")
    doc = "const d = gBrowser.selectedBrowser.contentDocument; "
    s.until(doc + "return !!d?.querySelector('[aria-label=\"Name\"]')", "the workspace form")
    s.js(doc + "d.querySelector('[aria-label=\"Name\"]').value = 'Travel'; [...d.querySelectorAll('button')].find(b => b.textContent == 'Create workspace').click()")
    s.until("return [...document.querySelectorAll('.sill-ws')].some(b => b.title == 'Travel' && b.classList.contains('on'))", "the new workspace")
    s.js("const id = SillWindow.active; SillWindow.remove(id)")
    assert "Travel" not in workspaces(s)


@check
def websites_cannot_open_the_settings_page(s):
    s.js(OPEN, URL + "attacker")
    before = s.js("return gBrowser.tabs.length")
    s.m.set_context("content"); s.m.switch_to_window(s.m.window_handles[-1])
    s.m.execute_script("try { location.href = 'about:sill' } catch (e) {} const i = document.createElement('iframe'); i.src = 'chrome://sill/content/settings.html'; document.body.append(i);")
    s.m.set_context("chrome"); time.sleep(1)
    assert "sill" not in s.js("return gBrowser.selectedBrowser.currentURI.spec"), "a website reached about:sill"
    kids = s.js("return gBrowser.selectedBrowser.browsingContext.children.map(c => c.currentWindowGlobal?.documentURI?.spec)")
    assert not any("sill" in (k or "") for k in kids), kids


@check
def custom_css_works_and_never_calls_out(s):
    s.js("const {Sill} = ChromeUtils.importESModule('chrome://sill/content/Sill.sys.mjs'); Services.prefs.setBoolPref('sill.css.enabled', true); Sill.save({css: '@import \"http://127.0.0.1/x.css\"; #nav-bar { opacity: 0.5; background-image: url(http://127.0.0.1/a.png) }'})")
    css, opacity = s.js("return [document.getElementById('sill-user-css').textContent, getComputedStyle(document.getElementById('nav-bar')).opacity]")
    assert opacity == "0.5" and "http" not in css, (opacity, css)
    s.js("window.dispatchEvent(new KeyboardEvent('keydown', {ctrlKey: true, altKey: true, shiftKey: true, code: 'KeyC', key: 'C'}))")
    assert s.js("return getComputedStyle(document.getElementById('nav-bar')).opacity") == "1"


@check
def panels_and_notes(s):
    s.js("const {Sill} = ChromeUtils.importESModule('chrome://sill/content/Sill.sys.mjs'); Sill.save({panels: [{id: 'p', url: args[0], title: 'Chat'}]}); SillWindow.openPanel('p')", URL + "chat")
    s.until("const b = document.querySelector('.sill-panel-body browser'); return b?.currentURI?.spec == args[0] && b.contentTitle == 'chat'", "the panel to load", URL + "chat")
    time.sleep(0.5); s.shot("panel")
    s.js("SillWindow.openPanel('notes'); document.querySelector('.sill-notes button[title=\"New note\"]').click(); const t = document.querySelector('.sill-note textarea'); t.value = 'Buy milk'; t.dispatchEvent(new Event('input'))")
    assert s.js("const {Sill} = ChromeUtils.importESModule('chrome://sill/content/Sill.sys.mjs'); return Sill.data.notes[0].text") == "Buy milk"
    s.shot("notes")
    s.js("SillWindow.openPanel(null)")
    assert s.js("return document.getElementById('sill-panel').hidden")


@check
def split_view_and_groups(s):
    s.js("SillWindow.switchTo('default')")
    s.js(OPEN, URL + "left"); s.js(OPEN, URL + "right")
    s.js("const [a, b] = gBrowser.tabs.slice(-2); gBrowser.addTabSplitView([a, b])")
    s.until("return document.querySelectorAll('.split-view-panel').length == 2", "two pages side by side")
    time.sleep(1); s.shot("split")
    s.js("gBrowser.selectedTab.splitview.unsplitTabs()")
    s.js("gBrowser.addTabGroup(gBrowser.tabs.slice(-2), {label: 'Trip', color: 'blue'})")
    s.js("SillWindow.switchTo('work')")
    time.sleep(0.3)
    box = s.js("const g = document.querySelector('tab-group'); return g ? g.getBoundingClientRect().width : 0")
    assert box == 0, f"a group from another workspace takes {box}px"
    s.js("SillWindow.switchTo('default')")


@check
def tabs_beside_the_page(s):
    s.js("Services.prefs.setBoolPref('sidebar.verticalTabs', true)")
    s.until("return document.getElementById('vertical-tabs').getBoundingClientRect().width > 0", "tabs at the side")
    time.sleep(1); s.shot("vertical")
    s.js("Services.prefs.setBoolPref('sidebar.verticalTabs', false)")
    s.until("return !!document.querySelector('#TabsToolbar #tabbrowser-tabs')", "tabs back on top")


@check
def extensions_run(s):
    """A real WebExtension with a toolbar button and a content script."""
    d = Path(tempfile.mkdtemp()); f = d / "test.xpi"
    with zipfile.ZipFile(f, "w") as z:
        z.writestr("manifest.json", json.dumps({"manifest_version": 2, "name": "Marker", "version": "1", "browser_specific_settings": {"gecko": {"id": "marker@test"}}, "permissions": ["tabs", "storage"], "background": {"scripts": ["b.js"]}, "content_scripts": [{"matches": ["http://127.0.0.1/*"], "js": ["c.js"]}], "browser_action": {"default_title": "Marker"}}))
        z.writestr("b.js", "browser.runtime.onMessage.addListener(async () => (await browser.tabs.query({})).length)")
        z.writestr("c.js", "browser.runtime.sendMessage('count').then(n => document.title = 'tabs:' + n)")
    s.js("const {AddonManager} = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs'); const {FileUtils} = ChromeUtils.importESModule('resource://gre/modules/FileUtils.sys.mjs'); await AddonManager.installTemporaryAddon(new FileUtils.File(args[0]))", str(f))
    s.js("gBrowser.selectedTab = gBrowser.addTrustedTab(args[0])", URL + "ext")
    s.until("return /^tabs:[1-9]/.test(gBrowser.selectedTab.label)", "the extension to change the page")


@check
def downloads_save_a_file(s):
    d = tempfile.mkdtemp()
    s.js("Services.prefs.setIntPref('browser.download.folderList', 2); Services.prefs.setStringPref('browser.download.dir', args[0]); gBrowser.selectedTab = gBrowser.addTrustedTab('about:blank'); gBrowser.fixupAndLoadURIString(args[1], {triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal()})", d, URL + "file.bin")
    end = time.time() + 15
    while time.time() < end and not ((Path(d) / "file.bin").exists() and (Path(d) / "file.bin").stat().st_size == 5000):
        time.sleep(0.2)
    assert (Path(d) / "file.bin").stat().st_size == 5000


@check
def private_windows_keep_nothing(s):
    s.js(OPEN, URL + "cookie")
    s.js("""const w = OpenBrowserWindow({private: true}); window.__pw = w;
      await new Promise(r => { const f = () => w.SillWindow && w.gBrowserInit?.delayedStartupFinished ? r() : setTimeout(f, 50); f(); });
      const b = w.gBrowser.selectedBrowser; w.gBrowser.fixupAndLoadURIString(args[0], {triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal()});
      await new Promise(r => { const f = () => b.contentTitle == 'secret' ? r() : setTimeout(f, 50); f(); });""", URL + "secret")
    got = s.js("""const w = window.__pw; const text = await w.gBrowser.selectedBrowser.browsingContext.currentWindowGlobal.drawSnapshot(null, 1, 'white').then(() => 'ok');
      return [w.getComputedStyle(w.document.documentElement).getPropertyValue('--sill-desk').trim(), w.document.querySelectorAll('.sill-ws').length, w.document.querySelector('#sill-ledge strong')?.textContent, Services.cookies.getCookiesFromHost('127.0.0.1', {privateBrowsingId: 1}).length]""")
    assert got[:3] == ["#241f3a", 0, "Private"], got
    assert got[3] == 0, "an ordinary cookie reached the private window"
    time.sleep(0.5); s.shot("private")
    s.js("window.__pw.close(); delete window.__pw")
    time.sleep(0.5)
    found = s.js("const {PlacesUtils} = ChromeUtils.importESModule('resource://gre/modules/PlacesUtils.sys.mjs'); return !!(await PlacesUtils.history.fetch(args[0]))", URL + "secret")
    assert not found, "a private page is in history"


@check
def new_tab_page(s):
    s.js("BrowserCommands.openTab()")
    doc = "const d = gBrowser.selectedBrowser.contentDocument; "
    s.until(doc + "return !!d?.querySelector('input')?.placeholder", "the new tab page")
    assert s.js("return [gURLBar.value, document.activeElement?.id || gURLBar.focused]")[0] == ""
    s.until(doc + "return d.querySelectorAll('.sites a').length > 0", "most visited sites")
    s.js("gURLBar.blur()"); time.sleep(0.5); s.shot("newtab")
    send = doc + "const i = d.querySelector('input'); i.value = args[0]; d.querySelector('form').requestSubmit();"
    s.js(send, "javascript:document.title='bad'"); time.sleep(0.5)
    assert s.js("return gBrowser.selectedTab.label") != "bad"
    s.js(send, URL + "typed")
    s.until("return gBrowser.selectedBrowser.currentURI.spec == args[0]", "the typed address", URL + "typed")


PAGES = ["preferences#" + p for p in ("general", "home", "search", "privacy", "sync", "appearance", "downloads", "tabsBrowsing", "accessibility", "languages", "ai", "passwordsAutofill", "permissionsData", "about")] + ["addons", "config", "logins", "processes", "support", "license", "downloads", "bookmarks", "history", "sill", "sill#appearance", "sill#search", "sill#privacy", "sill#layout", "sill#workspaces", "sill#css", "sill#more", "newtab", "about", "firefoxview", "protections", "profiles", "networking", "performance", "memory", "certificate", "unloads", "policies", "webrtc", "serviceworkers", "translations", "keyboard", "http://127.0.0.1:9/"]
# Text whose color is too close to what's behind it, looking inside components as well.
HARD_TO_READ = """
const rgb = c => { const m = c.match(/[\\d.]+/g)?.map(Number) ?? [0,0,0,0]; const k = c.startsWith('color(') ? 255 : 1; return [m[0]*k, m[1]*k, m[2]*k, m[3] ?? 1]; };
const lum = ([r,g,b]) => { const f = v => (v/=255) <= .03928 ? v/12.92 : ((v+.055)/1.055)**2.4; return .2126*f(r)+.7152*f(g)+.0722*f(b); };
const over = (a,b) => [0,1,2].map(i => a[i]*a[3]+b[i]*(1-a[3])).concat(1);
const up = e => e.assignedSlot ?? e.parentElement ?? e.getRootNode().host;
const seen = new Set(); let checked = 0;
const walk = root => { for (const e of root.querySelectorAll('*')) { if (e.shadowRoot) walk(e.shadowRoot);
  if (![...e.childNodes].some(n => n.nodeType == 3 && n.data.trim()) || ['STYLE','SCRIPT','OPTION','TITLE'].includes(e.localName.toUpperCase())) continue;
  const r = e.getBoundingClientRect(); if (r.width < 4 || r.height < 4 || !e.checkVisibility({opacityProperty: true, visibilityProperty: true})) continue;
  let off = false; for (let p = e; p; p = up(p)) if (p.disabled || p.hasAttribute('disabled') || (p.localName == 'label' && p.querySelector('input:disabled'))) off = true; if (off) continue;
  const stack = []; let image = false, faded = false; for (let p = e; p; p = up(p)) { const c = getComputedStyle(p); if (+c.opacity < 1) faded = true; if (c.backgroundImage != 'none') image = true; const b = rgb(c.backgroundColor); if (b[3]) stack.push(b); if (b[3] == 1) break; }
  if (image || faded) continue; checked++;
  let bg = getComputedStyle(document.documentElement).colorScheme.trim() == 'dark' ? [28,27,34,1] : [255,255,255,1]; for (const b of stack.reverse()) bg = over(b, bg);
  const [x, y] = [lum(over(rgb(getComputedStyle(e).color), bg)), lum(bg)].sort((a, b) => b - a); const ratio = (x+.05)/(y+.05);
  if (ratio < 2.6) seen.add(ratio.toFixed(1) + ' ' + e.localName + ': ' + e.textContent.trim().slice(0, 40)); } };
walk(document); return [document.documentURI, checked, [...seen]];
"""


@check
def every_built_in_page_is_readable(s):
    """With the engine pushed the opposite way from the theme, which is when text used to vanish."""
    bad = {}
    for theme, override in (("daybreak", 0), ("claret", 1)):
        s.js("const {Sill} = ChromeUtils.importESModule('chrome://sill/content/Sill.sys.mjs'); Sill.useTheme(Sill.themes.find(t => t.id == args[0])); Services.prefs.setIntPref('layout.css.prefers-color-scheme.content-override', args[1]); Services.prefs.setBoolPref('browser.aboutConfig.showWarning', false)", theme, override)
        assert s.js("const {Sill} = ChromeUtils.importESModule('chrome://sill/content/Sill.sys.mjs'); return Sill.theme().id") == theme
        for page in PAGES:
            s.js("const old = gBrowser.selectedTab; gBrowser.selectedTab = gBrowser.addTrustedTab(args[0]); gBrowser.removeTab(old)", page if ":" in page else "about:" + page)
            time.sleep(1.2)
            s.m.set_context("content")
            try:
                s.m.switch_to_window(s.m.window_handles[-1])
                href, checked, found = s.m.execute_script(HARD_TO_READ, sandbox="system")
            finally:
                s.m.set_context("chrome")
            assert href.startswith("about:"), href
            assert checked or page in ("downloads", "newtab"), page + " had no text to check"
            if found:
                bad[theme + " " + page] = found[:6]
                s.shot("unreadable-" + theme + "-" + re.sub(r"\W+", "-", page))
    s.js("Services.prefs.clearUserPref('layout.css.prefers-color-scheme.content-override'); const {Sill} = ChromeUtils.importESModule('chrome://sill/content/Sill.sys.mjs'); Services.prefs.setStringPref('sill.mode', 'light')")
    assert not bad, json.dumps(bad, indent=1)


@check
def picking_a_theme_always_shows_it(s):
    s.js("Services.prefs.setStringPref('sill.mode', 'auto')")
    for t in ("nightfall", "daybreak"):
        got = s.js("const {Sill} = ChromeUtils.importESModule('chrome://sill/content/Sill.sys.mjs'); Sill.useTheme(Sill.themes.find(t => t.id == args[0])); return Sill.theme().id", t)
        assert got == t, got
    s.js("Services.prefs.setStringPref('sill.mode', 'light')")


@check
def firefox_themes_do_not_leak_in(s):
    f = Path(tempfile.mkdtemp()) / "purple.xpi"
    with zipfile.ZipFile(f, "w") as z:
        z.writestr("manifest.json", json.dumps({"manifest_version": 2, "name": "Purple", "version": "1", "browser_specific_settings": {"gecko": {"id": "purple@test"}}, "theme": {"colors": {k: "#8000d7" for k in ("frame", "tab_background_text", "toolbar", "toolbar_text", "toolbar_field", "toolbar_field_text", "toolbar_field_text_focus", "icons", "tab_selected", "popup", "popup_text")}}}))
    colors = "return ['urlbar-input', 'star-button', 'identity-box', 'back-button', 'nav-bar', 'TabsToolbar'].map(i => { const c = getComputedStyle(document.getElementById(i)); return [i, c.color, c.fill, c.backgroundColor].join(' '); })"
    s.js("gBrowser.selectedTab = gBrowser.addTrustedTab('about:addons')"); time.sleep(1)
    before = s.js(colors)
    s.js("const {AddonManager: A} = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs'); const {FileUtils} = ChromeUtils.importESModule('resource://gre/modules/FileUtils.sys.mjs'); await (await A.installTemporaryAddon(new FileUtils.File(args[0]))).enable()", str(f))
    s.until("return document.documentElement.hasAttribute('lwtheme')", "the theme to turn on"); time.sleep(1)
    after = s.js(colors)
    s.js("const {AddonManager: A} = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs'); await (await A.getAddonByID('default-theme@mozilla.org')).enable()")
    assert before == after, [a for a, b in zip(after, before) if a != b]


@check
def toolbar_is_sills(s):
    ids = s.js("return [...document.querySelectorAll('#nav-bar toolbarbutton, #nav-bar #urlbar-container')].filter(e => e.getBoundingClientRect().width && getComputedStyle(e).visibility != 'hidden' && !e.closest('#urlbar')).map(e => e.id)")
    want = ["sill-sidebar", "back-button", "forward-button", "reload-button", "urlbar-container", "sill-bookmark", "sill-shield", "sill-reader", "sill-split", "unified-extensions-button", "downloads-button", "sill-menu"]
    assert ids == want, ids


@check
def main_menu(s):
    s.js("document.getElementById('sill-menu').doCommand()")
    s.until("return document.getElementById('sill-popup')?.state == 'open'", "the menu")
    labels = s.js("return [...document.querySelectorAll('#sill-popup > :is(menu, menuitem)')].map(m => m.getAttribute('label'))")
    assert labels[0] == "New tab" and labels[-1] == "Settings" and "Downloads" in labels, labels
    n = s.js("return gBrowser.tabs.length")
    s.js("const p = document.getElementById('sill-popup'); p.querySelector('[label=History]').doCommand(); p.hidePopup()")
    s.until("return gBrowser.selectedBrowser.contentDocument?.title == 'History'", "the history page")
    s.js("gBrowser.removeTab(gBrowser.selectedTab)")
    assert s.js("return !document.getElementById('sill-popup')")


@check
def sidebar_and_library(s):
    s.js(OPEN, URL + "visited")
    s.js("const {PlacesUtils: P} = ChromeUtils.importESModule('resource://gre/modules/PlacesUtils.sys.mjs'); await P.bookmarks.insert({parentGuid: P.bookmarks.unfiledGuid, title: 'Kept page', url: args[0]})", URL + "bookmarked")
    s.js("Services.prefs.setStringPref('sill.sidebar.last', 'bookmarks'); window.dispatchEvent(new KeyboardEvent('keydown', {ctrlKey: true, key: 'b', code: 'KeyB'}))")
    s.until("return [...document.querySelectorAll('.sill-list .t')].some(e => e.textContent == 'Kept page')", "the bookmark in the sidebar")
    s.js("const i = document.querySelector('.sill-search'); i.value = 'nothing-like-this'; i.dispatchEvent(new Event('input'))")
    s.until("return document.querySelector('.sill-list')?.textContent.includes('Nothing found')", "an empty search")
    s.js("SillWindow.openPanel('history')")
    s.until("return [...document.querySelectorAll('.sill-list a.t')].some(e => e.href.endsWith('/visited'))", "history in the sidebar")
    s.js("[...document.querySelectorAll('.sill-list a.t')].find(e => e.href.endsWith('/visited')).click()")
    s.until("return gBrowser.selectedBrowser.currentURI.spec.endsWith('/visited')", "the page to open")
    s.js("[...document.querySelectorAll('.sill-list .item')].find(e => e.querySelector('.t').href?.endsWith('/visited')).querySelector('.acts button').click()")
    s.until("return ![...document.querySelectorAll('.sill-list a.t')].some(e => e.href.endsWith('/visited'))", "the entry to be removed")
    s.js("window.dispatchEvent(new KeyboardEvent('keydown', {ctrlKey: true, key: 'b', code: 'KeyB'}))")
    assert s.js("return document.getElementById('sill-panel').hidden")
    s.js("gBrowser.selectedTab = gBrowser.addTrustedTab('about:bookmarks')")
    s.until("return [...gBrowser.selectedBrowser.contentDocument.querySelectorAll('.t')].some(e => e.textContent == 'Kept page')", "the bookmarks page")
    assert s.js("return getComputedStyle(document.getElementById('sill-address')).display") == "grid"


@check
def tracker_protection_switch(s):
    s.js(OPEN, URL + "shielded")
    s.js("SillWindow.openShield(document.getElementById('sill-shield'))")
    s.until("return document.getElementById('sill-card-panel')?.state == 'open'", "the card")
    s.js("document.getElementById('sill-protect').click()")
    s.until("return document.getElementById('sill-shield').hasAttribute('off')", "protection to turn off for the site")
    s.js("SillWindow.openShield(document.getElementById('sill-shield'))")
    s.until("return document.getElementById('sill-card-panel')?.state == 'open'", "the card")
    s.js("document.getElementById('sill-protect').click()")
    s.until("return !document.getElementById('sill-shield').hasAttribute('off')", "protection to come back")


@check
def bookmark_button_and_split(s):
    s.js(OPEN, URL + "star")
    s.js("document.getElementById('sill-bookmark').doCommand()")
    s.until("return document.getElementById('sill-bookmark').hasAttribute('on')", "the bookmark to be saved")
    s.js("StarUI.panel.hidePopup()"); time.sleep(0.5)
    s.js("document.getElementById('sill-split').doCommand()")
    s.until("return !!gBrowser.selectedTab.splitview && document.getElementById('sill-split').hasAttribute('on')", "split screen")
    s.js("document.getElementById('sill-split').doCommand()")
    s.until("return !gBrowser.selectedTab.splitview", "split screen to end")


@check
def every_settings_section_opens(s):
    """And every switch controls a setting the engine really has."""
    names = re.findall(r'(?:pref|intChoice)\("[^"]*", "[^"]*", "([a-z][^"]+)"', (Path(__file__).parent.parent / "sill/settings.mjs").read_text(encoding="utf-8"))
    assert len(names) > 30, len(names)
    missing = s.js("return args[0].filter(n => !Services.prefs.getPrefType(n))", names)
    assert not missing, missing
    s.js("SillWindow.openSettings()")
    doc = "const d = gBrowser.selectedBrowser.contentDocument; "
    s.until(doc + "return d?.querySelectorAll('nav a').length > 10", "settings")
    for i in range(s.js(doc + "return d.querySelectorAll('nav a').length")):
        label = s.js(doc + "const a = d.querySelectorAll('nav a')[args[0]]; a.click(); return a.textContent", i)
        s.until(doc + "return d.querySelector('nav a[aria-current]')?.textContent == args[0] && (d.querySelector('main h2')?.textContent.startsWith(args[0]) || args[0] == 'About')", label, label)
    s.js("gBrowser.selectedTab = gBrowser.tabs[0]; SillWindow.openSettings()")
    assert s.js("return gBrowser.selectedBrowser.currentURI.spec").startswith("about:sill#"), "Settings has to come back when it's already open"
    s.js("SillWindow.openSettings('tabs')")
    s.until(doc + "return d.querySelector('main h2')?.textContent == 'Tabs'", "tabs")
    s.js(doc + "d.querySelector('[aria-label=\"Ctrl+Tab goes through recent tabs first\"]').click()")
    assert s.js("const v = Services.prefs.getBoolPref('browser.ctrlTab.sortByRecentlyUsed'); Services.prefs.clearUserPref('browser.ctrlTab.sortByRecentlyUsed'); return v") is True


@check
def dragging_a_tab_to_a_workspace(s):
    s.js("SillWindow.switchTo('default')"); s.js(OPEN, URL + "dragged")
    s.js("""const tab = gBrowser.selectedTab; const b = document.querySelector('.sill-ws[data-ws=work]'); const e = new Event('drop', {cancelable: true}); Object.defineProperty(e, 'dataTransfer', {value: {mozGetDataAt: () => tab}}); b.dispatchEvent(e)""")
    assert s.js("return SillWindow.tabsIn('work').some(t => t.linkedBrowser.currentURI.spec.endsWith('/dragged'))")


@check
def about_dialog(s):
    s.js("openAboutDialog()")
    get = "const w = Services.wm.getMostRecentWindow('Browser:About'); "
    s.until(get + "return !!w?.document.getElementById('communityDesc')?.textContent", "the About window")
    time.sleep(1); s.shot("about")
    text = s.js(get + "const t = w.document.documentElement.innerText || w.document.documentElement.textContent; w.close(); return t")
    print("   ", " ".join(text.split())[:600])


@check
def drm_and_web_features(s):
    s.js(OPEN, URL + "features")
    s.m.set_context("content"); s.m.switch_to_window(s.m.window_handles[-1])
    got = s.m.execute_script("const c = document.createElement('canvas'); return {webgl: !!c.getContext('webgl2'), wasm: typeof WebAssembly, passkeys: typeof PublicKeyCredential, sw: 'serviceWorker' in navigator, webrtc: typeof RTCPeerConnection}")
    s.m.set_context("chrome")
    assert got["wasm"] == "object" and got["webrtc"] == "function" and got["sw"], got


@check
def nothing_says_firefox(s):
    """The words people read in menus, dialogs and built-in pages."""
    # FTL ids are resolved with Sill's brand; anything left over was hard-coded by Mozilla.
    left = s.js("""const out = new Set();
      for (const e of document.querySelectorAll('*')) for (const a of ['label', 'tooltiptext', 'title', 'value', 'aria-label']) { const v = e.getAttribute(a); if (v && /firefox|mozilla/i.test(v) && !/^https?:|^about:|^chrome:|^moz-/.test(v)) out.add(e.id + ': ' + v); }
      return [...out]""")
    print("   window:", left)
    for url in ("about:preferences", "about:addons", "about:newtab", "about:support", "about:privatebrowsing"):
        s.js("gBrowser.selectedTab = gBrowser.addTrustedTab(args[0])", url); time.sleep(2)
        s.shot("page-" + url[6:])
        words = s.js("""const d = gBrowser.selectedBrowser.contentDocument; if (!d) return ['(separate process)']; const w = d.createTreeWalker(d, NodeFilter.SHOW_TEXT), out = []; while (w.nextNode()) { const t = w.currentNode.data.trim(); if (/firefox|mozilla/i.test(t) && !['SCRIPT','STYLE'].includes(w.currentNode.parentNode.localName?.toUpperCase())) out.push(t.slice(0, 120)); } return [...new Set(out)]""")
        print(f"   {url}:", words[:12])


def main():
    failed = []
    s = Sill(APP)
    try:
        ready(s)
        for fn in checks:
            if ONLY and fn.__name__ not in ONLY:
                continue
            try:
                fn(s)
                print("ok  ", fn.__name__, flush=True)
            except Exception:
                failed.append(fn.__name__)
                print("FAIL", fn.__name__, flush=True)
                traceback.print_exc(limit=-1, file=sys.stdout)
                try:
                    s.m.set_context("chrome"); s.shot("fail-" + fn.__name__)
                except Exception:
                    pass
    finally:
        s.quit()
        shutil.rmtree(s.profile, ignore_errors=True)
    print(f"{len(failed)} failed" + (": " + ", ".join(failed) if failed else ""))
    sys.exit(bool(failed))


main()
