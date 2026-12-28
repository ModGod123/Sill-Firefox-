// Shared by every window: saved data, themes, and the about:sill page.
import { JSONFile } from "resource://gre/modules/JSONFile.sys.mjs";
import { THEMES, cleanTheme, looksDark, rgba } from "chrome://sill/content/theme.sys.mjs";

const WORKSPACE = { id: "default", name: "Personal", icon: "house", color: "" };
const store = new JSONFile({
  path: PathUtils.join(PathUtils.profileDir, "sill.json"),
  dataPostProcessor: d => ({
    ...d,
    version: 1,
    css: typeof d.css == "string" ? d.css : "",
    themes: Array.isArray(d.themes) ? d.themes.map(cleanTheme) : [],
    workspaces: Array.isArray(d.workspaces) && d.workspaces.length ? d.workspaces : [WORKSPACE],
    panels: Array.isArray(d.panels) ? d.panels : [],
    notes: Array.isArray(d.notes) ? d.notes : [],
  }),
});
store.ensureDataReady();

// Error pages count too: their own address is about:neterror. Reader view has its own color choices.
const BUILT_IN = /^(about:(?!blank|srcdoc|reader)|chrome:)/;

const listeners = new Set();
const { prefs } = Services;
let contentSheet = null;

export const Sill = {
  version: "@SILL_VERSION@",
  get data() {
    return store.data;
  },
  /** An unsaved theme or stylesheet being edited. Shown everywhere, stored nowhere. */
  draft: null,
  draftCss: null,

  /** Change saved data, write it soon, and tell every window. */
  save(changes) {
    Object.assign(store.data, changes);
    store.saveSoon();
    this.changed();
  },
  changed() {
    applyContentSheet();
    for (const fn of listeners) {
      try {
        fn();
      } catch (e) {
        console.error(e);
      }
    }
  },
  listen(window, fn) {
    listeners.add(fn);
    window.addEventListener("unload", () => listeners.delete(fn), { once: true });
  },

  get themes() {
    return [...THEMES, ...store.data.themes];
  },
  get isDark() {
    const mode = prefs.getStringPref("sill.mode", "auto");
    return mode == "auto" ? Services.appinfo.chromeColorSchemeIsDark : mode == "dark";
  },
  theme(workspace) {
    if (this.draft) {
      return this.draft;
    }
    const kind = this.isDark ? "dark" : "light";
    const find = id => this.themes.find(t => t.id == id);
    return find(workspace?.[kind]) ?? find(prefs.getStringPref(`sill.theme.${kind}`, "")) ?? THEMES[this.isDark ? 1 : 0];
  },
  useTheme(theme) {
    prefs.setStringPref(`sill.theme.${theme.base}`, theme.id);
    // Picking a dark theme while Windows is light (or the reverse) has to show it, so it also leaves automatic mode.
    if ((theme.base == "dark") != this.isDark) {
      prefs.setStringPref("sill.mode", theme.base);
    }
    this.changed();
  },
  saveTheme(theme) {
    const t = cleanTheme(theme);
    if (!t.id || THEMES.some(b => b.id == t.id)) {
      t.id = Services.uuid.generateUUID().toString().slice(1, -1);
    }
    this.save({ themes: [...store.data.themes.filter(x => x.id != t.id), t] });
    return t;
  },
  deleteTheme(id) {
    this.save({ themes: store.data.themes.filter(t => t.id != id) });
  },
  /** The engine decides light or dark for built-in pages by itself; this ties it to the theme painted on them. */
  matchScheme(browser) {
    const scheme = BUILT_IN.test(browser.documentURI?.spec) ? (looksDark(this.theme()) ? "dark" : "light") : "none";
    if (browser.browsingContext && browser.browsingContext.prefersColorSchemeOverride != scheme) {
      browser.browsingContext.prefersColorSchemeOverride = scheme;
    }
  },
  uuid: () => Services.uuid.generateUUID().toString().slice(1, -1),
};

/** Give built-in pages such as Settings and Add-ons the theme's colors. Websites are never touched. */
function applyContentSheet() {
  const t = Sill.theme();
  const css = `@-moz-document regexp("about:(?!blank|srcdoc|reader).*"), url-prefix("chrome://browser/content/") {
    :root:not([windowtype]) {
      color-scheme: ${looksDark(t) ? "dark" : "light"} !important;
      --background-color-canvas: ${t.surface} !important; --background-color-box: ${t.surface} !important;
      --in-content-page-background: ${t.surface} !important; --newtab-background-color: ${t.surface} !important; --newtab-background-color-secondary: ${t.desk} !important;
      --text-color: ${t.text} !important; --in-content-page-color: ${t.text} !important; --newtab-text-primary-color: ${t.text} !important;
      --color-accent-primary: ${t.accent} !important; --newtab-primary-action-background: ${t.accent} !important; --link-color: ${t.accent} !important;
      --border-color: ${rgba(t.border, 0.7)} !important;
      --button-background-color-ghost-hover: ${rgba(t.text, 0.1)} !important; --button-background-color-ghost-active: ${rgba(t.text, 0.18)} !important;
    }
  }`;
  const uri = Services.io.newURI("data:text/css;charset=utf-8," + encodeURIComponent(css));
  if (contentSheet?.spec == uri.spec) {
    return;
  }
  const sheets = Cc["@mozilla.org/content/style-sheet-service;1"].getService(Ci.nsIStyleSheetService);
  if (contentSheet) {
    sheets.unregisterSheet(contentSheet, sheets.USER_SHEET);
  }
  sheets.loadAndRegisterSheet(uri, sheets.USER_SHEET);
  contentSheet = uri;
}

/** Light or dark also decides menus, built-in pages, and what websites are told. */
function applyMode() {
  const mode = prefs.getStringPref("sill.mode", "auto");
  if (mode == "auto") {
    prefs.clearUserPref("ui.systemUsesDarkTheme");
  } else {
    prefs.setIntPref("ui.systemUsesDarkTheme", mode == "dark" ? 1 : 0);
  }
}

/** Sill's settings, and its own page for new tabs, the home page and new private windows. */
const PAGES = { sill: "settings", newtab: "newtab", home: "newtab", privatebrowsing: "newtab" };
class AboutPage {
  QueryInterface = ChromeUtils.generateQI(["nsIAboutModule"]);
  constructor(file) {
    this.uri = Services.io.newURI(`chrome://sill/content/${file}.html`);
  }
  getURIFlags() {
    return Ci.nsIAboutModule.ALLOW_SCRIPT | Ci.nsIAboutModule.IS_SECURE_CHROME_UI;
  }
  newChannel(uri, info) {
    const c = Services.io.newChannelFromURIWithLoadInfo(this.uri, info);
    c.owner = Services.scriptSecurityManager.getSystemPrincipal();
    c.originalURI = uri;
    return c;
  }
  getChromeURI() {
    return this.uri;
  }
}
for (const [name, file] of Object.entries(PAGES)) {
  const factory = { createInstance: iid => new AboutPage(file).QueryInterface(iid), QueryInterface: ChromeUtils.generateQI(["nsIFactory"]) };
  Components.manager.QueryInterface(Ci.nsIComponentRegistrar).registerFactory(Components.ID(Services.uuid.generateUUID().toString()), `about:${name}`, `@mozilla.org/network/protocol/about;1?what=${name}`, factory);
}

const observer = {
  observe(_subject, topic, pref) {
    if (topic == "nsPref:changed" && pref == "sill.mode") {
      applyMode();
    }
    Sill.changed();
  },
};
prefs.addObserver("sill.", observer);
Services.obs.addObserver(observer, "look-and-feel-changed");
applyMode();
applyContentSheet();
