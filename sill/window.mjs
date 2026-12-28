// Runs in each browser window: colors, the ledge, workspaces, and the side panel.
const { Sill } = ChromeUtils.importESModule("chrome://sill/content/Sill.sys.mjs");
const { themeVars, PRIVATE_THEME } = ChromeUtils.importESModule("chrome://sill/content/theme.sys.mjs");
const { SessionStore } = ChromeUtils.importESModule("moz-src:///browser/components/sessionstore/SessionStore.sys.mjs");
const { ICONS } = await import("chrome://sill/content/icons.mjs");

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
const openSettings = (at = "") => switchToTabHavingURI("about:sill" + (at ? "#" + at : ""), true, { ignoreFragment: "whenComparingAndReplace" });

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
function menu(at, items) {
  const popup = document.createXULElement("menupopup");
  for (const i of items) {
    if (!i) {
      popup.append(document.createXULElement("menuseparator"));
      continue;
    }
    const m = document.createXULElement("menuitem");
    m.setAttribute("label", i.label);
    if (i.disabled) {
      m.setAttribute("disabled", "true");
    }
    m.addEventListener("command", i.run);
    popup.append(m);
  }
  document.getElementById("mainPopupSet").append(popup);
  popup.addEventListener("popuphidden", () => popup.remove(), { once: true });
  popup.openPopupAtScreen(at.screenX, at.screenY, true);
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

// ---- Side panel: websites and notes ----
const panelBody = el("div", { class: "sill-panel-body" });
const panelTitle = el("h2");
const panel = el("aside", { id: "sill-panel", hidden: true }, el("header", {}, panelTitle, button("close", "Close panel", () => openPanel(null))), panelBody);
document.getElementById("tabbrowser-tabbox").after(panel);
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
  open = id == open ? null : id;
  const p = Sill.data.panels.find(x => x.id == open);
  if (open && open != "notes" && !p) {
    open = null;
  }
  panel.hidden = !open;
  notes.hidden = open != "notes";
  for (const [key, b] of views) {
    b.hidden = key != open;
  }
  if (open == "notes") {
    drawNotes();
  } else if (p) {
    website(p).hidden = false;
  }
  panelTitle.textContent = p?.title ?? "Notes";
  render();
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
      menu(e, [{ label: "Edit…", run: () => edit(w) }, null, { label: "Delete", disabled: all().length < 2, run: () => {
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
      if (tab?.ownerGlobal == window) {
        move(tab, w.id);
      }
    });
    return b;
  });
  const panels = Sill.data.panels.map(p => {
    const b = el("button", { type: "button", title: p.title, class: open == p.id ? "on" : "", onclick: () => openPanel(p.id) }, el("img", { src: "page-icon:" + p.url, alt: "" }));
    b.setAttribute("aria-label", p.title);
    b.addEventListener("contextmenu", e => {
      e.preventDefault();
      menu(e, [{ label: "Open in a tab", run: () => openTrustedLinkIn(p.url, "tab") }, null, { label: "Remove panel", run: () => {
        if (open == p.id) {
          openPanel(null);
        }
        views.get(p.id)?.remove();
        views.delete(p.id);
        Sill.save({ panels: Sill.data.panels.filter(x => x.id != p.id) });
      } }]);
    });
    return b;
  });
  const note = button("note", "Notes", () => openPanel("notes"));
  note.classList.toggle("on", open == "notes");
  ledge.replaceChildren(...tabs, isPrivate ? "" : button("plus", "New workspace", () => edit()), status, ...panels, button("panel", "Add a website panel", addPanel), note, button("brush", "Customize Sill", () => openSettings()));
}

window.addEventListener("keydown", e => {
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
/** For the settings page and the tests. */
window.SillWindow = { switchTo, move, remove, openPanel, openSettings, tabsIn, get active() { return active; } };
