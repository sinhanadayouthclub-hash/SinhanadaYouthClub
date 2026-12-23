// In-site notifications only. They appear when someone visits the website.
// They are NOT emails or push messages (those need extra services, see README).
import { db, isConfigured, collection, getDocs, query, orderBy, limit } from "../firebase-init.js";
import { cached, fmtDateTime } from "./shared.js";
import { esc } from "../ui.js";

const SEEN = "sy:notifSeen";
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || "null") ?? d; } catch (e) { return d; } };

async function gather(loadFeed) {
  const now = Date.now(), regs = read("sy:myregs", []), regIds = new Set(regs.map((r) => r.eventId));
  const feed = await loadFeed().catch(() => ({}));
  const out = (feed.announcements || []).filter((a) => (!a.expiresAt || a.expiresAt > now) && (!a.eventId || regIds.has(a.eventId)))
    .map((a) => ({ title: a.title, body: a.body, at: a.at, kind: a.eventId ? "Event update" : "Announcement" }));
  const mem = read("sy:member", null);
  if (mem && mem.id) {
    const notes = await cached("notes:" + mem.id, 10 * 60e3, async () => {
      const s = await getDocs(query(collection(db, "memberNotes", mem.id, "items"), orderBy("createdAt", "desc"), limit(8)));
      return s.docs.map((d) => ({ title: d.data().title, body: d.data().body, at: d.data().createdAt ? d.data().createdAt.toMillis() : 0, kind: "Membership" }));
    }).catch(() => []);
    out.push(...notes);
  }
  regs.forEach((r) => out.push({ title: "Registered: " + r.title, body: "Your place is confirmed.", at: r.at, kind: "Registration" }));
  return out.sort((a, b) => b.at - a.at).slice(0, 20);
}

export async function initNotifications(root, { loadFeed }) {
  if (!isConfigured) return;
  const items = await gather(loadFeed);
  const seen = Number(localStorage.getItem(SEEN) || 0), unread = items.filter((i) => i.at > seen).length;
  const btn = document.createElement("button");
  btn.className = "bell"; btn.type = "button"; btn.setAttribute("aria-label", "Notifications" + (unread ? `, ${unread} new` : ""));
  btn.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M12 22a2.5 2.5 0 0 0 2.4-2h-4.8A2.5 2.5 0 0 0 12 22zm7-6V11a7 7 0 0 0-5-6.7V3a2 2 0 0 0-4 0v1.3A7 7 0 0 0 5 11v5l-2 2v1h18v-1z"/></svg>${unread ? `<span class="dot">${unread > 9 ? "9+" : unread}</span>` : ""}`;
  const dlg = document.createElement("dialog"); dlg.className = "notif";
  dlg.innerHTML = `<div class="notif-h"><strong>Notifications</strong><button type="button" class="lb-x2" aria-label="Close">×</button></div>
    ${items.length ? `<ul>${items.map((i) => `<li><span class="badge">${esc(i.kind)}</span><strong>${esc(i.title)}</strong>${i.body ? `<p>${esc(i.body)}</p>` : ""}<time>${esc(fmtDateTime(i.at))}</time></li>`).join("")}</ul>` : `<p class="muted pad">Nothing new right now.</p>`}
    <p class="notif-f">These are messages shown on this website. They are not emails or phone notifications.</p>`;
  document.body.append(btn, dlg);
  btn.onclick = () => { dlg.showModal(); localStorage.setItem(SEEN, String(Date.now())); const d = btn.querySelector(".dot"); if (d) d.remove(); btn.setAttribute("aria-label", "Notifications"); };
  dlg.addEventListener("click", (e) => { if (e.target === dlg || e.target.closest(".lb-x2")) dlg.close(); });
}
