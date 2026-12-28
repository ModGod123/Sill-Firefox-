const { Sill } = ChromeUtils.importESModule("chrome://sill/content/Sill.sys.mjs");
const { THEMES, FONTS, themeVars, cleanTheme, contrast } = ChromeUtils.importESModule("chrome://sill/content/theme.sys.mjs");
import { ICONS, WORKSPACE_ICONS } from "./icons.mjs";

const { prefs } = Services;
const chromeWindow = window.browsingContext.topChromeWindow;
const main = document.querySelector("main");
const el = (tag, props = {}, ...kids) => {
  const { attrs = {}, class: cls, ...rest } = props;
  const e = Object.assign(document.createElement(tag), rest);
  if (cls) {
    e.className = cls;
  }
  for (const [k, v] of Object.entries(attrs)) {
    e.setAttribute(k, v);
  }
  e.append(...kids.filter(k => k != null));
  return e;
};
const icon = name => {
  const NS = "http://www.w3.org/2000/svg";
  const s = document.createElementNS(NS, "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  for (const d of (ICONS[name] ?? ICONS.layers).split("|")) {
    s.appendChild(document.createElementNS(NS, "path")).setAttribute("d", d);
  }
  return s;
};
const btn = (text, onclick, cls = "") => el("button", { type: "button", textContent: text, onclick, class: cls });
const row = (title, note, control) => el("div", { class: "row" }, el("label", {}, title, note ? el("small", { textContent: note }) : null), name(control, title));
const name = (control, title) => (control.setAttribute("aria-label", title), control);
const choose = (value, options, set) => {
  const s = el("select", { onchange: () => set(s.value) }, ...options.map(([v, t]) => el("option", { value: v, textContent: t })));
  s.value = value;
  return s;
};
const toggle = (key, after) => {
  const c = el("input", { type: "checkbox", checked: prefs.getBoolPref(key), onchange: () => {
    prefs.setBoolPref(key, c.checked);
    after?.();
  } });
  return c;
};
/** A switch for a setting of the engine. `flip` shows the opposite of what's stored. */
const pref = (title, note, name_, { flip = false, on = true, off = false } = {}) => {
  const get = () => {
    const type = prefs.getPrefType(name_);
    return type == prefs.PREF_BOOL ? prefs.getBoolPref(name_) : type == prefs.PREF_INT ? prefs.getIntPref(name_) : type == prefs.PREF_STRING ? prefs.getStringPref(name_) : off;
  };
  const c = el("input", { type: "checkbox", checked: (get() === on) != flip, onchange: () => {
    const v = c.checked != flip ? on : off;
    typeof v == "boolean" ? prefs.setBoolPref(name_, v) : typeof v == "number" ? prefs.setIntPref(name_, v) : prefs.setStringPref(name_, v);
  } });
  return row(title, note, c);
};
const intChoice = (title, note, name_, options, fallback = 0) => row(title, note, choose(String(prefs.getIntPref(name_, fallback)), options.map(([v, t]) => [String(v), t]), v => prefs.setIntPref(name_, +v)));
const open = (title, note, url, label = "Open") => row(title, note, btn(label, () => (typeof url == "function" ? url() : chromeWindow.switchToTabHavingURI(url, true))));
const engine = pane => () => chromeWindow.SillWindow.enginePreferences(pane);
const heading = (title, text) => [el("h2", { textContent: title }), ...(text ? [el("p", { textContent: text })] : [])];
const sub = text => el("h3", { textContent: text });
const ask = (title, text) => Services.prompt.confirm(chromeWindow, title, text);

function paint() {
  for (const [k, v] of Object.entries(themeVars(Sill.theme()))) {
    document.documentElement.style.setProperty(k, v);
  }
}

async function pickFile(mode, title, ext, defaultName) {
  const { nsIFilePicker } = Ci;
  const fp = Cc["@mozilla.org/filepicker;1"].createInstance(nsIFilePicker);
  fp.init(window.browsingContext, title, mode == "save" ? nsIFilePicker.modeSave : nsIFilePicker.modeOpen);
  ext == "image" ? fp.appendFilters(nsIFilePicker.filterImages) : fp.appendFilter("Sill theme", "*.json");
  if (defaultName) {
    fp.defaultString = defaultName;
  }
  const result = await new Promise(r => fp.open(r));
  return result == nsIFilePicker.returnCancel ? null : fp.file.path;
}

// ---- Appearance ----
let draft = null;
const setDraft = t => {
  draft = t;
  Sill.draft = t;
  Sill.changed();
};
function appearance() {
  const now = draft ?? Sill.theme();
  const list = el("div", { class: "themes" }, ...Sill.themes.map(t => {
    const b = el("button", { type: "button", onclick: () => {
      setDraft(null);
      Sill.useTheme(t);
      show();
    }, attrs: { "aria-pressed": !draft && Sill.theme().id == t.id } });
    const line = c => Object.assign(el("u"), { style: `background:${c}` });
    b.append(el("i", { style: `background:${t.desk}` }, el("b", { style: `background:${t.surface}` }, line(t.accent), line(t.text2))), el("span", { textContent: t.name }));
    return b;
  }));
  const edit = (key, value) => {
    const from = draft ?? { ...Sill.theme() };
    setDraft({ ...from, [key]: value, ...(from.id && THEMES.some(t => t.id == from.id) ? { id: "", builtin: false, name: "My " + from.name } : {}) });
    actions();
  };
  const color = (key, title) => {
    const i = el("input", { type: "color", value: now[key], oninput: () => edit(key, i.value) });
    return row(title, "", i);
  };
  const range = (key, title, min, max, unit = "", step = 1, note = "") => {
    const out = el("output", { textContent: now[key] + unit });
    const i = el("input", { type: "range", min, max, step, value: now[key], oninput: () => {
      out.textContent = i.value + unit;
      edit(key, +i.value);
    } });
    name(i, title);
    return el("div", { class: "row" }, el("label", {}, title, note ? el("small", { textContent: note }) : null), el("span", {}, i, out));
  };
  const bar = el("div", { class: "bar" });
  const actions = () => {
    const warn = draft && contrast(draft.text, draft.surface) < 4.5 ? el("span", { class: "error", textContent: "This text is hard to read on this page color." }) : null;
    bar.replaceChildren(...(draft ? [
      name(el("input", { value: draft.name, maxLength: 60, oninput: e => (draft.name = e.target.value) }), "Theme name"),
      btn("Save theme", () => {
        const t = Sill.saveTheme({ ...draft, name: draft.name.trim() || "My theme" });
        setDraft(null);
        Sill.useTheme(t);
        show();
      }, "main"),
      btn("Discard changes", () => {
        setDraft(null);
        show();
      }),
      ...(warn ? [warn] : []),
    ] : [
      btn("Export theme…", async () => {
        const t = Sill.theme();
        const path = await pickFile("save", "Export theme", "json", `${t.name}.json`);
        if (path) {
          await IOUtils.writeUTF8(path, JSON.stringify(cleanTheme(t), null, 2));
        }
      }),
      btn("Import theme…", async () => {
        const path = await pickFile("open", "Import theme", "json");
        if (!path) {
          return;
        }
        try {
          const t = JSON.parse(await IOUtils.readUTF8(path));
          if (!t || typeof t.desk != "string") {
            throw new Error("not a theme");
          }
          Sill.useTheme(Sill.saveTheme({ ...t, id: "" }));
          show();
        } catch {
          Services.prompt.alert(chromeWindow, "That file isn’t a Sill theme", "Choose a .json file exported from Sill.");
        }
      }),
      ...(Sill.data.themes.some(t => t.id == Sill.theme().id) ? [btn("Delete theme", () => {
        if (ask(`Delete ${Sill.theme().name}?`, "This can’t be undone.")) {
          Sill.deleteTheme(Sill.theme().id);
          show();
        }
      })] : []),
    ]));
  };
  actions();
  return [
    el("h2", { textContent: "Appearance" }), el("p", { textContent: "Pick a theme, or change any part of one to make your own. Changes show right away and are kept when you save." }),
    row("Mode", "Automatic follows Windows.", choose(prefs.getStringPref("sill.mode"), [["auto", "Automatic"], ["light", "Light"], ["dark", "Dark"]], v => {
      setDraft(null);
      prefs.setStringPref("sill.mode", v);
      setTimeout(show, 100);
    })),
    el("h3", { textContent: "Themes" }), list, bar,
    el("h3", { textContent: "Colors" }), color("desk", "Window background"), color("surface", "Pages, menus and panels"), color("accent", "Accent"), color("text", "Text"), color("text2", "Secondary text"), color("border", "Borders"),
    el("h3", { textContent: "Shape and size" }), range("radius", "Corner rounding", 0, 28, " px"), range("spacing", "Space around the page", 0, 20, " px"), range("shadow", "Shadow", 0, 100, "%"), range("borderWidth", "Border thickness", 0, 3, " px"), range("transparency", "Window transparency", 0, 80, "%", 1, "Shows the Windows 11 backdrop where the system provides one."),
    row("Density", "", choose(now.density, [["compact", "Compact"], ["regular", "Regular"], ["roomy", "Roomy"]], v => edit("density", v))),
    el("h3", { textContent: "Text" }), row("Interface font", "", choose(now.font, FONTS.map(f => [f, f == "System" ? "Windows default" : f]), v => edit("font", v))), range("fontSize", "Interface text size", 11, 18, " px"),
    el("h3", { textContent: "Background picture" }),
    el("div", { class: "bar" }, btn(now.image ? "Change picture…" : "Choose picture…", async () => {
      const path = await pickFile("open", "Choose a background picture", "image");
      if (!path) {
        return;
      }
      const bytes = await IOUtils.read(path);
      const type = { png: "png", jpg: "jpeg", jpeg: "jpeg", webp: "webp", gif: "gif" }[path.split(".").pop().toLowerCase()];
      if (!type || bytes.length > 8e6) {
        Services.prompt.alert(chromeWindow, "That picture can’t be used", "Choose a PNG, JPEG, WebP or GIF smaller than 8 MB.");
        return;
      }
      edit("image", `data:image/${type};base64,${bytes.toBase64()}`);
      show();
    }), now.image ? btn("Remove picture", () => {
      edit("image", "");
      show();
    }) : null),
    ...(now.image ? [range("imageDim", "Dim the picture", 0, 90, "%")] : []),
  ];
}

// ---- Layout ----
function layout() {
  return [
    el("h2", { textContent: "Layout" }), el("p", { textContent: "Choose where things sit. To move individual buttons, open the toolbar editor." }),
    row("Tabs", "Beside the page works well when you keep many open.", choose(prefs.getBoolPref("sidebar.verticalTabs", false) ? "side" : "top", [["top", "Across the top"], ["side", "Beside the page"]], v => prefs.setBoolPref("sidebar.verticalTabs", v == "side"))),
    row("Side for tabs", "When tabs are beside the page.", choose(prefs.getBoolPref("sidebar.position_start", true) ? "left" : "right", [["left", "Left"], ["right", "Right"]], v => prefs.setBoolPref("sidebar.position_start", v == "left"))),
    row("Sidebar", "Bookmarks, history, downloads, notes and websites. Ctrl+B opens it.", choose(prefs.getBoolPref("sill.sidebar.left", false) ? "left" : "right", [["left", "On the left"], ["right", "On the right"]], v => prefs.setBoolPref("sill.sidebar.left", v == "left"))),
    row("Bookmarks bar", "", choose(prefs.getStringPref("browser.toolbars.bookmarks.visibility"), [["always", "Always"], ["newtab", "Only on new tabs"], ["never", "Never"]], v => prefs.setStringPref("browser.toolbars.bookmarks.visibility", v))),
    row("Ledge", "The strip along the bottom with workspaces, panels and notes.", toggle("sill.ledge")),
    row("Rest the page on the background", "Rounds the page and leaves a margin around it.", toggle("sill.inset")),
    el("div", { class: "bar" }, btn("Edit toolbar buttons…", () => chromeWindow.gCustomizeMode.enter()), btn("Reset layout", () => {
      if (ask("Reset the layout?", "Tabs, bars and buttons go back to how Sill came. Bookmarks, tabs and themes stay.")) {
        for (const p of ["sidebar.verticalTabs", "sidebar.position_start", "browser.toolbars.bookmarks.visibility", "sill.ledge", "sill.inset", "sill.sidebar.left", "sill.sidebar.width"]) {
          prefs.clearUserPref(p);
        }
        ChromeUtils.importESModule("moz-src:///browser/components/customizableui/CustomizableUI.sys.mjs").CustomizableUI.reset();
        Sill.placeButtons();
        show();
      }
    })),
  ];
}

// ---- Workspaces ----
function workspaces(id) {
  const all = Sill.data.workspaces;
  const found = all.find(w => w.id == id);
  if (id != "new" && !found) {
    return [
      el("h2", { textContent: "Workspaces" }), el("p", { textContent: "Each workspace keeps its own tabs. Switch from the ledge, or with Ctrl+Alt and a number." }),
      ...all.map((w, i) => el("div", { class: "row" }, el("span", { class: "name" }, icon(w.icon), w.name), el("span", {},
        name(Object.assign(btn("Up", () => {
          Sill.save({ workspaces: all.with(i, all[i - 1]).with(i - 1, w) });
          show();
        }), { disabled: !i }), `Move ${w.name} up`), " ",
        name(btn("Edit", () => (location.hash = "workspaces/" + w.id)), `Edit ${w.name}`)))),
      el("div", { class: "bar" }, btn("New workspace", () => (location.hash = "workspaces/new"), "main")),
    ];
  }
  const w = found ? { ...found } : { id: Sill.uuid(), name: "", icon: "briefcase", color: "" };
  const input = name(el("input", { value: w.name, maxLength: 40, placeholder: "Work, School, Travel" }), "Name");
  const error = el("span", { class: "error", attrs: { role: "alert" } });
  const picks = el("div", { class: "icons" }, ...WORKSPACE_ICONS.map(i => {
    const b = el("button", { type: "button", onclick: () => {
      w.icon = i;
      picks.querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", x == b));
    }, attrs: { "aria-label": i, "aria-pressed": w.icon == i } }, icon(i));
    return b;
  }));
  const hue = el("input", { type: "color", value: w.color || Sill.theme().accent, oninput: () => {
    w.color = hue.value;
    own.checked = true;
  } });
  const own = el("input", { type: "checkbox", checked: !!w.color, onchange: () => (w.color = own.checked ? hue.value : "") });
  const themes = kind => choose(w[kind] ?? "", [["", "Same as everywhere"], ...Sill.themes.filter(t => t.base == kind).map(t => [t.id, t.name])], v => (w[kind] = v || undefined));
  const go = () => {
    w.name = input.value.trim();
    if (!w.name) {
      error.textContent = "Give the workspace a name.";
      input.focus();
      return;
    }
    Sill.save({ workspaces: found ? all.map(x => (x.id == w.id ? w : x)) : [...all, w] });
    location.hash = "workspaces";
    if (!found) {
      chromeWindow.SillWindow.switchTo(w.id);
    }
  };
  input.addEventListener("keydown", e => e.key == "Enter" && go());
  setTimeout(() => input.focus());
  return [
    el("h2", { textContent: found ? "Edit workspace" : "New workspace" }), el("p", { textContent: "Give it an icon and color so it’s easy to spot on the ledge." }),
    row("Name", "", input), el("h3", { textContent: "Icon" }), picks, el("h3", { textContent: "Look" }),
    row("Use its own color", "Tints the interface while this workspace is open.", own), row("Color", "", hue), row("Light theme", "", themes("light")), row("Dark theme", "", themes("dark")),
    el("div", { class: "bar" }, btn(found ? "Save workspace" : "Create workspace", go, "main"), btn("Cancel", () => (location.hash = "workspaces")), error),
  ];
}

// ---- Custom CSS ----
function css() {
  const box = name(el("textarea", { class: "code", spellcheck: false, value: Sill.draftCss ?? Sill.data.css, placeholder: "#nav-bar { padding: 4px; }" }), "CSS");
  let timer;
  box.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      Sill.draftCss = box.value;
      Sill.changed();
    }, 300);
  });
  const end = () => {
    clearTimeout(timer);
    Sill.draftCss = null;
  };
  return [
    el("h2", { textContent: "Custom CSS" }), el("p", { textContent: "Restyle the browser’s own interface. It never affects websites, and it can’t load anything from the internet. If the interface disappears, press Ctrl+Alt+Shift+C to turn it off." }),
    row("Use my CSS", "", toggle("sill.css.enabled")), el("h3", { textContent: "Your CSS" }), box,
    el("div", { class: "bar" }, btn("Save CSS", () => {
      end();
      prefs.setBoolPref("sill.css.enabled", true);
      Sill.save({ css: box.value });
      show();
    }, "main"), btn("Undo unsaved changes", () => {
      end();
      Sill.changed();
      show();
    })),
  ];
}

// ---- The rest: Sill's own pages for the engine's settings ----
const { SearchService } = ChromeUtils.importESModule("moz-src:///toolkit/components/search/SearchService.sys.mjs");
const { ShellService } = ChromeUtils.importESModule("moz-src:///browser/components/shell/ShellService.sys.mjs");
const { Downloads } = ChromeUtils.importESModule("resource://gre/modules/Downloads.sys.mjs");
const { BookmarkHTMLUtils } = ChromeUtils.importESModule("resource://gre/modules/BookmarkHTMLUtils.sys.mjs");

function general() {
  const isDefault = ShellService.isDefaultBrowser(false, false);
  const own = prefs.getStringPref("browser.startup.homepage", "about:home");
  const home = el("input", { type: "text", value: own == "about:home" ? "" : own, placeholder: "New tab page", onchange: () => {
    const v = home.value.trim();
    let url = "";
    try {
      url = v && Services.uriFixup.getFixupURIInfo(v, 0).preferredURI.spec;
    } catch {}
    if (v && !/^(https?|about|file):/.test(url)) {
      Services.prompt.alert(chromeWindow, "That isn’t a web address", "Enter an address such as https://example.com, or leave it empty for the new tab page.");
      home.value = own == "about:home" ? "" : own;
      return;
    }
    url ? prefs.setStringPref("browser.startup.homepage", url) : prefs.clearUserPref("browser.startup.homepage");
  } });
  return [
    ...heading("General"),
    sub("Startup"), intChoice("When Sill opens", "", "browser.startup.page", [[3, "Bring back my tabs"], [1, "Open my home page"], [0, "Show a blank page"]]), row("Home page", "Leave it empty for the new tab page.", home),
    sub("Default browser"), open(isDefault ? "Sill is your default browser" : "Sill isn’t your default browser", "Windows asks you to confirm this in its own settings.", () => ShellService.setDefaultBrowser(false), "Open Windows settings"),
    sub("Closing"), pref("Ask before closing a window with several tabs", "", "browser.tabs.warnOnClose"),
    sub("Languages"), open("Page languages, spelling and translation", "", engine("paneLanguages")),
  ];
}
function tabs() {
  return [
    ...heading("Tabs"),
    pref("Open new windows as tabs", "", "browser.link.open_newwindow", { on: 3, off: 2 }), pref("Switch to links opened in the background", "Applies to middle-click and Ctrl+click.", "browser.tabs.loadInBackground", { flip: true }),
    pref("Place links next to the current tab", "", "browser.tabs.insertAfterCurrent"), pref("Show a preview when I point at a tab", "", "browser.tabs.hoverPreview.enabled"), pref("Ctrl+Tab goes through recent tabs first", "", "browser.ctrlTab.sortByRecentlyUsed"),
    pref("Drag a tab onto another to group them", "", "browser.tabs.dragDrop.createGroup.enabled"), row("Closed tabs to remember", "", choose(String(prefs.getIntPref("browser.sessionstore.max_tabs_undo", 25)), ["10", "25", "50", "100", "200"].map(n => [n, n]), v => prefs.setIntPref("browser.sessionstore.max_tabs_undo", +v))),
  ];
}
async function searchPane() {
  const engines = await SearchService.getVisibleEngines();
  const now = await SearchService.getDefault();
  return [
    ...heading("Search"),
    row("Search with", "", choose(now.id, engines.map(e => [e.id, e.name]), v => SearchService.setDefault(engines.find(e => e.id == v), SearchService.CHANGE_REASON.USER))),
    pref("Suggest searches as I type", "Sends what you type to your search engine.", "browser.search.suggest.enabled"), pref("Also in private windows", "", "browser.search.suggest.enabled.private"),
    sub("In the address bar"), pref("Suggest from history", "", "browser.urlbar.suggest.history"), pref("Suggest bookmarks", "", "browser.urlbar.suggest.bookmark"), pref("Suggest open tabs", "", "browser.urlbar.suggest.openpage"),
    sub("Shortcuts"), el("p", { textContent: "Type a shortcut, a space, then your search. “yt cats” could search YouTube." }),
    ...engines.map(e => {
      const i = el("input", { type: "text", class: "short", value: e.alias ?? "", onchange: () => {
        const v = i.value.trim();
        const clash = engines.find(x => x != e && v && x.alias == v);
        if (/\s/.test(v) || clash) {
          Services.prompt.alert(chromeWindow, "Choose another shortcut", clash ? `${clash.name} already uses “${v}”.` : "A shortcut is one word, such as “yt”.");
          i.value = e.alias ?? "";
          return;
        }
        e.alias = v;
      } });
      return row(e.name, "", i);
    }),
    open("Add or remove search engines", "", engine("paneSearch")),
  ];
}
function bookmarksPane() {
  const file = async (mode, title) => {
    const fp = Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
    fp.init(window.browsingContext, title, mode);
    fp.appendFilters(Ci.nsIFilePicker.filterHTML);
    fp.defaultString = "bookmarks.html";
    return (await new Promise(r => fp.open(r))) == Ci.nsIFilePicker.returnCancel ? null : fp.file.path;
  };
  return [
    ...heading("Bookmarks"),
    open("Manage bookmarks", "", "about:bookmarks"),
    open("Import from a file", "Reads the HTML file that Chrome, Edge, Firefox and the other Sill export.", async () => {
      const path = await file(Ci.nsIFilePicker.modeOpen, "Import bookmarks");
      if (path) {
        const n = await BookmarkHTMLUtils.importFromFile(path);
        Services.prompt.alert(chromeWindow, "Bookmarks imported", `${n} added.`);
      }
    }, "Choose file"),
    open("Import from another browser", "Bookmarks, history and passwords from Chrome, Edge and others.", () => chromeWindow.MigrationUtils.showMigrationWizard(chromeWindow, {}), "Choose browser"),
    open("Export to a file", "", async () => {
      const path = await file(Ci.nsIFilePicker.modeSave, "Export bookmarks");
      if (path) {
        await BookmarkHTMLUtils.exportToFile(path);
      }
    }, "Export"),
  ];
}
function privacy() {
  return [
    ...heading("Privacy"),
    sub("Tracker protection"), row("Level", "Strict blocks more, and can break some sites.", choose(prefs.getStringPref("browser.contentblocking.category", "standard"), [["standard", "Standard"], ["strict", "Strict"], ...(prefs.getStringPref("browser.contentblocking.category", "") == "custom" ? [["custom", "Custom"]] : [])], v => prefs.setStringPref("browser.contentblocking.category", v))),
    open("Custom protection and exceptions", "", engine("panePrivacy")), pref("Ask sites not to sell or share my data", "Sends the Global Privacy Control signal.", "privacy.globalprivacycontrol.enabled"),
    sub("History and data"), pref("Remember pages I visit", "", "places.history.enabled"), pref("Clear browsing data when Sill closes", "You’re signed out of sites each time.", "privacy.sanitize.sanitizeOnShutdown"), open("Clear browsing data", "", () => chromeWindow.Sanitizer.showUI(chromeWindow), "Choose what to clear"),
    sub("Passwords and forms"), pref("Offer to save passwords", "", "signon.rememberSignons"), open("Saved passwords", "", "about:logins"), pref("Remember what I type in forms", "", "browser.formfill.enable"),
  ];
}
function security() {
  return [
    ...heading("Security"),
    pref("Always use secure connections", "Warns before opening a site that has no encryption.", "dom.security.https_only_mode"), pref("Warn about dangerous sites", "", "browser.safebrowsing.malware.enabled"), pref("Warn about deceptive sites", "", "browser.safebrowsing.phishing.enabled"), pref("Block dangerous downloads", "", "browser.safebrowsing.downloads.enabled"),
    sub("Sites"), intChoice("Media that plays by itself", "", "media.autoplay.default", [[0, "Allow"], [1, "Block sound"], [5, "Block sound and video"]], 1),
    row("Notifications", "", choose(String(prefs.getIntPref("permissions.default.desktop-notification", 0)), [["0", "Ask"], ["2", "Block"]], v => prefs.setIntPref("permissions.default.desktop-notification", +v))),
    ...[["Location", "geo"], ["Camera", "camera"], ["Microphone", "microphone"]].map(([t, k]) => intChoice(t, "", "permissions.default." + k, [[0, "Ask"], [2, "Block"]])),
    open("Permissions for each site", "", engine("panePermissionsData")), open("Secure DNS and certificates", "", engine("panePrivacy")),
  ];
}
async function downloadsPane() {
  const folder = await Downloads.getPreferredDownloadsDirectory();
  const path = el("small", { textContent: folder });
  const r = row("Save files to", "", btn("Change", () => {
    const fp = Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
    fp.init(window.browsingContext, "Save files to", Ci.nsIFilePicker.modeGetFolder);
    fp.open(result => {
      if (result != Ci.nsIFilePicker.returnCancel) {
        prefs.setStringPref("browser.download.dir", fp.file.path);
        prefs.setIntPref("browser.download.folderList", 2);
        path.textContent = fp.file.path;
      }
    });
  }));
  r.querySelector("label").append(path);
  return [...heading("Downloads"), r, pref("Ask where to save each file", "", "browser.download.useDownloadDir", { flip: true }), pref("Show downloads when one starts", "", "browser.download.alwaysOpenPanel"), pref("Delete files downloaded in private windows", "When the last private window closes.", "browser.download.deletePrivate"), open("What to do with each file type", "", engine("paneDownloads"))];
}
function accessibility() {
  return [
    ...heading("Accessibility"),
    row("Reduce motion", "Turns off animations in Sill.", choose(prefs.getPrefType("ui.prefersReducedMotion") ? String(prefs.getIntPref("ui.prefersReducedMotion")) : "auto", [["auto", "Same as Windows"], ["1", "On"], ["0", "Off"]], v => (v == "auto" ? prefs.clearUserPref("ui.prefersReducedMotion") : prefs.setIntPref("ui.prefersReducedMotion", +v)))),
    intChoice("Smallest text size on pages", "", "font.minimum-size.x-western", [[0, "Off"], [10, "10 px"], [12, "12 px"], [14, "14 px"], [16, "16 px"], [18, "18 px"]]),
    pref("Always underline links", "", "layout.css.always_underline_links"), pref("Move through pages with the text cursor", "", "accessibility.browsewithcaret"), pref("Find text when I start typing", "", "accessibility.typeaheadfind"),
    open("Page zoom, fonts and colors", "", engine("paneAccessibility")),
  ];
}
function performance() {
  return [
    ...heading("Performance"),
    pref("Unload tabs when memory runs low", "They reload when you go back to them.", "browser.tabs.unloadOnLowMemory"), pref("Use the graphics card", "Turn it off if pages flicker. Takes effect after a restart.", "layers.acceleration.disabled", { flip: true }), pref("Scroll smoothly", "", "general.smoothScroll"),
    open("Task manager", "See what each tab uses.", "about:processes"), open("Unload tabs now", "", "about:unloads"),
  ];
}
function advanced() {
  return [
    ...heading("Advanced"),
    open("Sync", "Share bookmarks and passwords between devices with a Mozilla account.", engine("paneSync")), open("Every engine setting", "Everything Gecko offers, including what isn’t shown here.", engine()), open("Configuration editor", "For experts. Changes can break Sill.", "about:config"), open("Troubleshooting information", "", "about:support"),
  ];
}
function about() {
  return [
    ...heading(`Sill ${Sill.version}`, `Gecko ${Services.appinfo.platformVersion}. Made by MJA GRAPHICS on Mozilla’s open-source engine. Mozilla doesn’t make or endorse it.`),
    open("New versions", "Sill doesn’t update itself. Check here for security fixes about once a month.", () => chromeWindow.openTrustedLinkIn("https://github.com/ModGod123/Sill-Firefox-/releases/latest", "tab")), open("Licenses", "Open-source software in Sill.", "about:license"),
  ];
}

const SECTIONS = {
  general: ["General", general], appearance: ["Appearance", appearance], layout: ["Layout", layout], css: ["Custom CSS", css], tabs: ["Tabs", tabs], workspaces: ["Workspaces", workspaces], search: ["Search", searchPane], bookmarks: ["Bookmarks", bookmarksPane], privacy: ["Privacy", privacy], security: ["Security", security], downloads: ["Downloads", downloadsPane],
  extensions: ["Extensions", () => [...heading("Extensions"), open("Your extensions", "", "about:addons"), open("Get more", "Extensions made for Firefox work in Sill.", () => chromeWindow.openTrustedLinkIn("https://addons.mozilla.org/", "tab"))]],
  shortcuts: ["Keyboard shortcuts", () => [...heading("Keyboard shortcuts", "Ctrl+B opens the sidebar. Ctrl+Alt with a number switches workspace."), open("Change shortcuts", "", "about:keyboard")]],
  performance: ["Performance", performance], accessibility: ["Accessibility", accessibility], advanced: ["Advanced", advanced], about: ["About", about],
};
let turn = 0;
async function show() {
  const [key, arg] = (location.hash.slice(1) || "general").split("/");
  const at = SECTIONS[key] ? key : "general";
  if (at != "appearance" && draft) {
    setDraft(null);
  }
  document.querySelector("nav").replaceChildren(el("h1", { textContent: "Settings" }), ...Object.entries(SECTIONS).map(([k, [t]]) => el("a", { href: "#" + k, textContent: t, attrs: k == at ? { "aria-current": "page" } : {} })));
  const y = scrollY;
  const mine = ++turn;
  const parts = await SECTIONS[at][1](arg);
  if (mine != turn) {
    return;
  }
  main.replaceChildren(...parts);
  scrollTo(0, y);
}
Sill.listen(window, paint);
addEventListener("hashchange", () => {
  scrollTo(0, 0);
  show();
});
// Leaving the page drops anything unsaved, so a half-made theme can't stick.
addEventListener("pagehide", () => {
  Sill.draft = Sill.draftCss = null;
  Sill.changed();
});
paint();
show();
