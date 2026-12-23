import { db, doc, getDocs, collection, query, orderBy, limit, writeBatch, serverTimestamp } from "../../firebase-init.js";
import { esc, toast, busy, confirmDialog } from "../../ui.js";
import { auditEntry } from "../session.js";
import { cacheClear, fmtDateTime } from "../../site/shared.js";
import { fromLocal, feedRef } from "../util.js";

export const title = "Announcements";
const feedAnn = (rows) => rows.filter((a) => !a.expiresAt || a.expiresAt > Date.now()).slice(0, 8)
  .map((a) => ({ id: a.id, title: a.title, body: a.body, at: a.at, expiresAt: a.expiresAt || null, eventId: a.eventId || "" }));

export async function render(host, ctx) {
  const el = document.createElement("div"); host.appendChild(el);
  const [as, es] = await Promise.all([
    getDocs(query(collection(db, "announcements"), orderBy("at", "desc"), limit(30))),
    getDocs(query(collection(db, "events"), orderBy("date", "desc"), limit(30)))
  ]);
  let rows = as.docs.map((d) => ({ id: d.id, ...d.data() }));
  const events = es.docs.map((d) => ({ id: d.id, title: d.data().title }));

  const draw = () => {
    el.innerHTML = `<h1>Announcements</h1>
    <p class="muted">These appear in the notification bell for visitors the next time they open the website. They are <strong>in-site notifications only</strong>, not emails or phone push messages.</p>
    <form class="card" id="f" novalidate>
      <div class="fgrid"><label>Send to<select name="target"><option value="">Everyone</option>${events.length ? `<optgroup label="People registered for an event (on the browser they registered with)">${events.map((e) => `<option value="${e.id}">${esc(e.title)}</option>`).join("")}</optgroup>` : ""}</select></label>
        <label>Stop showing after (optional)<input type="datetime-local" name="expiresAt"></label>
        <label class="full">Title *<input type="text" name="title" maxlength="100"></label>
        <label class="full">Message<textarea name="body" rows="3" maxlength="500"></textarea></label></div>
      <button class="btn primary" type="submit">Post announcement</button></form>
    <h2>Recent announcements</h2><div class="card flush"><ul class="list">${rows.length ? rows.map((a) => `<li><div><strong>${esc(a.title)}</strong> ${a.eventId ? `<span class="tag">Event update</span>` : ""}${a.expiresAt && a.expiresAt < Date.now() ? ' <span class="tag off">Expired</span>' : ""}
      <div class="muted small">${esc(a.body || "")}</div><div class="muted small">${esc(fmtDateTime(a.at))}</div></div><button class="btn danger small" data-del="${a.id}">Delete</button></li>`).join("") : `<li class="empty">No announcements yet.</li>`}</ul></div>`;
  };

  async function save(next, action, label) {
    const b = writeBatch(db);
    return { b, finish: async () => { b.set(feedRef(), { announcements: feedAnn(next), updatedAt: serverTimestamp() }, { merge: true }); b.set(doc(collection(db, "auditLogs")), auditEntry(ctx.email, action, label)); await b.commit(); cacheClear(); } };
  }

  el.addEventListener("submit", async (e) => {
    e.preventDefault(); const f = e.target, t = f.title.value.trim(); if (!t) return toast("Enter a title.", "error");
    const exp = fromLocal(f.expiresAt.value); if (exp && exp <= Date.now()) return toast("The stop time must be in the future.", "error");
    const btn = e.submitter; busy(btn, true, "Posting…");
    try {
      const ref = doc(collection(db, "announcements")), a = { title: t, body: f.body.value.trim(), at: Date.now(), expiresAt: exp, eventId: f.target.value };
      const next = [{ id: ref.id, ...a }, ...rows];
      const { b, finish } = await save(next, "announcement.create", t); b.set(ref, a); await finish();
      rows = next; toast("Announcement posted.", "ok"); draw();
    } catch (err) { toast(err.message, "error"); busy(btn, false); }
  });
  el.addEventListener("click", async (e) => {
    const d = e.target.closest("[data-del]"); if (!d) return; const a = rows.find((r) => r.id === d.dataset.del);
    if (!(await confirmDialog({ title: "Delete announcement?", message: "“" + a.title + "” will no longer be shown.", okText: "Delete", danger: true }))) return;
    try { const next = rows.filter((r) => r.id !== a.id); const { b, finish } = await save(next, "announcement.delete", a.title); b.delete(doc(db, "announcements", a.id)); await finish(); rows = next; toast("Deleted.", "ok"); draw(); }
    catch (err) { toast(err.message, "error"); }
  });
  draw();
}
