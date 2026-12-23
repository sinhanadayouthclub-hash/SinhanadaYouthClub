import { db, collection, getCountFromServer, getDocs, query, orderBy, limit, where } from "../../firebase-init.js";
import { esc, fmtTime } from "../../ui.js";

export const title = "Overview";

export async function render(el, ctx) {
  // 2 small reads: one aggregate count + the 5 newest audit entries.
  const safe = (p) => p.then((s) => s.data().count).catch(() => "–");
  const [count, pending, events, recent, pays] = await Promise.all([
    getCountFromServer(collection(db, "admins")),
    safe(getCountFromServer(query(collection(db, "membershipApplications"), where("status", "==", "pending")))),
    safe(getCountFromServer(collection(db, "events"))),
    getDocs(query(collection(db, "auditLogs"), orderBy("ts", "desc"), limit(5))),
    safe(getCountFromServer(query(collection(db, "contributions"), where("status", "==", "pending"))))
  ]);
  el.innerHTML = `
    <h1>Welcome back</h1>
    <p class="muted">Signed in as ${esc(ctx.email)}. Every admin has the same full access.</p>
    <div class="grid">
      <a class="stat" href="#/members"><span class="stat-n">${pending}</span><span>Applications waiting</span></a>
      <a class="stat" href="#/support"><span class="stat-n">${pays}</span><span>Payments waiting</span></a>
      <a class="stat" href="#/events"><span class="stat-n">${events}</span><span>Events</span></a>
      <a class="stat" href="#/admins"><span class="stat-n">${count.data().count}</span><span>Administrators</span></a>
    </div>
    <h2>Recent activity</h2>
    <div class="card flush">${recent.empty
      ? `<p class="empty">No admin actions have been logged yet. They appear here as soon as you make a change.</p>`
      : `<ul class="list">${recent.docs.map((d) => { const a = d.data();
          return `<li><div><strong>${esc(a.action)}</strong> ${a.target ? "· " + esc(a.target) : ""}<div class="muted small">${esc(a.actorEmail)}</div></div><time class="muted small">${fmtTime(a.ts)}</time></li>`; }).join("")}</ul>`}
    </div>
    <p><a href="#/audit">Open full audit log</a></p>`;
}
