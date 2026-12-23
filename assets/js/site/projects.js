import { db, isConfigured, doc, getDoc, getDocs, collection, query, where, limit } from "../firebase-init.js";
import { mountShell, esc, paras } from "./core.js";
import { fmtDate } from "./shared.js";
import { img, imgOf, classify, banner, fbEmbed, bindBanners } from "./media.js";

const id = new URLSearchParams(location.search).get("id");
const ST = { planned: "Planned", ongoing: "Ongoing", completed: "Completed" };
const dates = (p) => [p.startDate && "Started " + fmtDate(p.startDate), p.endDate && "Completed " + fmtDate(p.endDate)].filter(Boolean).join(" · ");

(async () => {
  const { main, site } = await mountShell();
  document.title = "Projects & Achievements · " + site.clubName;
  if (!isConfigured) return;
  if (id) return detail(main, site);
  let rows = [];
  try {
    const snap = await getDocs(query(collection(db, "projects"), where("published", "==", true), limit(60)));
    rows = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.startDate || 0) - (a.startDate || 0));
  } catch (e) { console.error(e); }
  main.insertAdjacentHTML("beforeend", `<div class="section"><h1>Projects &amp; achievements</h1>${rows.length ? `<div class="items">${rows.map((p) => { const pic = imgOf(p.images); return `<article class="item">
    ${pic ? img(pic) : ""}<div class="item-b"><span class="badge ${esc(p.status)}">${ST[p.status] || ""}</span>
    <h3><a href="projects.html?id=${encodeURIComponent(p.id)}">${esc(p.title)}</a></h3><p class="meta">${esc(dates(p))}</p>
    ${(p.achievements || []).length ? `<p class="meta">${p.achievements.length} achievement${p.achievements.length > 1 ? "s" : ""}</p>` : ""}</div></article>`; }).join("")}</div>`
    : `<p class="muted">Projects will be listed here soon.</p>`}</div>`);
})();

async function detail(main, site) {
  let p = null;
  try { const s = await getDoc(doc(db, "projects", id)); if (s.exists() && s.data().published) p = s.data(); } catch (e) {}
  if (!p) return main.insertAdjacentHTML("beforeend", `<div class="section narrow"><h1>Project not found</h1><a class="btn ghost" href="projects.html">All projects</a></div>`);
  document.title = p.title + " · " + site.clubName;
  const items = (p.images || []).map(classify).filter((x) => x.url), pics = items.filter((x) => x.kind === "img").map((x) => x.url), fbs = items.filter((x) => x.kind === "fb");
  main.insertAdjacentHTML("beforeend", `<article class="section narrow"><a href="projects.html">← All projects</a>
    <p><span class="badge ${esc(p.status)}">${ST[p.status] || ""}</span></p><h1>${esc(p.title)}</h1><p class="meta">${esc(dates(p))}</p>
    ${banner(pics)}${paras(p.description)}
    ${(p.achievements || []).length ? `<h2>Achievements</h2><ul class="obj">${p.achievements.map((a) => `<li>${esc(a)}</li>`).join("")}</ul>` : ""}
    ${fbs.length ? `<h2>From Facebook</h2><div class="fb-row">${fbs.map((x) => fbEmbed(x.url)).join("")}</div>` : ""}</article>`);
  bindBanners(main);
}
