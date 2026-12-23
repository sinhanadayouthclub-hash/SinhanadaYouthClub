// Pending payments / donations for one event or one cause.
// "Confirm" saves the slip to this computer as "<payer> - <event or cause>.<ext>", adds the amount to the running total,
// then deletes the record and the slip file, so no space is used in Firestore or Storage afterwards.
import { db, doc, getDoc, getDocs, collection, query, where, limit, writeBatch, runTransaction, serverTimestamp } from "../firebase-init.js";
import { esc, toast, busy, confirmDialog } from "../ui.js";
import { auditEntry } from "./session.js";
import { slipUrl, downloadSlip, saveBlob, deleteByPath } from "../storage.js";

const money = (n, c) => (c || "Rs.") + " " + Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 2 });
const ms = (r) => (r.createdAt && r.createdAt.toMillis ? r.createdAt.toMillis() : 0);

// target = { type: "event" | "cause", id, title, currency }. Returns a function that stops this view's listeners.
export async function openPayments(el, ctx, target, onBack) {
  const abort = new AbortController();
  const stop = () => abort.abort();
  el.innerHTML = `<div class="page-head"><h1>Payments</h1><button class="btn ghost" data-pback>Back</button></div><p class="muted">Loading…</p>`;
  el.addEventListener("click", (e) => { if (e.target.closest("[data-pback]")) { stop(); onBack(); } }, { signal: abort.signal });
  const [snap, tot] = await Promise.all([
    getDocs(query(collection(db, "contributions"), where("targetId", "==", target.id), limit(500))),
    getDoc(doc(db, "campaignTotals", target.id)).catch(() => null)
  ]);
  let items = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => ms(a) - ms(b));
  let totals = tot && tot.exists() ? tot.data() : { confirmed: 0, count: 0, recent: [] };
  const cur = target.currency;

  const draw = () => {
    const sum = items.reduce((a, r) => a + r.amount, 0);
    el.innerHTML = `<div class="page-head"><div><h1>${esc(target.title)}</h1><p class="muted" style="margin:0">${items.length} waiting (${esc(money(sum, cur))}) · <strong>${esc(money(totals.confirmed, cur))}</strong> confirmed from ${totals.count || 0} payment(s) so far</p></div>
      <button class="btn ghost" data-pback>Back</button></div>
      <p class="muted small">When you press <strong>Confirm</strong>, the slip is saved to this computer as “name - ${esc(target.type === "event" ? "event" : "cause")} name”, the amount is added to the total, and the record and the slip are deleted from the website's storage.</p>
      <div class="card flush"><ul class="list">${items.length ? items.map((r) => `<li style="align-items:flex-start"><div><strong>${esc(r.name)}</strong> · ${esc(money(r.amount, cur))}${r.anonymous ? ' <span class="tag">Anonymous</span>' : ""}
        ${r.phone ? `<div class="small">${esc(r.phone)}</div>` : ""}${r.payRef ? `<div class="small">Reference: ${esc(r.payRef)}</div>` : ""}${r.message ? `<div class="small muted">“${esc(r.message)}”</div>` : ""}
        <div class="muted small">${r.createdAt ? r.createdAt.toDate().toLocaleString() : ""}${r.slipPath ? "" : " · no slip"}</div></div>
        <div class="actions">${r.slipPath ? `<button class="btn ghost small" data-pview="${esc(r.slipPath)}">View slip</button>` : ""}
          <button class="btn primary small" data-pconf="${r.id}">Confirm</button><button class="btn danger small" data-prej="${r.id}">Reject</button></div></li>`).join("") : `<li class="empty">No payments are waiting.</li>`}</ul></div>
      ${snap.size >= 500 ? `<p class="notice warn">Only the first 500 are shown. Confirm some to see more.</p>` : ""}`;
  };

  async function confirm(r, btn) {
    busy(btn, true, "Working…");
    try {
      const base = r.name + " - " + (r.targetTitle || target.title);
      let dl;
      if (r.slipPath) dl = await downloadSlip(r.slipPath, base);
      else {   // no slip: save a small text receipt so there is still a record
        const when = r.createdAt ? r.createdAt.toDate().toLocaleString() : "";
        const text = `Payment received\r\nFor: ${r.targetTitle || target.title}\r\nFrom: ${r.name}\r\nAmount: ${money(r.amount, cur)}\r\nReference: ${r.payRef || "-"}\r\nPhone: ${r.phone || "-"}\r\nSent: ${when}\r\nMessage: ${r.message || "-"}\r\n`;
        const fileName = base.replace(/[\\\\/:*?"<>|]/g, " ").trim().slice(0, 100) + ".txt";
        saveBlob(new Blob([text], { type: "text/plain;charset=utf-8" }), fileName); dl = { fileName, verified: true };
      }
      if (!dl.verified && !(await confirmDialog({ title: "Did the slip download?", message: "“" + dl.fileName + "” should now be in your Downloads folder. This browser could not confirm it. Delete the record and the slip from the website now? (To have this checked automatically, do the one-time setup in docs/PAYMENTS-SI.md.)", okText: "Yes, I have it. Delete" }))) { busy(btn, false); return; }
      const totRef = doc(db, "campaignTotals", target.id);
      await runTransaction(db, async (tx) => {
        const cur0 = await tx.get(totRef), t = cur0.exists() ? cur0.data() : { confirmed: 0, count: 0, recent: [] };
        tx.set(totRef, { confirmed: Math.round(((t.confirmed || 0) + r.amount) * 100) / 100, count: (t.count || 0) + 1,
          recent: r.anonymous ? (t.recent || []) : [r.name, ...(t.recent || []).filter((n) => n !== r.name)].slice(0, 30), updatedAt: serverTimestamp() });
        tx.delete(doc(db, "contributions", r.id));
        tx.set(doc(collection(db, "auditLogs")), auditEntry(ctx.email, "payment.confirm", r.targetTitle || target.title, r.name + " " + money(r.amount, cur) + (r.payRef ? " ref " + r.payRef : "")));
      });
      if (r.slipPath) await deleteByPath(r.slipPath);
      totals = { ...totals, confirmed: Math.round(((totals.confirmed || 0) + r.amount) * 100) / 100, count: (totals.count || 0) + 1 };
      items = items.filter((x) => x.id !== r.id); toast("Confirmed. “" + dl.fileName + "” was saved and the record was cleared.", "ok"); draw();
    } catch (err) { console.error(err); busy(btn, false); toast(err.code === "permission-denied" ? "Not allowed. Publish the latest firestore.rules and storage.rules." : "Could not finish: " + err.message, "error"); }
  }

  el.addEventListener("click", async (e) => {
    const v = e.target.closest("[data-pview]"); if (v) { try { window.open(await slipUrl(v.dataset.pview), "_blank", "noopener"); } catch (x) { toast("Could not open the slip.", "error"); } return; }
    const c = e.target.closest("[data-pconf]"); if (c) return confirm(items.find((x) => x.id === c.dataset.pconf), c);
    const j = e.target.closest("[data-prej]"); if (!j) return;
    const r = items.find((x) => x.id === j.dataset.prej);
    if (!(await confirmDialog({ title: "Reject this payment?", message: r.name + " (" + money(r.amount, cur) + ") will be deleted, together with the slip. Nothing is added to the total.", okText: "Reject and delete", danger: true }))) return;
    try {
      const b = writeBatch(db); b.delete(doc(db, "contributions", r.id));
      b.set(doc(collection(db, "auditLogs")), auditEntry(ctx.email, "payment.reject", r.targetTitle || target.title, r.name + " " + money(r.amount, cur)));
      await b.commit(); if (r.slipPath) await deleteByPath(r.slipPath);
      items = items.filter((x) => x.id !== r.id); toast("Rejected and deleted.", "ok"); draw();
    } catch (err) { toast(err.message, "error"); }
  }, { signal: abort.signal });
  draw();
  return stop;
}
