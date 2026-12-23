import { db, doc } from "../firebase-init.js";
import { fmtDate, fmtDateTime } from "../site/shared.js";
import { imgOf } from "../site/media.js";

export const toLocal = (ms) => ms ? new Date(ms - new Date(ms).getTimezoneOffset() * 6e4).toISOString().slice(0, 16) : "";
export const fromLocal = (s) => s ? new Date(s).getTime() : null;
export const toDateInput = (ms) => ms ? new Date(ms - new Date(ms).getTimezoneOffset() * 6e4).toISOString().slice(0, 10) : "";
export const fromDateInput = (s) => s ? new Date(s + "T00:00").getTime() : null;
export const lines = (s, max = 50) => String(s || "").split("\n").map((x) => x.trim()).filter(Boolean).slice(0, max);

export function downloadCsv(name, rows) {
  const cell = (v) => { let t = String(v ?? ""); if (/^[=+\-@]/.test(t)) t = "'" + t; return '"' + t.replace(/"/g, '""') + '"'; };
  const blob = new Blob(["\ufeff" + rows.map((r) => r.map(cell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// The homepage reads ONE document (settings/homeFeed) instead of three collections.
// Each module rebuilds its slice from its own rows and writes it in the same batch as the change.
export const feedRef = () => doc(db, "settings", "homeFeed");
export const feedEvents = (rows) => rows.filter((e) => e.published && ["upcoming", "ongoing"].includes(e.status) && (e.date || 0) >= Date.now() - 864e5)
  .sort((a, b) => a.date - b.date).slice(0, 6)
  .map((e) => ({ id: e.id, title: e.title, meta: fmtDateTime(e.date) + (e.venue ? " · " + e.venue : ""), imageUrl: e.imageUrl || "", href: "events.html?id=" + e.id }));
export const feedNews = (rows) => rows.filter((n) => n.published).sort((a, b) => b.publishAt - a.publishAt).slice(0, 8)
  .map((n) => ({ id: n.id, title: n.title, excerpt: (n.excerpt || "").slice(0, 160), meta: fmtDate(n.publishAt), at: n.publishAt, imageUrl: n.imageUrl || imgOf(n.images), href: "news.html?id=" + n.id }));
export const feedProjects = (rows) => rows.filter((p) => p.published && p.featured).slice(0, 6)
  .map((p) => ({ id: p.id, title: p.title, meta: ({ planned: "Planned", ongoing: "Ongoing", completed: "Completed" })[p.status] || "", imageUrl: imgOf(p.images), href: "projects.html?id=" + p.id }));
