import {
  db, collection, doc, getDoc, getDocs, query, orderBy, limit, startAfter,
  documentId, writeBatch, serverTimestamp
} from "../../firebase-init.js";
import { esc, toast, confirmDialog, fmtTime, busy } from "../../ui.js";
import { auditEntry } from "../session.js";

export const title = "Administrators";
const PAGE = 25;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export async function render(el, ctx) {
  let rows = [];
  let cursor = null;
  let more = false;

  el.innerHTML = `
    <h1>Administrators</h1>
    <p class="muted">Everyone listed here has full, identical access to the whole admin panel. There are no limited roles.</p>
    <form class="card inline-form" id="add" novalidate>
      <label>Add administrator by email
        <input id="new-email" type="email" placeholder="name@example.com" autocomplete="off" required>
      </label>
      <button class="btn primary" type="submit">Add admin</button>
    </form>
    <p class="muted small">The person must then use “Activate your invited account” (or Google sign-in) on the admin sign-in page with this exact email and verify it.</p>
    <div class="card flush"><ul class="list" id="list"></ul>
      <div class="row center pad"><button class="btn ghost small" id="more" hidden>Load more</button></div></div>`;

  const listEl = el.querySelector("#list");
  const moreBtn = el.querySelector("#more");

  const draw = () => {
    listEl.innerHTML = rows.map((r) => `
      <li><div><strong>${esc(r.email)}</strong>${r.email === ctx.email ? ' <span class="tag">You</span>' : ""}
        <div class="muted small">${r.addedBy ? "Added by " + esc(r.addedBy) + " · " + fmtTime(r.addedAt) : "Initial administrator"}</div></div>
        <button class="btn danger small" data-remove="${esc(r.email)}" ${r.email === ctx.email ? "disabled title=\"You cannot remove yourself\"" : ""}>Remove</button></li>`).join("");
    moreBtn.hidden = !more;
  };

  async function load() {
    const q = cursor
      ? query(collection(db, "admins"), orderBy(documentId()), startAfter(cursor), limit(PAGE))
      : query(collection(db, "admins"), orderBy(documentId()), limit(PAGE));
    const snap = await getDocs(q);
    rows = rows.concat(snap.docs.map((d) => ({ email: d.id, ...d.data() })));
    cursor = snap.docs[snap.docs.length - 1] || cursor;
    more = snap.size === PAGE;
    draw();
  }
  await load();
  moreBtn.addEventListener("click", () => load().catch((e) => toast(e.message, "error")));

  el.querySelector("#add").addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = el.querySelector("#new-email");
    const email = input.value.trim().toLowerCase();
    const btn = e.submitter;
    if (!EMAIL_RE.test(email)) return toast("Enter a valid email address.", "error");
    busy(btn, true, "Adding…");
    try {
      const ref = doc(db, "admins", email);
      if ((await getDoc(ref)).exists()) return toast(email + " is already an admin.", "warn");
      const batch = writeBatch(db);
      batch.set(ref, { email, addedBy: ctx.email, addedAt: serverTimestamp() });
      batch.set(doc(collection(db, "auditLogs")), auditEntry(ctx.email, "admin.add", email));
      await batch.commit();
      rows.push({ email, addedBy: ctx.email, addedAt: null });
      rows.sort((a, b) => a.email.localeCompare(b.email));
      input.value = "";
      draw();
      toast("Added " + email + " as administrator.", "ok");
    } catch (err) {
      toast(err.code === "permission-denied" ? "Permission denied. Check your Firestore rules." : err.message, "error");
    } finally { busy(btn, false); }
  });

  listEl.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-remove]");
    if (!b) return;
    const email = b.dataset.remove;
    if (email === ctx.email) return;
    if (rows.length <= 1) return toast("You cannot remove the last administrator.", "error");
    const ok = await confirmDialog({
      title: "Remove administrator?",
      message: email + " will lose all admin access immediately. Their sign-in account is not deleted.",
      okText: "Remove admin", danger: true
    });
    if (!ok) return;
    busy(b, true, "Removing…");
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, "admins", email));
      batch.set(doc(collection(db, "auditLogs")), auditEntry(ctx.email, "admin.remove", email));
      await batch.commit();
      rows = rows.filter((r) => r.email !== email);
      draw();
      toast("Removed " + email + ".", "ok");
    } catch (err) {
      busy(b, false);
      toast(err.message, "error");
    }
  });
}
