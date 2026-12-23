import { mountShell, esc } from "./core.js";
import { loadGallery } from "./gallerysrc.js";
import { videoEmbed, safeUrl } from "./shared.js";

const PAGE = 24;
const MSG = {
  norepo: "The gallery could not work out which GitHub repository to read. Set <code>repo</code> in <code>assets/js/site/gallery-config.js</code>.",
  notfound: "The GitHub repository was not found. It must be public.",
  ratelimit: "GitHub is limiting requests right now. Please try again in a few minutes."
};

(async () => {
  const { main, site } = await mountShell();
  document.title = "Gallery · " + site.clubName;
  main.insertAdjacentHTML("beforeend", `<div class="section"><h1>Gallery</h1><div id="gbox"><div class="skeleton"></div></div></div>
    <dialog id="lb" class="lightbox"><button class="lb-x" aria-label="Close">×</button><button class="lb-nav prev" aria-label="Previous photo">‹</button><img alt=""><button class="lb-nav next" aria-label="Next photo">›</button><p></p></dialog>`);
  const box = main.querySelector("#gbox"), lb = main.querySelector("#lb");
  let data;
  try { data = await loadGallery(); }
  catch (e) { return box.innerHTML = `<p class="notice error">${MSG[e.code] || "The gallery could not be loaded."}</p>`; }
  if (!data.cats.length) return box.innerHTML = `<p class="muted">No photos yet. Photos will appear here soon.</p>`;

  let cat = data.cats[0], album = null, shown = PAGE, list = [], idx = 0;
  const shot = (p, i) => `<button class="shot-b" data-i="${i}"><img src="${esc(safeUrl(p.src))}" alt="${esc(p.name)}" loading="lazy"></button>`;
  const vid = (v) => { const e = v.url && videoEmbed(v.url);
    return `<figure class="vid">${e ? `<iframe src="${e}" title="${esc(v.title)}" loading="lazy" allow="encrypted-media; picture-in-picture" allowfullscreen></iframe>`
      : v.file ? `<video controls preload="none" src="${esc(safeUrl(v.file))}"></video>` : `<a class="btn ghost" href="${esc(safeUrl(v.url))}" target="_blank" rel="noopener">Watch video</a>`}<figcaption>${esc(v.title)}</figcaption></figure>`; };

  function draw() {
    const tabs = data.cats.length > 1 ? `<div class="tabs" role="tablist">${data.cats.map((c) => `<button role="tab" data-c="${esc(c.key)}" class="${c === cat ? "on" : ""}">${esc(c.name)}</button>`).join("")}</div>` : "";
    if (album) {
      list = album.photos;
      box.innerHTML = `${tabs}<p><button class="btn ghost small" data-back>← ${esc(cat.name)}</button> <strong>${esc(album.name)}</strong></p>
        <div class="shots">${list.slice(0, shown).map(shot).join("")}</div>${list.length > shown ? `<p><button class="btn ghost" data-more>Load more</button></p>` : ""}`;
      return;
    }
    list = cat.photos;
    box.innerHTML = `${tabs}
      ${cat.albums.length ? `<h2>Albums</h2><div class="items">${cat.albums.map((a, i) => `<article class="item"><button class="album-b" data-a="${i}"><img src="${esc(safeUrl(a.photos[0].src))}" alt="" loading="lazy"><div class="item-b"><h3>${esc(a.name)}</h3><p class="meta">${a.photos.length} photo${a.photos.length > 1 ? "s" : ""}</p></div></button></article>`).join("")}</div>` : ""}
      ${list.length ? `${cat.albums.length ? "<h2>Photos</h2>" : ""}<div class="shots">${list.slice(0, shown).map(shot).join("")}</div>${list.length > shown ? `<p><button class="btn ghost" data-more>Load more</button></p>` : ""}` : ""}
      ${cat.videos.length ? `<h2>Videos</h2><div class="vids">${cat.videos.map(vid).join("")}</div>` : ""}`;
  }
  const open = (i) => { idx = i; const p = list[i]; lb.querySelector("img").src = p.src; lb.querySelector("p").textContent = p.name; if (!lb.open) lb.showModal(); };

  box.addEventListener("click", (e) => {
    const c = e.target.closest("[data-c]"); if (c) { cat = data.cats.find((x) => x.key === c.dataset.c); album = null; shown = PAGE; return draw(); }
    const a = e.target.closest("[data-a]"); if (a) { album = cat.albums[+a.dataset.a]; shown = PAGE; return draw(); }
    if (e.target.closest("[data-back]")) { album = null; shown = PAGE; return draw(); }
    if (e.target.closest("[data-more]")) { shown += PAGE; return draw(); }
    const s = e.target.closest(".shot-b"); if (s) open(+s.dataset.i);
  });
  lb.addEventListener("click", (e) => {
    if (e.target === lb || e.target.closest(".lb-x")) return lb.close();
    if (e.target.closest(".prev")) open((idx - 1 + list.length) % list.length);
    if (e.target.closest(".next")) open((idx + 1) % list.length);
  });
  lb.addEventListener("keydown", (e) => { if (e.key === "ArrowLeft") open((idx - 1 + list.length) % list.length); if (e.key === "ArrowRight") open((idx + 1) % list.length); });
  draw();
})();
