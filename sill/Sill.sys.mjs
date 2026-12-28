// Shared by every window: saved data, themes, and the about:sill page.
import { JSONFile } from "resource://gre/modules/JSONFile.sys.mjs";
import { CustomizableUI } from "moz-src:///browser/components/customizableui/CustomizableUI.sys.mjs";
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
  const soft = rgba(t.text, 0.08);
  const press = rgba(t.text, 0.14);
  const css = `@-moz-document regexp("about:(?!blank|srcdoc|reader).*"), url-prefix("chrome://browser/content/") {
    @font-face { font-family: "Hanken Grotesk"; src: url("chrome://sill/content/hanken-grotesk.woff2") format("woff2"); font-weight: 100 900; }
    :root:not([windowtype]) {
      color-scheme: ${looksDark(t) ? "dark" : "light"} !important;
      --background-color-canvas: ${t.surface} !important; --background-color-box: ${t.surface} !important;
      --in-content-page-background: ${t.surface} !important; --newtab-background-color: ${t.surface} !important; --newtab-background-color-secondary: ${t.desk} !important;
      --text-color: ${t.text} !important; --in-content-page-color: ${t.text} !important; --newtab-text-primary-color: ${t.text} !important;
      --color-accent-primary: ${t.accent} !important; --newtab-primary-action-background: ${t.accent} !important; --link-color: ${t.accent} !important;
      --border-color: ${rgba(t.border, 0.7)} !important;
      font-family: "Hanken Grotesk", "Segoe UI", system-ui, sans-serif !important; --font-weight-heading: 600 !important;
      --button-border-color: transparent !important; --button-border-color-hover: transparent !important; --button-border-color-active: transparent !important; --button-border-radius: ${Math.round(t.radius * 0.68)}px !important;
      --button-background-color: ${soft} !important; --button-background-color-hover: ${press} !important; --button-background-color-active: ${press} !important; --button-font-weight: 550 !important;
      --button-text-color: ${t.text} !important; --button-text-color-hover: ${t.text} !important; --button-text-color-active: ${t.text} !important;
      --input-border-radius: ${Math.round(t.radius * 0.68)}px !important; --input-text-border-radius: ${Math.round(t.radius * 0.68)}px !important; --box-border-radius: ${t.radius}px !important; --border-radius-large: ${t.radius}px !important; --border-radius-medium: ${t.radius}px !important; --border-radius-small: ${Math.round(t.radius * 0.68)}px !important;
      --button-background-color-ghost-hover: ${rgba(t.text, 0.1)} !important; --button-background-color-ghost-active: ${rgba(t.text, 0.18)} !important;
    }
    moz-page-nav, moz-page-nav-button { --page-nav-button-border-radius: ${Math.round(t.radius * 0.68)}px !important; --page-nav-button-background-color-selected: ${rgba(t.accent, looksDark(t) ? 0.24 : 0.15)} !important; --page-nav-button-text-color-selected: ${t.text} !important; --page-nav-border-color: transparent !important; --page-nav-button-background-color: transparent !important; --page-nav-button-background-color-hover: ${soft} !important; }
  }
  /* A user sheet is the only kind that reaches inside the engine's own components. */
  @-moz-document url("chrome://browser/content/browser.xhtml") {
    sidebar-main .buttons-wrapper, sidebar-main splitter, .buttons-wrapper, #sidebar-tools-and-extensions-splitter { display: none !important; }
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

/** Sill's settings, its library pages, and its own page for new tabs, the home page and new private windows. */
const PAGES = { sill: "settings", newtab: "newtab", home: "newtab", privatebrowsing: "newtab", bookmarks: "library", history: "library", downloads: "library" };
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

// ---- Toolbar buttons ----
const BUTTONS = {
  "sill-sidebar": ["Sidebar", "toggleSidebar"],
  "sill-bookmark": ["Bookmark this page", "bookmark"],
  "sill-shield": ["Tracker protection", "openShield"],
  "sill-reader": ["Reader view", "toggleReader"],
  "sill-split": ["Split screen", "toggleSplit"],
  "sill-menu": ["Main menu", "openMenu"],
};
for (const [id, [label, method]] of Object.entries(BUTTONS)) {
  CustomizableUI.createWidget({
    id,
    label,
    tooltiptext: label,
    localized: false,
    removable: id != "sill-menu",
    defaultArea: id == "sill-menu" ? CustomizableUI.AREA_NAVBAR : null,
    onCommand: e => e.target.ownerDocument.defaultView.SillWindow?.[method](e.target.ownerDocument.getElementById(id)),
  });
}
/** Sill's own arrangement. Done once, so later changes by the person stay. */
Sill.placeButtons = () => {
  for (const id of ["sidebar-button", "fxa-toolbar-menu-button", "alltabs-button"]) {
    if (CustomizableUI.getPlacementOfWidget(id) && CustomizableUI.isWidgetRemovable(id)) {
      CustomizableUI.removeWidgetFromArea(id);
    }
  }
  const order = ["sill-sidebar", "back-button", "forward-button", "stop-reload-button", "customizableui-special-spring1", "urlbar-container", "customizableui-special-spring2", "sill-bookmark", "sill-shield", "sill-reader", "sill-split", "unified-extensions-button", "downloads-button"];
  order.forEach((id, i) => {
    if (CustomizableUI.getPlacementOfWidget(id)?.area == CustomizableUI.AREA_NAVBAR) {
      CustomizableUI.moveWidgetWithinArea(id, i);
    } else if (!id.includes("special")) {
      CustomizableUI.addWidgetToArea(id, CustomizableUI.AREA_NAVBAR, i);
    }
  });
  CustomizableUI.addWidgetToArea("sill-menu", CustomizableUI.AREA_NAVBAR);
  prefs.setIntPref("sill.toolbar", 1);
};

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
