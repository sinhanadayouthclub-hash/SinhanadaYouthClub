import { db, doc, getDocs, collection, query, where, limit, writeBatch, serverTimestamp } from "../../firebase-init.js";
import { esc, toast, busy, confirmDialog } from "../../ui.js";
import { auditEntry } from "../session.js";
import { cacheClear, safeUrl } from "../../site/shared.js";
import { imageField, bindImageFields, adminSrc } from "../imagefield.js";
import { toLocal, fromLocal } from "../util.js";
import { deleteByUrl } from "../../storage.js";
import { openPayments } from "../payments.js";

export const title = "Support & payments";
const NO_END = 4102444800000;
const money = (n, c) => (c || "Rs.") + " " + Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 2 });
const ms = (r) => (r.createdAt && r.createdAt.toMillis ? r.createdAt.toMillis() : 0);

export async function render(host, ctx) {
  const el = document.createElement("div"); host.appendChild(el);
  const [cs, ts, ps] = await Promise.all([
    getDocs(query(collection(db, "campaigns"), limit(100))), getDocs(query(collection(db, "campaignTotals"), limit(200))),
    getDocs(query(collection(db, "contributions"), where("status", "==", "pending"), limit(500)))
  ]);
  let rows = cs.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => ms(b) - ms(a));
  const totals = Object.fromEntries(ts.docs.map((d) => [d.id, d.data()]));
  // payments waiting, grouped by the event or cause they are for
  const waiting = {};
  ps.docs.forEach((d) => { const r = d.data(), k = r.targetId; (waiting[k] = waiting[k] || { type: r.targetType, id: k, title: r.targetTitle || "(unnamed)", n: 0, sum: 0 }); waiting[k].n++; waiting[k].sum += r.amount; });
  let stop = null; const leave = () => { if (stop) { stop(); stop = null; } };
  const log = (b, a, t, d) => b.set(doc(collection(db, "auditLogs")), auditEntry(ctx.email, a, t, d));

  function list() {
    leave();
    const w = Object.values(waiting);
    el.innerHTML = `<div class="page-head"><h1>Support &amp; payments</h1><button class="btn primary" data-new>New cause</button></div>
    ${w.length ? `<h2>Payments waiting</h2><div class="card flush"><ul class="list">${w.map((x) => `<li><div><strong>${esc(x.title)}</strong> <span class="tag">${x.type === "event" ? "Event" : "Cause"}</span><div class="muted small">${x.n} waiting · ${esc(money(x.sum))}</div></div><button class="btn primary small" data-pay="${esc(x.id)}">Review</button></li>`).join("")}</ul></div>` : `<p class="muted">No payments are waiting.</p>`}
    <h2>Causes</h2>
    <p class="muted">A cause is anything people can pay or donate to: a project, a fund, a fee, an emergency. It does not have to be an event. For payments inside an event, switch on “Payment or donation” in that event. Add Support Us to the menu with Navigation menu → Add missing standard pages.</p>
    <div class="card flush"><ul class="list">${rows.length ? rows.map((c) => { const t = totals[c.id] || {}, isOpen = c.active && Date.now() < (c.deadline || NO_END); return `<li><div class="li-main">${c.imageUrl ? `<img class="thumb" src="${esc(adminSrc(c.imageUrl))}" alt="">` : `<span class="thumb"></span>`}
      <div><strong>${esc(c.title)}</strong> <span class="tag ${c.published ? "live" : "off"}">${c.published ? "Published" : "Draft"}</span> <span class="tag ${isOpen ? "live" : "off"}">${isOpen ? "Open" : "Closed"}</span>
      <div class="muted small">${esc(money(t.confirmed, c.currency))} received${c.target ? " of " + esc(money(c.target, c.currency)) : ""} · ${t.count || 0} payment(s)</div></div></div>
      <div class="actions"><button class="btn ghost small" data-pay="${c.id}">Payments</button><button class="btn ghost small" data-edit="${c.id}">Edit</button><button class="btn danger small" data-del="${c.id}">Delete</button></div></li>`; }).join("")
      : `<li class="empty">No causes yet.</li>`}</ul></div>`;
  }

  function edit(c) {
    leave();
    const isNew = !c; c = c || { title: "", description: "", imageUrl: "", kind: "donation", currency: "Rs.", target: 0, minAmount: 0, deadline: NO_END, note: "", published: false, active: true };
    el.innerHTML = `<div class="page-head"><h1>${isNew ? "New cause" : "Edit cause"}</h1></div><form class="card" id="f" novalidate>
      <div class="fgrid"><label>Name of the cause *<input type="text" name="title" maxlength="140" value="${esc(c.title)}" placeholder="for example Flood relief, Annual fee, New sports kit"></label>
        <label>Type<select name="kind"><option value="donation" ${c.kind === "donation" ? "selected" : ""}>Donation (people give what they like)</option><option value="payment" ${c.kind === "payment" ? "selected" : ""}>Payment (a fee or a purchase)</option></select></label>
        <label>Minimum amount per payment (0 = any amount)<input type="number" name="minAmount" min="0" step="0.01" value="${c.minAmount || 0}"></label>
        <label>Goal amount (0 = no goal)<input type="number" name="target" min="0" step="0.01" value="${c.target || 0}"></label>
        <label>Currency label<input type="text" name="currency" maxlength="8" value="${esc(c.currency || "Rs.")}"></label>
        <label>Closes on (optional)<input type="datetime-local" name="deadline" value="${c.deadline && c.deadline < NO_END ? toLocal(c.deadline) : ""}"></label>
        <label class="full">What is it for?<textarea name="description" rows="5" maxlength="4000">${esc(c.description)}</textarea></label>
        <label class="full">Payment instructions (optional)<textarea name="note" rows="2" maxlength="400" placeholder="for example Write your name in the transfer reference">${esc(c.note)}</textarea></label></div>
      ${imageField("imageUrl", "Picture", c.imageUrl || "")}
      <p class="small muted">People can pay more than the minimum, and the same person can pay more than once. Bank details come from Site settings.</p>
      <label class="check"><input type="checkbox" name="active" ${c.active ? "checked" : ""}> Accepting payments</label>
      <label class="check" style="margin-top:8px"><input type="checkbox" name="published" ${c.published ? "checked" : ""}> Published (visible on the website)</label>
      <div class="sticky-save"><button class="btn primary" type="submit">Save</button><button class="btn ghost" type="button" data-back>Back</button></div></form>`;
    const form = el.querySelector("#f"); bindImageFields(form, "support");
    el.querySelector("[data-back]").onclick = list;
    form.addEventListener("submit", async (e) => {
      e.preventDefault(); const fd = new FormData(form), g = (k) => String(fd.get(k) || "").trim();
      if (!g("title")) return toast("Enter the name of the cause.", "error");
      const deadline = fromLocal(g("deadline")) || NO_END;
      if (g("imageUrl") && !safeUrl(g("imageUrl"))) return toast("The picture link is not valid.", "error");
      const data = { title: g("title"), kind: g("kind"), minAmount: Math.max(0, Number(g("minAmount")) || 0), target: Math.max(0, Number(g("target")) || 0), currency: g("currency") || "Rs.", deadline, description: g("description"), note: g("note"), imageUrl: g("imageUrl"), active: fd.has("active"), published: fd.has("published"), updatedAt: serverTimestamp() };
      const btn = e.submitter; busy(btn, true, "Saving…");
      try {
        const ref = isNew ? doc(collection(db, "campaigns")) : doc(db, "campaigns", c.id), b = writeBatch(db);
        b.set(ref, isNew ? { ...data, createdAt: serverTimestamp() } : data, { merge: !isNew });
        log(b, isNew ? "campaign.create" : "campaign.update", data.title); await b.commit(); cacheClear();
        const keep = rows.find((r) => r.id === ref.id); rows = rows.filter((r) => r.id !== ref.id).concat([{ ...(keep || {}), ...data, id: ref.id, createdAt: keep ? keep.createdAt : null }]);
        toast("Saved.", "ok"); list();
      } catch (err) { toast(err.message, "error"); busy(btn, false); }
    });
  }

  el.addEventListener("click", async (e) => {
    if (e.target.closest("[data-new]")) return edit(null);
    const ed = e.target.closest("[data-edit]"); if (ed) return edit(rows.find((r) => r.id === ed.dataset.edit));
    const py = e.target.closest("[data-pay]");
    if (py) { const id = py.dataset.pay, c = rows.find((r) => r.id === id), w = waiting[id];
      stop = await openPayments(el, ctx, { type: c ? "cause" : (w ? w.type : "event"), id, title: c ? c.title : (w ? w.title : "Payments"), currency: c ? c.currency : "Rs." }, () => { stop = null; delete waiting[id]; list(); }).catch((x) => { toast(x.message, "error"); return null; }); return; }
    const del = e.target.closest("[data-del]"); if (!del) return; const c = rows.find((r) => r.id === del.dataset.del);
    try {
      const any = await getDocs(query(collection(db, "contributions"), where("targetId", "==", c.id), limit(1)));
      if (!any.empty) return toast("There are payments waiting for this cause. Confirm or reject them first.", "warn");
      if (!(await confirmDialog({ title: "Delete cause?", message: "“" + c.title + "” and its running total will be deleted permanently.", okText: "Delete", danger: true }))) return;
      const b = writeBatch(db); b.delete(doc(db, "campaigns", c.id)); b.delete(doc(db, "campaignTotals", c.id)); log(b, "campaign.delete", c.title); await b.commit(); cacheClear();
      if (c.imageUrl) deleteByUrl(c.imageUrl); rows = rows.filter((r) => r.id !== c.id); toast("Deleted.", "ok"); list();
    } catch (err) { toast(err.message, "error"); }
  });
  list();
}
