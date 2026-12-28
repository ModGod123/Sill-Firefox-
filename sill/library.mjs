// Bookmarks, history and downloads as lists. The sidebar and the full pages both use this.
const { PlacesUtils } = ChromeUtils.importESModule("resource://gre/modules/PlacesUtils.sys.mjs");
const { Downloads } = ChromeUtils.importESModule("resource://gre/modules/Downloads.sys.mjs");
const { DownloadUtils } = ChromeUtils.importESModule("resource://gre/modules/DownloadUtils.sys.mjs");
const { PlacesUIUtils } = ChromeUtils.importESModule("moz-src:///browser/components/places/PlacesUIUtils.sys.mjs");

export const LISTS = {
  bookmarks: { label: "Bookmarks", icon: "bookmark", hint: "Search bookmarks", draw: bookmarks },
  history: { label: "History", icon: "clock", hint: "Search history", draw: history },
  downloads: { label: "Downloads", icon: "download", hint: "Search downloads", draw: downloads },
};
const HTML = "http://www.w3.org/1999/xhtml";
const make = doc => (tag, cls, text, ...kids) => {
  const e = doc.createElementNS(HTML, tag);
  if (cls) {
    e.className = cls;
  }
  if (text) {
    e.textContent = text;
  }
  e.append(...kids.filter(Boolean));
  return e;
};
export const iconOf = (doc, name, size = 16) => {
  const i = make(doc)("img", "sill-icon");
  i.src = name.includes(":") ? name : `chrome://sill/content/icons/${name}.svg`;
  i.alt = "";
  i.width = i.height = size;
  return i;
};
function button(doc, icon, label, run) {
  const b = make(doc)("button", "ib", "", iconOf(doc, icon, 14));
  b.type = "button";
  b.title = label;
  b.setAttribute("aria-label", label);
  b.addEventListener("click", e => {
    e.stopPropagation();
    run(e);
  });
  return b;
}
const host = url => {
  try {
    return new URL(url).host.replace(/^www\./, "");
  } catch {
    return "";
  }
};
function link(doc, win, { url, title, icon = "page-icon:" + url }, ...extra) {
  const el = make(doc);
  const row = el("div", "item");
  const a = el("a", "t", title || url);
  a.href = url;
  a.title = `${title || ""}\n${url}`.trim();
  const go = e => {
    if (e.button > 1) {
      return;
    }
    e.preventDefault();
    const where = win.BrowserUtils.whereToOpenLink(e, false, true);
    win.openTrustedLinkIn(url, where, { inBackground: where != "current" });
  };
  a.addEventListener("click", go);
  a.addEventListener("auxclick", go);
  row.append(iconOf(doc, icon), a, ...extra.filter(Boolean));
  return row;
}
const empty = (doc, title, text) => make(doc)("div", "empty", "", make(doc)("h3", "", title), make(doc)("p", "", text));

async function bookmarks(box, { win, query, refresh, open }) {
  const doc = box.ownerDocument;
  const el = make(doc);
  const q = query.toLowerCase();
  const edit = node => async () => {
    await PlacesUIUtils.showBookmarkDialog({ action: "edit", type: node.children ? "folder" : "bookmark", node: await PlacesUIUtils.promiseNodeLikeFromFetchInfo(await PlacesUtils.bookmarks.fetch(node.guid)) }, win);
    refresh();
  };
  const remove = node => async () => {
    if (node.children?.length && !Services.prompt.confirm(win, `Delete ${node.title || "this folder"}?`, "The bookmarks inside it are deleted too.")) {
      return;
    }
    await PlacesUtils.bookmarks.remove(node.guid);
    refresh();
  };
  const draw = node => {
    if (node.children) {
      const kids = node.children.map(draw).filter(Boolean);
      if (q && !kids.length) {
        return null;
      }
      const d = el("details", "folder");
      d.open = !!q || open.has(node.guid);
      d.addEventListener("toggle", () => (d.open ? open.add(node.guid) : open.delete(node.guid)));
      const s = el("summary", "item", "", iconOf(doc, "chevron", 14), iconOf(doc, "folder"), el("span", "t", node.title || "Folder"));
      if (!ROOTS[node.guid]) {
        s.append(el("span", "acts", "", button(doc, "pencil", "Edit folder", e => (e.preventDefault(), edit(node)())), button(doc, "trash", "Delete folder", e => (e.preventDefault(), remove(node)()))));
      }
      d.append(s, el("div", "kids", "", ...kids));
      return d;
    }
    if (!node.uri || (q && !(node.title + " " + node.uri).toLowerCase().includes(q))) {
      return null;
    }
    return link(doc, win, { url: node.uri, title: node.title }, el("span", "acts", "", button(doc, "pencil", "Edit bookmark", edit(node)), button(doc, "trash", "Delete bookmark", remove(node))));
  };
  const ROOTS = { [PlacesUtils.bookmarks.toolbarGuid]: "Bookmarks bar", [PlacesUtils.bookmarks.menuGuid]: "Bookmarks menu" };
  const rows = [];
  for (const guid of [PlacesUtils.bookmarks.toolbarGuid, PlacesUtils.bookmarks.menuGuid]) {
    const tree = await PlacesUtils.promiseBookmarksTree(guid);
    if (tree?.children?.length) {
      rows.push(draw({ ...tree, guid, title: ROOTS[guid] }));
    }
  }
  rows.push(...((await PlacesUtils.promiseBookmarksTree(PlacesUtils.bookmarks.unfiledGuid))?.children ?? []).map(draw));
  const shown = rows.filter(Boolean);
  return shown.length ? shown : [q ? empty(doc, "Nothing found", "Try fewer or different words.") : empty(doc, "No bookmarks yet", "Press Ctrl+D on any page to keep it here, or import bookmarks from another browser.")];
}

async function history(box, { win, query, refresh, page }) {
  const doc = box.ownerDocument;
  const el = make(doc);
  const o = PlacesUtils.history.getNewQueryOptions();
  o.sortingMode = Ci.nsINavHistoryQueryOptions.SORT_BY_DATE_DESCENDING;
  o.maxResults = page ? 1000 : 200;
  const find = PlacesUtils.history.getNewQuery();
  find.searchTerms = query;
  const root = PlacesUtils.history.executeQuery(find, o).root;
  root.containerOpen = true;
  const out = [];
  let last = "";
  try {
    for (let i = 0; i < root.childCount; i++) {
      const n = root.getChild(i);
      const at = new Date(n.time / 1000);
      const day = at.toDateString();
      if (day != last) {
        last = day;
        const ago = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 864e5);
        out.push(el("h3", "day", ago == 0 ? "Today" : ago == 1 ? "Yesterday" : at.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })));
      }
      const { uri } = n;
      out.push(link(doc, win, { url: uri, title: n.title }, page && el("span", "d", host(uri)), el("span", "acts", "", button(doc, "x", "Remove from history", async () => {
        await PlacesUtils.history.remove(uri);
        refresh();
      })), page && el("span", "when", at.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }))));
    }
  } finally {
    root.containerOpen = false;
  }
  return out.length ? out : [query ? empty(doc, "Nothing found", "Try fewer or different words.") : empty(doc, "No history yet", "Pages you visit show up here.")];
}

async function downloads(box, { win, query, refresh, isPrivate }) {
  const doc = box.ownerDocument;
  const el = make(doc);
  const list = await Downloads.getList(isPrivate ? Downloads.PRIVATE : Downloads.PUBLIC);
  const all = (await list.getAll()).reverse().filter(d => (d.target.path + d.source.url).toLowerCase().includes(query.toLowerCase()));
  if (!all.length) {
    return [query ? empty(doc, "Nothing found", "Try fewer or different words.") : empty(doc, "No downloads yet", "Files you download show up here.")];
  }
  return all.map(d => {
    const file = PathUtils.filename(d.target.path);
    const going = !d.stopped;
    const size = b => DownloadUtils.convertByteUnits(b).join(" ");
    const state = going ? `${size(d.currentBytes)}${d.hasProgress ? ` of ${size(d.totalBytes)}` : ""}` : d.succeeded ? (d.target.exists === false ? "Moved or deleted" : size(d.target.size || d.totalBytes || 0)) : d.error?.becauseBlockedByReputationCheck ? "Blocked, may be harmful" : d.canceled ? "Stopped" : "Didn’t finish";
    const name = el("button", "t", file);
    name.type = "button";
    name.title = d.target.path;
    name.disabled = !d.succeeded;
    name.addEventListener("click", () => d.launch().catch(() => refresh()));
    const info = el("div", "grow", "", name, el("small", "", `${state}, ${host(d.source.url)}`));
    if (going) {
      const p = el("progress");
      p.max = 100;
      if (d.hasProgress) {
        p.value = d.progress;
      }
      info.append(p);
    }
    return el("div", "dl", "", iconOf(doc, d.succeeded ? "moz-icon://" + encodeURIComponent(file) + "?size=32" : "download", 20), info,
      going ? button(doc, "x", "Stop", () => d.cancel()) : null,
      !going && !d.succeeded && !d.error?.becauseBlockedByReputationCheck ? button(doc, "rotate", "Try again", () => d.start().catch(() => {})) : null,
      d.succeeded ? button(doc, "folder", "Show in folder", () => d.showContainingDirectory()) : null,
      going ? null : button(doc, "x", "Remove from list", async () => {
        await list.remove(d);
        await d.finalize(true);
      }));
  });
}

/** Keep one list drawn inside `box`, updating as things change. Returns a function that redraws it for a new search. */
export function show(kind, box, { win, page = false, isPrivate = false }) {
  const ctx = { win, page, isPrivate, query: "", open: new Set(page ? [PlacesUtils.bookmarks.toolbarGuid] : []) };
  let turn = 0;
  let timer = 0;
  const draw = async () => {
    const mine = ++turn;
    const rows = await LISTS[kind].draw(box, ctx);
    if (mine == turn && box.isConnected) {
      box.replaceChildren(...rows);
    }
  };
  const view = box.ownerDocument.defaultView;
  ctx.refresh = () => {
    view.clearTimeout(timer);
    timer = view.setTimeout(draw, 80);
  };
  let stop = () => {};
  if (kind == "downloads") {
    const watch = { onDownloadAdded: ctx.refresh, onDownloadChanged: ctx.refresh, onDownloadRemoved: ctx.refresh };
    const list = Downloads.getList(isPrivate ? Downloads.PRIVATE : Downloads.PUBLIC);
    list.then(l => l.addView(watch));
    stop = () => list.then(l => l.removeView(watch));
  } else {
    const events = kind == "history" ? ["page-visited", "page-removed", "history-cleared", "page-title-changed"] : ["bookmark-added", "bookmark-removed", "bookmark-moved", "bookmark-title-changed", "bookmark-url-changed"];
    PlacesUtils.observers.addListener(events, ctx.refresh);
    stop = () => PlacesUtils.observers.removeListener(events, ctx.refresh);
  }
  view.addEventListener("unload", stop, { once: true });
  draw();
  return {
    search(q) {
      ctx.query = q.trim();
      ctx.refresh();
    },
    stop,
  };
}

/** Buttons that belong on the full page only. */
export async function pageActions(kind, win) {
  const { BookmarkHTMLUtils } = ChromeUtils.importESModule("resource://gre/modules/BookmarkHTMLUtils.sys.mjs");
  const pick = (mode, title, name) => new Promise(done => {
    const fp = Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
    fp.init(win.browsingContext, title, mode);
    fp.appendFilters(Ci.nsIFilePicker.filterHTML);
    fp.defaultString = name ?? "";
    fp.open(r => done(r == Ci.nsIFilePicker.returnCancel ? null : fp.file.path));
  });
  const parentGuid = PlacesUtils.bookmarks.toolbarGuid;
  return {
    bookmarks: [
      ["New bookmark", () => PlacesUIUtils.showBookmarkDialog({ action: "add", type: "bookmark", defaultInsertionPoint: new win.PlacesInsertionPoint({ parentGuid }) }, win)],
      ["New folder", async () => {
        const name = { value: "" };
        if (Services.prompt.prompt(win, "New folder", "Name", name, null, {}) && name.value.trim()) {
          await PlacesUtils.bookmarks.insert({ parentGuid, type: PlacesUtils.bookmarks.TYPE_FOLDER, title: name.value.trim() });
        }
      }],
      ["Import", async () => {
        const path = await pick(Ci.nsIFilePicker.modeOpen, "Import bookmarks");
        if (path) {
          await BookmarkHTMLUtils.importFromFile(path);
        }
      }],
      ["Export", async () => {
        const path = await pick(Ci.nsIFilePicker.modeSave, "Export bookmarks", "bookmarks.html");
        if (path) {
          await BookmarkHTMLUtils.exportToFile(path);
        }
      }],
    ],
    history: [["Clear browsing data", () => win.Sanitizer.showUI(win)]],
    downloads: [["Clear list", async () => (await Downloads.getList(Downloads.ALL)).removeFinished()]],
  }[kind];
}
