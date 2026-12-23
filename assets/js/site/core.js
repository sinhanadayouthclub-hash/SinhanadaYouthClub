import { db, isConfigured, doc, getDoc, collection, getDocs, query, where, limit } from "../firebase-init.js";
import { SITE_DEFAULTS, DEFAULT_MENU, itemHref, safeUrl, cached } from "./shared.js";
import { esc } from "../ui.js";

export { safeUrl, esc, isConfigured };
const strip = (d) => { const o = { ...d }; delete o.updatedAt; delete o.createdAt; return o; };

export async function loadSite() {
  if (!isConfigured) return SITE_DEFAULTS;
  try {
    return await cached("site", 10 * 60e3, async () => {
      const s = await getDoc(doc(db, "settings", "site"));
      if (!s.exists()) return SITE_DEFAULTS;
      const d = strip(s.data());
      return { ...SITE_DEFAULTS, ...d, sections: { ...SITE_DEFAULTS.sections, ...(d.sections || {}) } };
    });
  } catch (e) { console.warn(e); return SITE_DEFAULTS; }
}
export async function loadMenu() {
  if (!isConfigured) return DEFAULT_MENU;
  try {
    return await cached("menu", 10 * 60e3, async () => {
      const s = await getDoc(doc(db, "settings", "menu"));
      return s.exists() && Array.isArray(s.data().items) ? s.data().items : DEFAULT_MENU;
    });
  } catch (e) { return DEFAULT_MENU; }
}
export async function loadBanners() {
  if (!isConfigured) return [];
  return cached("banners", 5 * 60e3, async () => {
    const s = await getDocs(query(collection(db, "banners"), where("active", "==", true), limit(10)));
    return s.docs.map((d) => ({ id: d.id, ...strip(d.data()) }));
  });
}
// One small document holds the newest events/news/projects, so the homepage costs 1 read for all three.
export async function loadFeed() {
  if (!isConfigured) return {};
  return cached("feed", 5 * 60e3, async () => {
    const s = await getDoc(doc(db, "settings", "homeFeed"));
    return s.exists() ? strip(s.data()) : {};
  });
}

export const paras = (t) => String(t || "").split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)
  .map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join("");

const navList = (items, sub) => `<ul${sub ? ' class="sub"' : ""}>` + items.filter((i) => !i.hidden && !i.off).map((i) => {
  const href = itemHref(i);
  const kids = (i.children || []).filter((c) => !c.hidden && !c.off);
  const ext = i.kind === "url" && /^https?:/i.test(i.ref);
  const label = esc(i.label);
  const link = href ? `<a href="${esc(href)}"${ext ? ' target="_blank" rel="noopener"' : ""}>${label}</a>` : `<button type="button" class="grp">${label}</button>`;
  return kids.length
    ? `<li class="has-sub">${link}<button type="button" class="subtgl" aria-expanded="false" aria-label="Toggle ${label} submenu">▾</button>${navList(kids, true)}</li>`
    : `<li>${link}</li>`;
}).join("") + "</ul>";

export async function mountShell() {
  const root = document.getElementById("root");
  const [site, menu] = await Promise.all([loadSite(), loadMenu()]);
  const name = esc(site.clubName);
  const logoSrc = safeUrl(site.logoUrl) || "assets/images/logo.png";
  const logo = `<img src="${esc(logoSrc)}" alt="" class="brand-logo" referrerpolicy="no-referrer">`;
  if (!document.querySelector("link[rel=icon]")) { const l = document.createElement("link"); l.rel = "icon"; l.href = logoSrc; document.head.appendChild(l); }
  if (!document.querySelector("meta[name=theme-color]")) { const m = document.createElement("meta"); m.name = "theme-color"; m.content = "#0a2048"; document.head.appendChild(m); }
  const social = [["facebook","Facebook"],["instagram","Instagram"],["youtube","YouTube"],["tiktok","TikTok"]]
    .filter(([k]) => safeUrl(site[k])).map(([k, l]) => `<a href="${esc(safeUrl(site[k]))}" target="_blank" rel="noopener">${l}</a>`).join("");
  const quick = menu.filter((i) => !i.hidden && !i.off && itemHref(i)).map((i) => `<a href="${esc(itemHref(i))}">${esc(i.label)}</a>`).join("");

  root.innerHTML = `
    <a class="skip" href="#main">Skip to content</a>
    <header class="topbar"><button class="menu-btn" id="mbtn" aria-label="Open menu" aria-expanded="false" aria-controls="side">☰</button><strong>${name}</strong></header>
    <div class="side-hot" id="hot" aria-hidden="true"></div>
    <button class="side-handle" id="shandle" type="button" aria-label="Open menu" aria-expanded="false" aria-controls="side" title="Menu">☰</button>
    <aside class="side" id="side">
      <a class="brand" href="index.html">${logo}<span>${name}</span></a>
      <nav aria-label="Main">${navList(menu, false)}</nav>
    </aside>
    <div class="scrim" id="scrim"></div>
    <div class="page">
      <main id="main" tabindex="-1"></main>
      <footer class="foot">
        <div class="foot-grid">
          <div><strong>${name}</strong>${site.footerText ? `<p>${esc(site.footerText)}</p>` : ""}</div>
          ${quick ? `<div><strong>Explore</strong><div class="foot-links">${quick}</div></div>` : ""}
          ${(site.email || site.phone || site.address || social) ? `<div><strong>Contact</strong><div class="foot-links">
            ${site.email ? `<a href="mailto:${esc(site.email)}">${esc(site.email)}</a>` : ""}
            ${site.phone ? `<a href="tel:${esc(site.phone.replace(/[^\d+]/g, ""))}">${esc(site.phone)}</a>` : ""}
            ${site.address ? `<span>${esc(site.address)}</span>` : ""}${social}</div></div>` : ""}
        </div>
        <p class="copy">© ${new Date().getFullYear()} ${name}</p>
      </footer>
    </div>`;

  const cur = (location.pathname.split("/").pop() || "index.html") + location.search.replace(/&preview=1/, "");
  root.querySelectorAll(".side nav a[href]").forEach((a) => {
    if (a.getAttribute("href") === cur) {
      a.classList.add("active"); a.setAttribute("aria-current", "page");
      const p = a.closest(".has-sub"); if (p) { p.classList.add("open"); p.querySelector(".subtgl").setAttribute("aria-expanded", "true"); }
    }
  });
  const toggleMenu = (o) => { document.body.classList.toggle("menu-open", o); root.querySelector("#mbtn").setAttribute("aria-expanded", String(o)); };
  root.querySelector("#mbtn").onclick = () => toggleMenu(!document.body.classList.contains("menu-open"));
  root.querySelector("#scrim").onclick = () => toggleMenu(false);
  // Large screens: the side menu stays hidden until the mouse is moved to the left edge (or the ☰ tab is used).
  const side = root.querySelector("#side"), hot = root.querySelector("#hot"), handle = root.querySelector("#shandle"), wide = matchMedia("(min-width: 861px)");
  let pinned = false, timer = null;
  const setNav = (o) => { document.body.classList.toggle("nav-open", o); handle.setAttribute("aria-expanded", String(o)); };
  const peek = () => { if (wide.matches) { clearTimeout(timer); setNav(true); } };
  const unpeek = () => { if (wide.matches && !pinned) { clearTimeout(timer); timer = setTimeout(() => setNav(false), 350); } };
  [hot, handle, side].forEach((x) => { x.addEventListener("mouseenter", peek); x.addEventListener("mouseleave", unpeek); });
  handle.addEventListener("click", () => { pinned = !document.body.classList.contains("nav-open") || !pinned; setNav(pinned); });
  document.addEventListener("click", (e) => { if (pinned && !side.contains(e.target) && !handle.contains(e.target)) { pinned = false; setNav(false); } });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && wide.matches) { pinned = false; setNav(false); } });
  side.addEventListener("focusin", () => { if (wide.matches) setNav(true); });
  side.addEventListener("focusout", (e) => { if (wide.matches && !pinned && !side.contains(e.relatedTarget)) setNav(false); });
  root.querySelector(".side").addEventListener("click", (e) => {
    const b = e.target.closest(".subtgl, .grp");
    if (!b) return;
    const li = b.closest(".has-sub"); const open = li.classList.toggle("open");
    li.querySelector(".subtgl").setAttribute("aria-expanded", String(open));
  });
  const main = root.querySelector("#main");
  if (!isConfigured) main.innerHTML = `<div class="setup-note">This site is not connected to Firebase yet. Edit <code>assets/js/firebase-config.js</code> (see README).</div>`;
  import("./notifications.js").then((m) => m.initNotifications(root, { loadFeed })).catch(() => {});
  return { main, site, menu };
}
