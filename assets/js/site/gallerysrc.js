// Reads the gallery structure from GitHub (one request), no Firestore.
// Layout in the repository:
//   gallery/<tab>/photo.jpg              photos shown directly in that tab
//   gallery/<tab>/<album>/photo.jpg      each sub-folder becomes an album
//   gallery/<tab>/videos.txt             one video per line: "Title | https://youtu.be/..."  (or just the link)
//   gallery/<tab>/clip.mp4               video files are played on the page
import { galleryConfig } from "./gallery-config.js";

export const IMG = /\.(jpe?g|png|webp|gif|avif)$/i;
export const VID = /\.(mp4|webm)$/i;
const TTL = 10 * 60e3, KEY = "sy1:gallery";
const natural = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
const fail = (code, message) => Object.assign(new Error(message), { code });

// "03-summer_camp.jpg" -> "Summer camp"  (a leading number only controls the order)
export const pretty = (s) => {
  const t = String(s).replace(/\.[^./]+$/, "").replace(/^\d+[-_. ]+/, "").replace(/[-_]+/g, " ").trim();
  return t ? t[0].toUpperCase() + t.slice(1) : String(s);
};

export function detectRepo() {
  if (galleryConfig.repo) { const [owner, repo] = galleryConfig.repo.split("/"); return owner && repo ? { owner, repo } : null; }
  const h = location.hostname;
  if (!h.endsWith(".github.io")) return null;
  const owner = h.split(".")[0], seg = location.pathname.split("/").filter(Boolean)[0];
  return { owner, repo: seg && !/\.html?$/i.test(seg) && seg !== "admin" ? seg : owner + ".github.io" };
}
export const galleryFolder = () => String(galleryConfig.folder || "gallery").replace(/^\/+|\/+$/g, "");

function build(tree, folder) {
  const pre = folder + "/", cats = new Map(), lists = [];
  for (const n of tree) {
    if (n.type !== "blob" || !n.path.startsWith(pre)) continue;
    const parts = n.path.slice(pre.length).split("/"), file = parts.pop(), top = parts[0] || "";
    if (!cats.has(top)) cats.set(top, { key: top || "_", name: top ? pretty(top) : "Photos", photos: [], albums: new Map(), videos: [] });
    const c = cats.get(top), album = parts.slice(1).join("/");
    if (IMG.test(file)) { const p = { src: n.path, name: pretty(file), sort: file }; if (album) { if (!c.albums.has(album)) c.albums.set(album, []); c.albums.get(album).push(p); } else c.photos.push(p); }
    else if (VID.test(file)) c.videos.push({ title: pretty(file), file: n.path, sort: file });
    else if (file.toLowerCase() === "videos.txt") lists.push({ c, path: n.path });
  }
  return { cats, lists };
}

async function fetchStructure(root) {
  const r = detectRepo(); if (!r) throw fail("norepo", "Repository not found");
  const folder = galleryFolder();
  const res = await fetch(`https://api.github.com/repos/${r.owner}/${r.repo}/git/trees/${galleryConfig.branch || "HEAD"}?recursive=1`);
  if (res.status === 404) throw fail("notfound", "Repository not found or not public");
  if (res.status === 403 || res.status === 429) throw fail("ratelimit", "GitHub rate limit");
  if (!res.ok) throw fail("http", "GitHub returned " + res.status);
  const { cats, lists } = build((await res.json()).tree || [], folder);
  for (const l of lists.slice(0, 10)) {
    try {
      const txt = await (await fetch(root + l.path)).text();
      txt.split(/\r?\n/).map((x) => x.trim()).filter((x) => x && !x.startsWith("#")).forEach((line) => {
        const [a, b] = line.includes("|") ? line.split("|").map((x) => x.trim()) : ["", line];
        if (/^https:\/\//i.test(b)) l.c.videos.push({ title: a || "Video", url: b, sort: a || b });
      });
    } catch (e) { /* ignore a missing list */ }
  }
  const out = [...cats.values()].map((c) => ({
    key: c.key, name: c.name,
    photos: c.photos.sort((a, b) => natural(a.sort, b.sort)),
    albums: [...c.albums.entries()].sort((a, b) => natural(a[0], b[0])).map(([k, ph]) => ({ key: k, name: k.split("/").map(pretty).join(" / "), photos: ph.sort((a, b) => natural(a.sort, b.sort)) })),
    videos: c.videos.sort((a, b) => natural(a.sort, b.sort))
  })).filter((c) => c.photos.length || c.albums.length || c.videos.length).sort((a, b) => natural(a.key, b.key));
  return { repo: r, folder, cats: out };
}

// root: path from the current page to the site root ("" on public pages, "../" in /admin/)
export async function loadGallery({ root = "", force = false } = {}) {
  let cached = null;
  try { cached = JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) {}
  const sig = JSON.stringify([galleryConfig, location.hostname, location.pathname.split("/")[1]]);
  if (!force && cached && cached.sig === sig && Date.now() - cached.t < TTL) return cached.v;
  try {
    const v = await fetchStructure(root);
    try { localStorage.setItem(KEY, JSON.stringify({ t: Date.now(), sig, v })); } catch (e) {}
    return v;
  } catch (e) {
    if (cached && cached.sig === sig && e.code === "ratelimit") return cached.v;   // keep showing the last copy
    throw e;
  }
}
