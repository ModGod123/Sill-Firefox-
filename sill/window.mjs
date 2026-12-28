// Runs in each browser window: colors, the ledge, workspaces, and the side panel.
const { Sill } = ChromeUtils.importESModule("chrome://sill/content/Sill.sys.mjs");
const { themeVars, PRIVATE_THEME } = ChromeUtils.importESModule("chrome://sill/content/theme.sys.mjs");
const { SessionStore } = ChromeUtils.importESModule("moz-src:///browser/components/sessionstore/SessionStore.sys.mjs");
const { ContentBlockingAllowList } = ChromeUtils.importESModule("moz-src:///toolkit/components/antitracking/ContentBlockingAllowList.sys.mjs");
const { ICONS } = await import("chrome://sill/content/icons.mjs");
const { LISTS, show, iconOf } = await import("chrome://sill/content/library.mjs");

const root = document.documentElement;
const KEY = "sillWorkspace";
let active = "default";
const isPrivate = PrivateBrowsingUtils.isWindowPrivate(window);
const el = (tag, props = {}, ...kids) => {
  const { class: cls, ...rest } = props;
  const e = Object.assign(document.createElementNS("http://www.w3.org/1999/xhtml", tag), rest);
  if (cls) {
    e.className = cls;
  }
  e.append(...kids.filter(k => k != null));
  return e;
};
const svg = name => {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  for (const d of (ICONS[name] ?? ICONS.layers).split("|")) {
    const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
    p.setAttribute("d", d);
    s.append(p);
  }
  return s;
};
const button = (icon, label, onclick) => {
  const b = el("button", { type: "button", title: label, onclick }, svg(icon));
  b.setAttribute("aria-label", label);
  return b;
};

const all = () => Sill.data.workspaces;
const current = () => all().find(w => w.id == active) ?? all()[0];

// ---- Look ----
const userCss = el("style", { id: "sill-user-css" });
document.head.append(userCss);
/** Styles that would fetch from the internet are dropped. The interface should never call out. */
const safeCss = css => css.replace(/@import[^;]*;?/gi, "").replace(/url\(\s*['"]?\s*(?!data:|chrome:|#)[^)]*\)/gi, "none");

function paint() {
  const ws = current();
  const theme = isPrivate ? PRIVATE_THEME : Sill.theme(ws);
  const vars = themeVars(theme, { tint: isPrivate || Sill.draft ? null : ws?.color || null, reduceMotion: matchMedia("(prefers-reduced-motion)").matches });
  for (const [k, v] of Object.entries(vars)) {
    k == "color-scheme" ? root.style.setProperty(k, v) : root.style.setProperty("--sill" + k.slice(1), v);
  }
  root.style.setProperty("--sill-image", theme.image ? `linear-gradient(color-mix(in srgb, ${theme.desk} ${theme.imageDim}%, transparent) 0 0), url("${theme.image}")` : "none");
  root.toggleAttribute("sill-inset", Services.prefs.getBoolPref("sill.inset", true));
  root.toggleAttribute("sill-ledge", Services.prefs.getBoolPref("sill.ledge", true));
  root.setAttribute("sill-density", theme.density);
  const css = Sill.draftCss ?? (Services.prefs.getBoolPref("sill.css.enabled", false) ? Sill.data.css : "");
  userCss.textContent = safeCss(css);
}

// Paint before the window first shows, then wait for the engine to set up its tabs.
paint();
if (!window.gBrowser) {
  await new Promise(r => window.addEventListener("load", r, { once: true }));
}

// ---- Workspaces ----
const lastTab = new Map();
const home = tab => {
  const id = SessionStore.getCustomTabValue(tab, KEY);
  return all().some(w => w.id == id) ? id : all()[0].id;
};
const tabsIn = id => gBrowser.tabs.filter(t => !t.pinned && !t.closing && t != window.FirefoxViewHandler?.tab && home(t) == id);

/** Show only this workspace's tabs. Pinned tabs stay visible everywhere. */
function arrange() {
  for (const t of gBrowser.tabs) {
    if (t.pinned || t == window.FirefoxViewHandler?.tab) {
      continue;
    }
    home(t) == active ? gBrowser.showTab(t) : gBrowser.hideTab(t, "sill");
  }
}
function switchTo(id) {
  if (isPrivate || id == active || !all().some(w => w.id == id)) {
    return;
  }
  lastTab.set(active, gBrowser.selectedTab);
  active = id;
  SessionStore.setCustomWindowValue(window, KEY, id);
  const mine = tabsIn(id);
  const last = lastTab.get(id);
  const next = mine.includes(last) ? last : mine.sort((a, b) => b.lastAccessed - a.lastAccessed)[0];
  if (next) {
    gBrowser.showTab(next);
    gBrowser.selectedTab = next;
  } else {
    BrowserCommands.openTab();
  }
  arrange();
  render();
}
function move(tab, id) {
  if (tab.pinned) {
    return;
  }
  if (tab.group) {
    gBrowser.ungroupTab(tab);
  }
  SessionStore.setCustomTabValue(tab, KEY, id);
  if (tab.selected) {
    const next = tabsIn(active).find(t => t != tab);
    next ? (gBrowser.selectedTab = next) : BrowserCommands.openTab();
  }
  arrange();
}
function remove(id) {
  const rest = all().filter(w => w.id != id);
  if (!rest.length) {
    return;
  }
  const doomed = tabsIn(id);
  if (active == id) {
    switchTo(rest[0].id);
  }
  gBrowser.removeTabs(doomed);
  Sill.save({ workspaces: rest });
}
const edit = ws => openSettings("workspaces" + (ws ? "/" + ws.id : "/new"));
// Without a section, an open settings tab is shown as it is.
const openSettings = (at = "") => switchToTabHavingURI("about:sill" + (at ? "#" + at : ""), true, { ignoreFragment: at ? "whenComparingAndReplace" : "whenComparing" });

const { tabContainer } = gBrowser;
tabContainer.addEventListener("TabOpen", e => {
  if (!isPrivate && !SessionStore.getCustomTabValue(e.target, KEY)) {
    SessionStore.setCustomTabValue(e.target, KEY, active);
  }
});
// A restored tab only learns its workspace now, after it was opened.
tabContainer.addEventListener("SSTabRestoring", () => arrange());
tabContainer.addEventListener("TabUnpinned", e => SessionStore.setCustomTabValue(e.target, KEY, active));
// Tab search, links from other apps and "switch to tab" can land in another workspace: follow them there.
tabContainer.addEventListener("TabSelect", e => {
  const t = e.target;
  if (!isPrivate && !t.pinned && t != window.FirefoxViewHandler?.tab && home(t) != active) {
    active = home(t);
    SessionStore.setCustomWindowValue(window, KEY, active);
    arrange();
    render();
  }
});

const matchAll = () => gBrowser.browsers.forEach(b => Sill.matchScheme(b));
gBrowser.addTabsProgressListener({
  onLocationChange(browser, progress) {
    if (progress.isTopLevel) {
      Sill.matchScheme(browser);
    }
  },
});
matchAll();

// ---- Menus ----
/** Items are {label, key, run, disabled, checked, items} or null for a line. */
function fill(popup, items) {
  for (const i of items) {
    if (!i) {
      popup.append(document.createXULElement("menuseparator"));
      continue;
    }
    const m = document.createXULElement(i.items ? "menu" : "menuitem");
    m.setAttribute("label", i.label);
    if (i.key) {
      m.setAttribute("acceltext", i.key);
    }
    if (i.disabled) {
      m.setAttribute("disabled", "true");
    }
    if (i.checked !== undefined) {
      m.setAttribute("type", "checkbox");
      m.toggleAttribute("checked", i.checked);
    }
    if (i.items) {
      m.append(fill(document.createXULElement("menupopup"), i.items));
    } else {
      m.addEventListener("command", i.run);
    }
    popup.append(m);
  }
  return popup;
}
function menu(at, items) {
  const popup = fill(document.createXULElement("menupopup"), items);
  popup.id = "sill-popup";
  document.getElementById("mainPopupSet").append(popup);
  popup.addEventListener("popuphidden", e => {
    if (e.target == popup) {
      popup.remove();
      at.removeAttribute?.("open");
    }
  });
  if (at.screenX !== undefined && !at.localName) {
    popup.openPopupAtScreen(at.screenX, at.screenY, true);
  } else {
    at.setAttribute("open", "true");
    popup.openPopup(at, "after_end", 0, 4);
  }
}
const command = id => () => document.getElementById(id).doCommand();
const go = url => () => switchToTabHavingURI(url, true);
const setPref = (name, value) => () => (typeof value == "boolean" ? Services.prefs.setBoolPref(name, value) : Services.prefs.setStringPref(name, value));
function openMenu(button) {
  const inPage = /^(https?|file):/.test(gBrowser.currentURI.spec);
  const zoom = Math.round(ZoomManager.zoom * 100);
  menu(button, [
    { label: "New tab", key: "Ctrl+T", run: () => BrowserCommands.openTab() },
    { label: "New window", key: "Ctrl+N", run: () => OpenBrowserWindow() },
    { label: "New private window", key: "Ctrl+Shift+N", run: () => OpenBrowserWindow({ private: true }) },
    { label: "Reopen closed tab", key: "Ctrl+Shift+T", disabled: !SessionStore.getClosedTabCount(window), run: command("History:UndoCloseTab") },
    null,
    { label: `Zoom (${zoom}%)`, items: [{ label: "Zoom in", key: "Ctrl++", run: () => FullZoom.enlarge() }, { label: "Zoom out", key: "Ctrl+-", run: () => FullZoom.reduce() }, { label: "Reset", key: "Ctrl+0", run: () => FullZoom.reset() }] },
    { label: "Find on page", key: "Ctrl+F", run: () => gLazyFindCommand("onFindCommand") },
    { label: "Print", key: "Ctrl+P", run: command("cmd_print") },
    { label: "Full screen", key: "F11", run: command("View:FullScreen") },
    null,
    { label: "Tools", items: [
      { label: "Translate page", disabled: !inPage, run: () => FullPageTranslationsPanel.open() },
      { label: "Take a screenshot", key: "Ctrl+Shift+S", disabled: !inPage, run: command("Browser:Screenshot") },
      { label: "Picture in picture", key: "Ctrl+Shift+]", disabled: !inPage, run: command("View:PictureInPicture") },
      { label: "Save page as…", key: "Ctrl+S", run: command("Browser:SavePage") },
      { label: "View source", key: "Ctrl+U", run: command("View:PageSource") },
      null,
      { label: "Passwords", run: go("about:logins") },
      { label: "Task manager", key: "Shift+Esc", run: go("about:processes") },
    ] },
    { label: "Extensions", run: go("about:addons") },
    null,
    { label: "Bookmarks", key: "Ctrl+Shift+O", run: go("about:bookmarks") },
    { label: "History", key: "Ctrl+H", run: go("about:history") },
    { label: "Downloads", key: "Ctrl+J", run: go("about:downloads") },
    { label: "Clear browsing data", key: "Ctrl+Shift+Del", run: command("Tools:Sanitize") },
    null,
    { label: "Developer tools", key: "F12", run: () => ChromeUtils.importESModule("resource://devtools/shared/loader/Loader.sys.mjs").require("devtools/client/framework/devtools-browser").gDevToolsBrowser.toggleToolboxCommand(gBrowser, Cu.now()) },
    { label: "Settings", key: "Ctrl+,", run: () => openSettings() },
  ]);
}
/** Right-click any bar. */
const layoutItems = () => {
  const { prefs } = Services;
  const side = prefs.getBoolPref("sidebar.verticalTabs", false);
  const marks = prefs.getStringPref("browser.toolbars.bookmarks.visibility");
  return [
    { label: "Tabs", items: [{ label: "Across the top", checked: !side, run: setPref("sidebar.verticalTabs", false) }, { label: "Down the side", checked: side, run: setPref("sidebar.verticalTabs", true) }] },
    { label: "Bookmarks bar", items: [["always", "Shown"], ["newtab", "On new tabs"], ["never", "Hidden"]].map(([v, label]) => ({ label, checked: marks == v, run: setPref("browser.toolbars.bookmarks.visibility", v) })) },
    { label: "Ledge", checked: prefs.getBoolPref("sill.ledge", true), run: setPref("sill.ledge", !prefs.getBoolPref("sill.ledge", true)) },
    { label: "Sidebar", checked: !panel.hidden, run: () => toggleSidebar() },
    null,
    { label: "Customize toolbar…", run: () => gCustomizeMode.enter() },
    { label: "Layout…", run: () => openSettings("layout") },
    { label: "Themes…", run: () => openSettings("appearance") },
  ];
};
document.getElementById("toolbar-context-menu").addEventListener("popupshowing", e => {
  if (e.target.id != "toolbar-context-menu") {
    return;
  }
  // On a button or tab the engine's own menu is the useful one; on empty bar space, Sill's is.
  const { triggerNode } = e.target;
  if (!triggerNode?.closest?.("toolbarbutton, toolbaritem, .tabbrowser-tab, #PersonalToolbar")) {
    e.preventDefault();
    const at = { screenX: window.mozInnerScreenX + (triggerNode?.getBoundingClientRect().x ?? 0), screenY: window.mozInnerScreenY };
    menu(lastRight ?? at, layoutItems());
  }
});
let lastRight = null;
window.addEventListener("contextmenu", e => (lastRight = { screenX: e.screenX, screenY: e.screenY }), true);

// ---- Toolbar buttons ----
function bookmark() {
  PlacesCommandHook.bookmarkPage();
}
function toggleReader() {
  document.getElementById("View:ReaderView").doCommand();
}
function toggleSplit() {
  gBrowser.selectedTab.splitview ? gBrowser.selectedTab.splitview.unsplitTabs() : BrowserCommands.addTabSplitView();
}
async function blockedCount() {
  try {
    const log = JSON.parse(await gBrowser.selectedBrowser.getContentBlockingLog());
    const { STATE_BLOCKED_TRACKING_CONTENT: a, STATE_COOKIES_BLOCKED_TRACKER: b, STATE_BLOCKED_FINGERPRINTING_CONTENT: c, STATE_BLOCKED_CRYPTOMINING_CONTENT: d, STATE_BLOCKED_SOCIALTRACKING_CONTENT: f, STATE_COOKIES_BLOCKED_SOCIALTRACKER: g } = Ci.nsIWebProgressListener;
    return Object.values(log).filter(entries => entries.some(([state, blocked]) => blocked && state & (a | b | c | d | f | g))).length;
  } catch {
    return 0;
  }
}
async function openShield(anchor) {
  const browser = gBrowser.selectedBrowser;
  const can = /^https?:/.test(browser.currentURI.spec) && ContentBlockingAllowList.canHandle(browser);
  const on = can && !ContentBlockingAllowList.includes(browser);
  const n = can ? await blockedCount() : 0;
  const box = el("div", { class: "sill-card" }, el("h3", { textContent: can ? browser.currentURI.host : "Tracker protection" }));
  if (can) {
    const t = el("input", { type: "checkbox", id: "sill-protect", class: "sill-switch", checked: on, onchange: () => {
      t.checked ? ContentBlockingAllowList.remove(browser) : ContentBlockingAllowList.add(browser);
      pop.hidePopup();
      BrowserCommands.reload();
    } });
    box.append(el("label", { htmlFor: "sill-protect" }, el("span", {}, "Tracker protection", el("small", { textContent: on ? `${n} tracker${n == 1 ? "" : "s"} blocked on this page` : "Off for this site" })), t),
      el("p", { textContent: "If something on this page is broken, try turning protection off for this site." }));
  } else {
    box.append(el("p", { textContent: "Nothing is tracked on this page." }));
  }
  box.append(el("button", { type: "button", textContent: "Protection settings", onclick: () => {
    pop.hidePopup();
    openSettings("privacy");
  } }));
  const pop = document.createXULElement("panel");
  pop.id = "sill-card-panel";
  pop.append(box);
  pop.addEventListener("popuphidden", e => e.target == pop && pop.remove());
  document.getElementById("mainPopupSet").append(pop);
  pop.openPopup(anchor, "after_end", 0, 4);
}
/** Keep the buttons and the address in step with the page. */
const NAMES = { "about:sill": "Sill settings", "about:bookmarks": "Sill bookmarks", "about:history": "Sill history", "about:downloads": "Sill downloads", "about:addons": "Sill extensions", "about:preferences": "Engine settings", "about:logins": "Sill passwords", "about:processes": "Sill task manager" };
const address = el("div", { id: "sill-address" });
gURLBar.querySelector(".urlbar-input-container")?.append(address);
const star = document.getElementById("star-button");
const readerButton = document.getElementById("reader-mode-button");
let counting = 0;
function sync() {
  const by = id => document.getElementById(id);
  const browser = gBrowser.selectedBrowser;
  const web = /^https?:/.test(browser.currentURI.spec);
  by("sill-bookmark")?.toggleAttribute("on", star.hasAttribute("starred"));
  by("sill-bookmark")?.toggleAttribute("disabled", !web);
  const off = web && ContentBlockingAllowList.canHandle(browser) && ContentBlockingAllowList.includes(browser);
  by("sill-shield")?.toggleAttribute("off", off);
  by("sill-shield")?.toggleAttribute("disabled", !web);
  by("sill-reader")?.toggleAttribute("disabled", readerButton.hidden);
  by("sill-reader")?.toggleAttribute("on", readerButton.hasAttribute("readeractive"));
  by("sill-split")?.toggleAttribute("on", !!gBrowser.selectedTab.splitview);
  by("sill-sidebar")?.toggleAttribute("on", !panel.hidden);
  const name = NAMES[browser.currentURI.spec.replace(/[#?].*/, "")];
  address.textContent = name ?? "";
  root.toggleAttribute("sill-named", !!name);
  clearTimeout(counting);
  counting = setTimeout(async () => {
    const n = web && !off ? await blockedCount() : 0;
    const b = by("sill-shield");
    n ? b?.setAttribute("sill-count", n > 99 ? "99+" : n) : b?.removeAttribute("sill-count");
  }, 500);
}
for (const node of [star, readerButton]) {
  new MutationObserver(sync).observe(node, { attributes: true, attributeFilter: ["starred", "hidden", "readeractive"] });
}
gBrowser.addProgressListener({ onLocationChange: sync, onContentBlockingEvent: sync, QueryInterface: ChromeUtils.generateQI(["nsIWebProgressListener", "nsISupportsWeakReference"]) });
for (const e of ["TabSelect", "TabSplitViewActivate", "TabSplitViewDeactivate", "SplitViewCreated", "SplitViewRemoved"]) {
  window.addEventListener(e, sync);
}

const tabMenu = document.getElementById("tabContextMenu");
const moveMenu = document.createXULElement("menu");
moveMenu.id = "sill-move-tab";
moveMenu.setAttribute("label", "Move to Workspace");
const movePopup = document.createXULElement("menupopup");
moveMenu.append(movePopup);
tabMenu.append(moveMenu);
tabMenu.addEventListener("popupshowing", e => {
  if (e.target != tabMenu) {
    return;
  }
  const tab = window.TabContextMenu.contextTab;
  moveMenu.hidden = isPrivate || all().length < 2 || tab?.pinned;
  movePopup.replaceChildren(...all().filter(w => w.id != home(tab)).map(w => {
    const m = document.createXULElement("menuitem");
    m.setAttribute("label", w.name);
    m.addEventListener("command", () => (tab.multiselected ? gBrowser.selectedTabs : [tab]).forEach(t => move(t, w.id)));
    return m;
  }));
});

// ---- Sidebar: library, notes and websites ----
const tabsRow = el("div", { class: "sill-side-tabs" });
const search = el("input", { type: "search", class: "sill-search" });
const listBox = el("div", { class: "sill-list" });
const panelBody = el("div", { class: "sill-panel-body" }, listBox);
const panelTitle = el("h2");
const asPage = el("button", { type: "button", class: "link", textContent: "Open as page", onclick: () => switchToTabHavingURI("about:" + open, true) });
const resizer = el("div", { class: "sill-resizer" });
const panel = el("aside", { id: "sill-panel", hidden: true }, tabsRow, el("header", {}, panelTitle, asPage, button("close", "Close sidebar", () => openPanel(null))), search, panelBody, resizer);
panel.setAttribute("aria-label", "Sidebar");
document.getElementById("tabbrowser-tabbox").after(panel);
resizer.addEventListener("pointerdown", e => {
  resizer.setPointerCapture(e.pointerId);
  const from = panel.clientWidth;
  const way = Services.prefs.getBoolPref("sill.sidebar.left", false) ? 1 : -1;
  const move = m => (panel.style.width = Math.max(240, Math.min(720, from + way * (m.clientX - e.clientX))) + "px");
  resizer.addEventListener("pointermove", move);
  resizer.addEventListener("pointerup", () => {
    resizer.removeEventListener("pointermove", move);
    Services.prefs.setIntPref("sill.sidebar.width", panel.clientWidth);
  }, { once: true });
});
let live = null;
search.addEventListener("input", () => live?.search(search.value));
const views = new Map();
let open = null;
function website(p) {
  let b = views.get(p.id);
  if (!b) {
    b = document.createXULElement("browser");
    for (const [k, v] of Object.entries({ type: "content", remote: "true", maychangeremoteness: "true", messagemanagergroup: "browsers", context: "contentAreaContextMenu", tooltip: "aHTMLTooltip", autocompletepopup: "PopupAutoComplete", usercontextid: "0" })) {
      b.setAttribute(k, v);
    }
    panelBody.append(b);
    b.fixupAndLoadURIString(p.url, { triggeringPrincipal: Services.scriptSecurityManager.createNullPrincipal({}) });
    views.set(p.id, b);
  }
  return b;
}
const notes = el("div", { class: "sill-notes" });
panelBody.append(notes);
function drawNotes() {
  const list = Sill.data.notes;
  const save = () => Sill.save({ notes: list });
  notes.replaceChildren(
    button("plus", "New note", () => {
      const { spec } = gBrowser.currentURI;
      list.unshift({ id: Sill.uuid(), text: "", url: /^https?:/.test(spec) ? spec : "", at: Date.now() });
      save();
      drawNotes();
      notes.querySelector("textarea")?.focus();
    }),
    ...list.map(n => {
      const t = el("textarea", { value: n.text, placeholder: "Write a note", rows: 5 });
      t.setAttribute("aria-label", "Note");
      t.addEventListener("input", () => {
        n.text = t.value;
        n.at = Date.now();
        save();
      });
      return el("div", { class: "sill-note" }, t, el("footer", {},
        n.url ? el("button", { type: "button", class: "link", title: n.url, textContent: new URL(n.url).hostname, onclick: () => openTrustedLinkIn(n.url, "tab") }) : null,
        button("trash", "Delete note", () => {
          if (!n.text || Services.prompt.confirm(window, "Delete this note?", "This can’t be undone.")) {
            list.splice(list.indexOf(n), 1);
            save();
            drawNotes();
          }
        })));
    }));
}
function openPanel(id) {
  open = id;
  const p = Sill.data.panels.find(x => x.id == id);
  const kind = LISTS[id];
  if (id && id != "notes" && !p && !kind) {
    open = null;
  }
  live?.stop();
  live = null;
  panel.hidden = !open;
  if (open) {
    Services.prefs.setStringPref("sill.sidebar.last", open);
  }
  notes.hidden = open != "notes";
  listBox.hidden = search.hidden = asPage.hidden = !kind;
  for (const [key, b] of views) {
    b.hidden = key != open;
  }
  if (open == "notes") {
    drawNotes();
  } else if (p) {
    website(p).hidden = false;
  } else if (kind) {
    search.value = "";
    search.placeholder = kind.hint;
    search.setAttribute("aria-label", kind.hint);
    listBox.replaceChildren();
    live = show(open, listBox, { win: window, isPrivate });
  }
  panelTitle.textContent = p?.title ?? kind?.label ?? "Notes";
  render();
}
function toggleSidebar() {
  openPanel(open ? null : Services.prefs.getStringPref("sill.sidebar.last", "bookmarks"));
  if (!open && !panel.hidden) {
    openPanel("bookmarks");
  }
}
function drawSideTabs() {
  const tab = (id, icon, label) => {
    const b = el("button", { type: "button", title: label, class: "ib" + (open == id ? " on" : ""), onclick: () => openPanel(id) }, iconOf(document, icon, 17));
    b.setAttribute("aria-label", label);
    b.setAttribute("aria-pressed", open == id);
    return b;
  };
  tabsRow.replaceChildren(...Object.entries(LISTS).map(([id, l]) => tab(id, l.icon, l.label)), tab("notes", "note", "Notes"),
    ...Sill.data.panels.map(p => {
      const b = tab(p.id, "page-icon:" + p.url, p.title);
      b.addEventListener("contextmenu", e => {
        e.preventDefault();
        menu({ screenX: e.screenX, screenY: e.screenY }, [{ label: "Open in a tab", run: () => openTrustedLinkIn(p.url, "tab") }, null, { label: "Remove from sidebar", run: () => {
          if (open == p.id) {
            openPanel("notes");
          }
          views.get(p.id)?.remove();
          views.delete(p.id);
          Sill.save({ panels: Sill.data.panels.filter(x => x.id != p.id) });
        } }]);
      });
      return b;
    }), button("plus", "Add a website", addPanel));
  tabsRow.lastChild.className = "ib";
}
function addPanel() {
  const { spec } = gBrowser.currentURI;
  const input = { value: /^https?:/.test(spec) ? spec : "https://" };
  if (!Services.prompt.prompt(window, "Add a website panel", "Keep a site, such as a chat or music player, open beside your tabs.", input, null, {})) {
    return;
  }
  let uri;
  try {
    uri = Services.uriFixup.getFixupURIInfo(input.value.trim(), 0).fixedURI ?? Services.io.newURI(input.value.trim());
  } catch {}
  if (!uri?.schemeIs("https") && !uri?.schemeIs("http")) {
    Services.prompt.alert(window, "That isn’t a web address", "Enter an address such as https://example.com.");
    return;
  }
  const id = Sill.uuid();
  Sill.save({ panels: [...Sill.data.panels, { id, url: uri.spec, title: uri.host.replace(/^www\./, "") }] });
  openPanel(id);
}

// ---- The ledge ----
const status = el("span", { class: "sill-status" });
const ledge = el("div", { id: "sill-ledge" });
document.body.append(ledge);
const statusLabel = document.getElementById("statuspanel-label");
new MutationObserver(() => {
  const on = !document.getElementById("statuspanel").hasAttribute("inactive");
  status.textContent = on ? statusLabel.getAttribute("value") ?? statusLabel.textContent : "";
}).observe(document.getElementById("statuspanel"), { attributes: true, subtree: true, childList: true, characterData: true });

function render() {
  paint();
  const tabs = isPrivate ? [el("strong", { textContent: "Private" })] : all().map(w => {
    const on = w.id == active;
    const b = button(w.icon, w.name, () => switchTo(w.id));
    b.className = "sill-ws" + (on ? " on" : "");
    b.dataset.ws = w.id;
    b.style.setProperty("--ws", w.color || "var(--sill-accent)");
    b.setAttribute("aria-pressed", on);
    if (on) {
      b.append(el("span", { textContent: w.name }));
    }
    b.addEventListener("contextmenu", e => {
      e.preventDefault();
      menu({ screenX: e.screenX, screenY: e.screenY }, [{ label: "Edit…", run: () => edit(w) }, null, { label: "Delete", disabled: all().length < 2, run: () => {
        if (Services.prompt.confirm(window, `Delete ${w.name}?`, "Its tabs in this window will be closed.")) {
          remove(w.id);
        }
      } }]);
    });
    b.addEventListener("dragover", e => {
      if (e.dataTransfer.types.includes("application/x-moz-tabbrowser-tab")) {
        e.preventDefault();
        b.classList.add("over");
      }
    });
    b.addEventListener("dragleave", () => b.classList.remove("over"));
    b.addEventListener("drop", e => {
      e.preventDefault();
      b.classList.remove("over");
      const tab = e.dataTransfer.mozGetDataAt("application/x-moz-tabbrowser-tab", 0);
      if (tab?.ownerDocument.defaultView == window) {
        move(tab, w.id);
      }
    });
    return b;
  });
  ledge.replaceChildren(...tabs, isPrivate ? "" : button("plus", "New workspace", () => edit()), status);
  panel.style.width = Services.prefs.getIntPref("sill.sidebar.width", 320) + "px";
  panel.toggleAttribute("sill-left", Services.prefs.getBoolPref("sill.sidebar.left", false));
  drawSideTabs();
  sync();
}
ledge.addEventListener("contextmenu", e => {
  if (!e.target.closest(".sill-ws")) {
    e.preventDefault();
    menu({ screenX: e.screenX, screenY: e.screenY }, layoutItems());
  }
});

/** Same keys as the Chromium version, where Firefox uses others. */
const KEYS = {
  "b": toggleSidebar, "h": go("about:history"), "j": go("about:downloads"), ",": () => openSettings(),
  "shift+o": go("about:bookmarks"), "shift+n": () => OpenBrowserWindow({ private: true }),
};
window.addEventListener("keydown", e => {
  const key = e.ctrlKey && !e.altKey && !e.metaKey && KEYS[(e.shiftKey ? "shift+" : "") + e.key.toLowerCase()];
  if (key) {
    e.preventDefault();
    e.stopPropagation();
    key();
    return;
  }
  if (!e.ctrlKey || !e.altKey || isPrivate) {
    return;
  }
  const list = all();
  const i = list.findIndex(w => w.id == active);
  const to = /^Digit[1-9]$/.test(e.code) ? list[+e.code[5] - 1] : e.key == "ArrowDown" ? list[(i + 1) % list.length] : e.key == "ArrowUp" ? list[(i - 1 + list.length) % list.length] : null;
  if (to) {
    e.preventDefault();
    e.stopPropagation();
    switchTo(to.id);
  } else if (e.shiftKey && e.code == "KeyC") {
    // The way out if custom CSS hides the interface.
    e.preventDefault();
    Services.prefs.setBoolPref("sill.css.enabled", false);
  }
}, true);

if (!isPrivate && Services.prefs.getIntPref("sill.toolbar", 0) < 1) {
  Sill.placeButtons();
}
Sill.listen(window, () => {
  if (!all().some(w => w.id == active)) {
    active = all()[0].id;
    arrange();
  }
  matchAll();
  render();
});
render();
await SessionStore.promiseInitialized;
if (!isPrivate) {
  const saved = SessionStore.getCustomWindowValue(window, KEY);
  const selected = gBrowser.selectedTab;
  active = selected && !selected.pinned && SessionStore.getCustomTabValue(selected, KEY) ? home(selected) : all().some(w => w.id == saved) ? saved : all()[0].id;
  arrange();
  render();
}
// The engine's own ways into these pages lead to Sill's.
PlacesCommandHook.showPlacesOrganizer = item => go(/^(History|UnfiledBookmarks)/.test(item) && item.startsWith("History") ? "about:history" : "about:bookmarks")();
BrowserCommands.downloadsUI = go("about:downloads");
const enginePreferences = window.openPreferences;
const PANES = { paneGeneral: "general", panePrivacy: "privacy", paneSearch: "search", paneHome: "general" };
window.openPreferences = (pane, extra) => (!pane || PANES[pane] ? openSettings(PANES[pane] ?? "") : enginePreferences(pane, extra));

/** For the toolbar buttons, the settings page and the tests. */
window.SillWindow = { bookmark, openShield, toggleReader, toggleSplit, toggleSidebar, openMenu, enginePreferences, switchTo, move, remove, openPanel, openSettings, tabsIn, get active() { return active; } };
