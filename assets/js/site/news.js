import { db, isConfigured, doc, getDoc, getDocs, collection, query, where, orderBy, limit, startAfter } from "../firebase-init.js";
import { mountShell, esc, safeUrl } from "./core.js";
import { fmtDate } from "./shared.js";
import { sanitizeHtml } from "../sanitize.js";
import { img, imgOf, weave, bindBanners } from "./media.js";

const id = new URLSearchParams(location.search).get("id");
const PAGE = 9;

(async () => {
  const { main, site } = await mountShell();
  document.title = "News & Articles · " + site.clubName;
  if (!isConfigured) return;
  if (id) return detail(main, site);
  main.insertAdjacentHTML("beforeend", `<div class="section"><h1>News &amp; articles</h1><div id="grid" class="items"></div><p id="msg" class="muted"></p><p><button class="btn ghost" id="more" hidden>Load more</button></p></div>`);
  const grid = main.querySelector("#grid"), msg = main.querySelector("#msg"), more = main.querySelector("#more");
  let cur = null;
  const load = async () => {
    more.disabled = true;
    try {
      const snap = await getDocs(query(collection(db, "news"), where("published", "==", true), where("publishAt", "<=", Date.now()), orderBy("publishAt", "desc"), ...(cur ? [startAfter(cur)] : []), limit(PAGE)));
      grid.insertAdjacentHTML("beforeend", snap.docs.map((d) => { const n = d.data(), pic = safeUrl(n.imageUrl) || imgOf(n.images);
        return `<article class="item">${pic ? img(pic) : ""}
        <div class="item-b"><h3><a href="news.html?id=${encodeURIComponent(d.id)}">${esc(n.title)}</a></h3><p class="meta">${esc(fmtDate(n.publishAt))}</p>${n.excerpt ? `<p>${esc(n.excerpt)}</p>` : ""}</div></article>`; }).join(""));
      cur = snap.docs[snap.docs.length - 1] || cur; more.hidden = snap.size < PAGE;
      if (!grid.children.length) msg.textContent = "No articles have been published yet.";
    } catch (e) { msg.textContent = e.code === "failed-precondition" ? "News needs a one-time database index. See docs/PHASE3-SETUP.md (Indexes)." : "News could not be loaded."; console.error(e); more.hidden = true; }
    more.disabled = false;
  };
  more.onclick = load; load();
})();

async function detail(main, site) {
  let n = null;
  try { const s = await getDoc(doc(db, "news", id)); if (s.exists() && s.data().published && s.data().publishAt <= Date.now()) n = s.data(); } catch (e) {}
  if (!n) return main.insertAdjacentHTML("beforeend", `<div class="section narrow"><h1>Article not found</h1><p>This article does not exist or is not published yet.</p><a class="btn ghost" href="news.html">All news</a></div>`);
  document.title = n.title + " · " + site.clubName;
  main.insertAdjacentHTML("beforeend", `${n.imageUrl ? `<div class="page-hero">${img(safeUrl(n.imageUrl))}</div>` : ""}
    <article class="section narrow rich"><a href="news.html">← All news</a><h1>${esc(n.title)}</h1><p class="meta">${esc(fmtDate(n.publishAt))}</p>${weave(sanitizeHtml(n.content || ""), n.images, n.layout)}</article>`);
  bindBanners(main);
}
