// about:bookmarks, about:history and about:downloads
const { Sill } = ChromeUtils.importESModule("chrome://sill/content/Sill.sys.mjs");
const { themeVars, PRIVATE_THEME } = ChromeUtils.importESModule("chrome://sill/content/theme.sys.mjs");
const { PrivateBrowsingUtils } = ChromeUtils.importESModule("resource://gre/modules/PrivateBrowsingUtils.sys.mjs");
import { LISTS, show, pageActions } from "./library.mjs";

const kind = document.documentURI.match(/^about:(\w+)/)?.[1] in LISTS ? document.documentURI.match(/^about:(\w+)/)[1] : "bookmarks";
const isPrivate = PrivateBrowsingUtils.isContentWindowPrivate(window);
const win = window.browsingContext.topChromeWindow;
const paint = () => {
  for (const [k, v] of Object.entries(themeVars(isPrivate ? PRIVATE_THEME : Sill.theme()))) {
    document.documentElement.style.setProperty(k, v);
  }
};
paint();
Sill.listen(window, paint);
document.title = LISTS[kind].label;
document.querySelector("h1").textContent = LISTS[kind].label;
const icon = document.head.appendChild(document.createElement("link"));
icon.rel = "icon";
icon.href = `chrome://sill/content/icons/${LISTS[kind].icon}.svg`;
const list = show(kind, document.querySelector("main"), { win, page: true, isPrivate });
const input = document.querySelector("input");
input.placeholder = LISTS[kind].hint;
input.setAttribute("aria-label", LISTS[kind].hint);
input.addEventListener("input", () => list.search(input.value));
for (const [label, run] of await pageActions(kind, win)) {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = label;
  b.addEventListener("click", run);
  document.querySelector("header").append(b);
}
