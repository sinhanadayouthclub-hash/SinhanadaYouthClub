export const ROUTES = {
  home:    { label: "Home",       href: "index.html" },
  about:   { label: "About Us",   href: "about.html" },
  events:   { label: "Events & Programs",       href: "events.html" },
  projects: { label: "Projects & Achievements", href: "projects.html" },
  gallery:  { label: "Gallery",                 href: "gallery.html" },
  news:     { label: "News & Articles",         href: "news.html" },
  join:     { label: "Join Our Club",           href: "join.html" },
  support:  { label: "Support Us",              href: "support.html" },
  contact:  { label: "Contact Us",              href: "contact.html" }
};
export const RESERVED = ["admin","assets","firebase","index","about","contact","page","events","projects","gallery","news","join","404"];

export const SITE_DEFAULTS = {
  clubName: "Sihanada Youth Club", tagline: "Godagama South", logoUrl: "", coverUrl: "",
  welcomeTitle: "Welcome", welcomeText: "", objectives: [],
  aboutText: "", mission: "", vision: "",
  email: "", phone: "", whatsapp: "", address: "", mapUrl: "",
  facebook: "", instagram: "", youtube: "", tiktok: "", footerText: "",
  sections: { welcome: true, objectives: true, events: true, news: true, projects: true, join: true }
};

export const DEFAULT_MENU = [
  { id: "m-home", label: "Home", kind: "route", ref: "home" },
  { id: "m-about", label: "About Us", kind: "route", ref: "about" },
  { id: "m-events", label: "Events & Programs", kind: "route", ref: "events" },
  { id: "m-projects", label: "Projects & Achievements", kind: "route", ref: "projects" },
  { id: "m-gallery", label: "Gallery", kind: "route", ref: "gallery" },
  { id: "m-news", label: "News & Articles", kind: "route", ref: "news" },
  { id: "m-join", label: "Join Our Club", kind: "route", ref: "join" },
  { id: "m-support", label: "Support Us", kind: "route", ref: "support" },
  { id: "m-contact", label: "Contact Us", kind: "route", ref: "contact" }
];

export const uid = () => Math.random().toString(36).slice(2, 10);
export const slugify = (s) => String(s).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);

export function safeUrl(u) {
  u = String(u || "").trim();
  if (!u) return "";
  if (/^(https?:|mailto:|tel:|\/|\.\/|\.\.\/|#)/i.test(u)) return u;
  if (/^[a-z][a-z0-9+.-]*:/i.test(u)) return "";
  return u;
}

export function itemHref(it) {
  if (it.kind === "route") return ROUTES[it.ref] ? ROUTES[it.ref].href : null;
  if (it.kind === "page") return "page.html?p=" + encodeURIComponent(it.ref);
  if (it.kind === "url") return safeUrl(it.ref) || null;
  return null;
}

// Small localStorage cache so visitors do not re-read unchanged settings on every page view.
const PREFIX = "sy1:";
export async function cached(key, ttlMs, loader) {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (raw) { const { t, v } = JSON.parse(raw); if (Date.now() - t < ttlMs) return v; }
  } catch (e) {}
  const v = await loader();
  try { localStorage.setItem(PREFIX + key, JSON.stringify({ t: Date.now(), v })); } catch (e) {}
  return v;
}
export function cacheClear() {
  try { Object.keys(localStorage).filter((k) => k.startsWith(PREFIX)).forEach((k) => localStorage.removeItem(k)); } catch (e) {}
}

// ---- menu helpers (used by the admin Pages and Menu modules) ----
export function syncPageInMenu(items, page, inMenu) {
  let found = false;
  const out = JSON.parse(JSON.stringify(items));
  const visit = (list) => {
    for (let i = list.length - 1; i >= 0; i--) {
      const it = list[i];
      if (it.children && it.children.length) visit(it.children);
      if (it.kind === "page" && it.ref === page.slug) {
        found = true;
        if (!inMenu) { list.splice(i, 1, ...(it.children || [])); continue; }
        it.hidden = !page.published;
        it.label = it.label || page.title;
      }
    }
  };
  visit(out);
  if (inMenu && !found) out.push({ id: uid(), label: page.title, kind: "page", ref: page.slug, hidden: !page.published });
  return out;
}
export const menuHasPage = (items, slug) => items.some((it) => (it.kind === "page" && it.ref === slug) || menuHasPage(it.children || [], slug));

// ---- formatting / ids ----
export const fmtDate = (ms) => ms ? new Date(ms).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "";
export const fmtDateTime = (ms) => ms ? new Date(ms).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "";
export const rid = (n = 20) => { const a = new Uint8Array(n); crypto.getRandomValues(a); return [...a].map((b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join(""); };
export const emailKey = (e) => String(e).trim().toLowerCase().replace(/[^a-z0-9]/g, "_").slice(0, 120);
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export function videoEmbed(url) {
  const m = String(url || "").match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/|youtube\.com\/shorts\/)([\w-]{11})/);
  return m ? "https://www.youtube-nocookie.com/embed/" + m[1] : null;
}
