const { Sill } = ChromeUtils.importESModule("chrome://sill/content/Sill.sys.mjs");
const { themeVars, PRIVATE_THEME } = ChromeUtils.importESModule("chrome://sill/content/theme.sys.mjs");
const { PrivateBrowsingUtils } = ChromeUtils.importESModule("resource://gre/modules/PrivateBrowsingUtils.sys.mjs");
const { NewTabUtils } = ChromeUtils.importESModule("resource://gre/modules/NewTabUtils.sys.mjs");

const isPrivate = PrivateBrowsingUtils.isContentWindowPrivate(window);
const el = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
};
function paint() {
  for (const [k, v] of Object.entries(themeVars(isPrivate ? PRIVATE_THEME : Sill.theme()))) {
    document.documentElement.style.setProperty(k, v);
  }
}
paint();
Sill.listen(window, paint);

const chromeWindow = window.browsingContext.topChromeWindow;
const WEB = /^(https?|about|view-source|file|ftp)$/;
function go(text) {
  const { FIXUP_FLAG_ALLOW_KEYWORD_LOOKUP, FIXUP_FLAG_FIX_SCHEME_TYPOS, FIXUP_FLAG_PRIVATE_CONTEXT } = Ci.nsIURIFixup;
  let info;
  try {
    info = Services.uriFixup.getFixupURIInfo(text, FIXUP_FLAG_ALLOW_KEYWORD_LOOKUP | FIXUP_FLAG_FIX_SCHEME_TYPOS | (isPrivate ? FIXUP_FLAG_PRIVATE_CONTEXT : 0));
  } catch {}
  // This page is part of the browser, so a pasted javascript: address must never run in it.
  if (!info?.preferredURI || !WEB.test(info.preferredURI.scheme)) {
    return;
  }
  window.browsingContext.top.embedderElement.loadURI(info.preferredURI, { postData: info.postData, triggeringPrincipal: Services.scriptSecurityManager.createNullPrincipal({ privateBrowsingId: isPrivate ? 1 : 0 }) });
}

const input = el("input", { type: "text", autocomplete: "off", spellcheck: false });
const NS = "http://www.w3.org/2000/svg";
const glass = document.createElementNS(NS, "svg");
glass.setAttribute("viewBox", "0 0 24 24");
glass.appendChild(document.createElementNS(NS, "path")).setAttribute("d", "M10.5 4a6.500 6.500 0 1 1 0 13 6.500 6.500 0 0 1 0-13zM15.500 15.500 20 20");
document.body.append(el("form", { onsubmit: e => {
  e.preventDefault();
  if (input.value.trim()) {
    go(input.value.trim());
  }
} }, glass, input));

if (isPrivate) {
  document.title = "Private window";
  document.body.append(el("div", {}, el("h2", { textContent: "Private window" }),
    el("p", { textContent: "Sill won’t save the pages you visit, your searches, cookies or site data from this window. They’re erased when you close your last private window." }),
    el("p", { textContent: "Files you download and bookmarks you add are kept. Your network, employer and the sites themselves can still see your activity." })));
} else {
  const sites = await NewTabUtils.activityStreamLinks.getTopSites({ numItems: 12, topsiteFrecency: 1 });
  if (sites.length) {
    document.body.append(el("div", { className: "sites" }, ...sites.map(s => {
      const host = new URL(s.url).hostname.replace(/^www\./, "") || s.url;
      return el("a", { href: s.url, title: s.title || s.url, onclick: e => {
        e.preventDefault();
        chromeWindow.openTrustedLinkIn(s.url, chromeWindow.BrowserUtils.whereToOpenLink(e, false, true));
      } }, el("i", {}, el("img", { src: "page-icon:" + s.url, alt: "" })), el("span", { textContent: host }));
    })));
  }
}
try {
  const { SearchService } = ChromeUtils.importESModule("moz-src:///toolkit/components/search/SearchService.sys.mjs");
  const engine = await (isPrivate ? SearchService.getDefaultPrivate() : SearchService.getDefault());
  input.placeholder = `Search with ${engine.name} or enter address`;
} catch {
  input.placeholder = "Search or enter address";
}
input.setAttribute("aria-label", input.placeholder);
