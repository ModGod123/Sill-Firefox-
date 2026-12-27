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
const toggle = (pref, after) => {
  const c = el("input", { type: "checkbox", checked: prefs.getBoolPref(pref), onchange: () => {
    prefs.setBoolPref(pref, c.checked);
    after?.();
  } });
  return c;
};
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
  const tools = ["history", "bookmarks", "syncedtabs"];
  return [
    el("h2", { textContent: "Layout" }), el("p", { textContent: "Choose where things sit. To move individual buttons, open the toolbar editor." }),
    row("Tabs", "Beside the page works well when you keep many open.", choose(prefs.getBoolPref("sidebar.verticalTabs", false) ? "side" : "top", [["top", "Across the top"], ["side", "Beside the page"]], v => prefs.setBoolPref("sidebar.verticalTabs", v == "side"))),
    row("Sidebar side", "", choose(prefs.getBoolPref("sidebar.position_start", true) ? "left" : "right", [["left", "Left"], ["right", "Right"]], v => prefs.setBoolPref("sidebar.position_start", v == "left"))),
    row("Bookmarks bar", "", choose(prefs.getStringPref("browser.toolbars.bookmarks.visibility"), [["always", "Always"], ["newtab", "Only on new tabs"], ["never", "Never"]], v => prefs.setStringPref("browser.toolbars.bookmarks.visibility", v))),
    row("Ledge", "The strip along the bottom with workspaces, panels and notes.", toggle("sill.ledge")),
    row("Rest the page on the background", "Rounds the page and leaves a margin around it.", toggle("sill.inset")),
    el("div", { class: "bar" }, btn("Edit toolbar buttons…", () => chromeWindow.gCustomizeMode.enter()), btn("Reset layout", () => {
      if (ask("Reset the layout?", "Tabs, bars and buttons go back to how Sill came. Bookmarks, tabs and themes stay.")) {
        for (const p of ["sidebar.verticalTabs", "sidebar.position_start", "browser.toolbars.bookmarks.visibility", "sill.ledge", "sill.inset"]) {
          prefs.clearUserPref(p);
        }
        ChromeUtils.importESModule("moz-src:///browser/components/customizableui/CustomizableUI.sys.mjs").CustomizableUI.reset();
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

// ---- Everything the engine already has settings for ----
function more() {
  const open = (title, note, url) => row(title, note, btn("Open", () => chromeWindow.openTrustedLinkIn(url, "tab")));
  return [
    el("h2", { textContent: "Browser settings" }), el("p", { textContent: "Search, privacy, passwords and downloads have their own pages." }),
    open("General", "Startup, downloads, languages, performance", "about:preferences#general"), open("Home and new tab", "", "about:preferences#home"), open("Search", "Search engines and suggestions", "about:preferences#search"),
    open("Privacy and security", "Tracking protection, permissions, cookies, secure connections", "about:preferences#privacy"), open("Passwords", "", "about:logins"), open("Add-ons", "Extensions from addons.mozilla.org work here", "about:addons"), open("Task manager", "See what each tab uses", "about:processes"), open("Licenses", "Open-source software in Sill", "about:license"),
    el("h3", { textContent: "About" }), el("p", { textContent: `Sill ${Sill.version} on Gecko ${Services.appinfo.platformVersion}. Sill is built on Mozilla’s open-source engine. It is not made or endorsed by Mozilla.` }),
  ];
}

const SECTIONS = { appearance: ["Appearance", appearance], layout: ["Layout", layout], workspaces: ["Workspaces", workspaces], css: ["Custom CSS", css], more: ["Browser settings", more] };
function show() {
  const [key, arg] = (location.hash.slice(1) || "appearance").split("/");
  const at = SECTIONS[key] ? key : "appearance";
  if (at != "appearance" && draft) {
    setDraft(null);
  }
  document.querySelector("nav").replaceChildren(el("h1", {}, el("img", { src: "chrome://sill/content/icon.png", alt: "", width: 28, height: 28 }), "Sill"), ...Object.entries(SECTIONS).map(([k, [t]]) => el("a", { href: "#" + k, textContent: t, attrs: k == at ? { "aria-current": "page" } : {} })));
  const y = scrollY;
  main.replaceChildren(...SECTIONS[at][1](arg));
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
