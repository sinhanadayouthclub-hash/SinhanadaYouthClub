import { db, doc, getDoc, getDocs, collection, query, orderBy, limit, where, writeBatch, increment, serverTimestamp } from "../../firebase-init.js";
import { esc, toast, busy, confirmDialog } from "../../ui.js";
import { auditEntry } from "../session.js";
import { cacheClear, safeUrl, uid, fmtDateTime } from "../../site/shared.js";
import { imageField, bindImageFields, adminSrc } from "../imagefield.js";
import { toLocal, fromLocal, lines, downloadCsv, feedRef, feedEvents } from "../util.js";
import { slipUrl, deleteByUrl, deleteByPath } from "../../storage.js";
import { openPayments } from "../payments.js";

export const title = "Events";
const NO_CLOSE = 4102444800000;
const STATUSES = ["upcoming", "ongoing", "completed", "cancelled"];
const TYPES = [["text", "Text"], ["email", "Email"], ["phone", "Phone"], ["dropdown", "Dropdown"], ["radio", "Radio buttons"], ["checkbox", "Checkboxes"]];
const NEEDS_OPTS = ["dropdown", "radio", "checkbox"];

export async function render(host, ctx) {
  const el = document.createElement("div"); host.appendChild(el);
  const [es, ts] = await Promise.all([
    getDocs(query(collection(db, "events"), orderBy("date", "desc"), limit(100))),
    getDocs(query(collection(db, "eventTemplates"), limit(50)))
  ]);
  let rows = es.docs.map((d) => ({ id: d.id, ...d.data() }));
  let templates = ts.docs.map((d) => ({ id: d.id, ...d.data() }));

  let stopPay = null;
  function list() {
    if (stopPay) { stopPay(); stopPay = null; }
    el.innerHTML = `<div class="page-head"><h1>Events</h1><button class="btn primary" data-new>New event</button></div>
    <p class="muted">Create events, build custom registration forms and manage registrations.</p>
    <div class="card flush"><ul class="list">${rows.length ? rows.map((e) => `<li><div class="li-main">${e.imageUrl ? `<img class="thumb" src="${esc(adminSrc(e.imageUrl))}" alt="">` : `<span class="thumb"></span>`}
      <div><strong>${esc(e.title)}</strong> <span class="tag ${e.published ? "live" : "off"}">${e.published ? "Published" : "Draft"}</span> <span class="tag">${esc(e.status)}</span>
      <div class="muted small">${esc(fmtDateTime(e.date))}${e.venue ? " · " + esc(e.venue) : ""} · registration ${e.regEnabled ? "on" : "off"}</div></div></div>
      <div class="actions">${e.payment && e.payment.mode && e.payment.mode !== "none" ? `<button class="btn ghost small" data-pays="${e.id}">Payments</button>` : ""}<button class="btn ghost small" data-regs="${e.id}">Registrations</button><button class="btn ghost small" data-edit="${e.id}">Edit</button><button class="btn danger small" data-del="${e.id}">Delete</button></div></li>`).join("")
      : `<li class="empty">No events yet.</li>`}</ul></div>`;
  }

  // ---------- editor ----------
  function edit(ev) {
    const isNew = !ev;
    let e = ev || { title: "", description: "", date: null, endDate: null, venue: "", imageUrl: "", status: "upcoming", published: false, regEnabled: true, regOpenAt: 0, regCloseAt: NO_CLOSE, maxParticipants: 0, payment: { mode: "none", amount: "", note: "" }, form: [] };
    let fields = JSON.parse(JSON.stringify(e.form || []));
    const pay = e.payment || { mode: "none" };
    el.innerHTML = `<div class="page-head"><h1>${isNew ? "New event" : "Edit event"}</h1></div>
    ${isNew && templates.length ? `<div class="card" style="margin-bottom:14px"><label>Start from a template<select id="tpl"><option value="">Blank event</option>${templates.map((t) => `<option value="${t.id}">${esc(t.name)}</option>`).join("")}</select></label></div>` : ""}
    <form id="f" novalidate>
      <fieldset class="card"><legend>Details</legend><div class="fgrid">
        <label>Title *<input type="text" name="title" maxlength="140" value="${esc(e.title)}"></label>
        <label>Venue<input type="text" name="venue" maxlength="160" value="${esc(e.venue)}"></label>
        <label>Starts *<input type="datetime-local" name="date" value="${toLocal(e.date)}"></label>
        <label>Ends (optional)<input type="datetime-local" name="endDate" value="${toLocal(e.endDate)}"></label>
        <label>Status<select name="status">${STATUSES.map((s) => `<option ${e.status === s ? "selected" : ""}>${s}</option>`).join("")}</select></label>
        <label class="full">Description<textarea name="description" rows="5" maxlength="4000">${esc(e.description)}</textarea></label></div>
        ${imageField("imageUrl", "Cover image", e.imageUrl || "")}
        <label class="check"><input type="checkbox" name="published" ${e.published ? "checked" : ""}> Published (visible on the website)</label></fieldset>
      <fieldset class="card"><legend>Registration</legend><label class="check"><input type="checkbox" name="regEnabled" ${e.regEnabled ? "checked" : ""}> Registration is on</label>
        <div class="fgrid" style="margin-top:12px"><label>Opens (optional)<input type="datetime-local" name="regOpenAt" value="${toLocal(e.regOpenAt || null)}"></label>
        <label>Closes (optional)<input type="datetime-local" name="regCloseAt" value="${e.regCloseAt && e.regCloseAt < NO_CLOSE ? toLocal(e.regCloseAt) : ""}"></label>
        <label>Maximum participants (0 = no limit)<input type="number" name="maxParticipants" min="0" value="${e.maxParticipants || 0}"></label></div></fieldset>
      <fieldset class="card"><legend>Payments and donations (optional)</legend><div class="fgrid">
        <label>Accept payments or donations?<select name="payMode"><option value="none" ${pay.mode === "none" ? "selected" : ""}>None</option><option value="payment" ${pay.mode === "payment" ? "selected" : ""}>Payment</option><option value="donation" ${pay.mode === "donation" ? "selected" : ""}>Donation</option></select></label>
        <label>Payment name (for example Registration fee, Lunch)<input type="text" name="payName" maxlength="80" value="${esc(pay.name)}"></label>
        <label>Minimum amount (0 = any amount)<input type="number" name="payMin" min="0" step="0.01" value="${pay.min || 0}"></label>
        <label class="full">Note shown to participants<textarea name="payNote" rows="2" maxlength="400">${esc(pay.note)}</textarea></label></div>
        <p class="muted small">On the event page people get a separate Pay or Donate form (not part of registration). They can pay more than the minimum, can pay more than once, and can send a slip (photo or PDF, up to 5 MB, needs Firebase Storage). You review them under Payments. Bank details come from Site settings.</p></fieldset>
      <fieldset class="card"><legend>Registration form</legend><p class="muted small">Name and email are always asked. Add any extra questions below.</p>
        <div id="fb"></div>
        <div class="fgrid" style="margin-top:12px"><label>Question<input type="text" id="nf-label" maxlength="120"></label>
          <label>Type<select id="nf-type">${TYPES.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select></label>
          <label class="full" id="nf-optwrap" hidden>Options (one per line)<textarea id="nf-opts" rows="3"></textarea></label></div>
        <label class="check"><input type="checkbox" id="nf-req"> Required</label>
        <button type="button" class="btn ghost small" id="nf-add" style="margin-top:8px">Add question</button></fieldset>
      <div class="sticky-save"><button class="btn primary" type="submit">Save event</button><button class="btn ghost" type="button" id="tplsave">Save as template</button><button class="btn ghost" type="button" data-back>Back to events</button></div>
    </form>`;
    const form = el.querySelector("#f");
    bindImageFields(form, "events");
    const fb = el.querySelector("#fb");
    const drawFields = () => { fb.innerHTML = fields.length ? fields.map((f, i) => `<div class="mrow" data-i="${i}" style="margin-bottom:6px"><strong>${esc(f.label)}</strong>
      <span class="kind">${esc(f.type)}${f.required ? ", required" : ""}${(f.options || []).length ? ": " + esc(f.options.join(" / ")) : ""}</span>
      <span class="tools"><button type="button" class="btn ghost tiny" data-m="up" ${i ? "" : "disabled"}>↑</button><button type="button" class="btn ghost tiny" data-m="down" ${i < fields.length - 1 ? "" : "disabled"}>↓</button><button type="button" class="btn danger tiny" data-m="del">Remove</button></span></div>`).join("")
      : `<p class="muted small">No extra questions yet.</p>`; };
    drawFields();
    fb.addEventListener("click", (ev2) => { const b = ev2.target.closest("[data-m]"); if (!b) return; const i = +b.closest("[data-i]").dataset.i;
      if (b.dataset.m === "del") fields.splice(i, 1); else { const j = b.dataset.m === "up" ? i - 1 : i + 1; [fields[i], fields[j]] = [fields[j], fields[i]]; } drawFields(); });
    const typeSel = el.querySelector("#nf-type"); typeSel.onchange = () => el.querySelector("#nf-optwrap").hidden = !NEEDS_OPTS.includes(typeSel.value);
    el.querySelector("#nf-add").onclick = () => {
      const label = el.querySelector("#nf-label").value.trim(), type = typeSel.value, options = lines(el.querySelector("#nf-opts").value, 20);
      if (!label) return toast("Enter the question.", "error");
      if (["dropdown", "radio"].includes(type) && options.length < 2) return toast("Add at least two options.", "error");
      fields.push({ id: uid(), type, label, required: el.querySelector("#nf-req").checked, options: NEEDS_OPTS.includes(type) ? options : [] });
      el.querySelector("#nf-label").value = ""; el.querySelector("#nf-opts").value = ""; el.querySelector("#nf-req").checked = false; drawFields();
    };
    const tpl = el.querySelector("#tpl");
    if (tpl) tpl.onchange = () => { const t = templates.find((x) => x.id === tpl.value); if (!t) return;
      form.title.value = t.title || ""; form.venue.value = t.venue || ""; form.description.value = t.description || ""; form.maxParticipants.value = t.maxParticipants || 0;
      form.payMode.value = (t.payment || {}).mode || "none"; form.payName.value = (t.payment || {}).name || ""; form.payMin.value = (t.payment || {}).min || 0; form.payNote.value = (t.payment || {}).note || "";
      fields = JSON.parse(JSON.stringify(t.form || [])); drawFields(); toast("Template applied. Set the date and save.", "ok"); };

    const collect = () => {
      const fd = new FormData(form), g = (k) => String(fd.get(k) || "").trim();
      const date = fromLocal(g("date")); if (!g("title")) { toast("Enter the event title.", "error"); return null; } if (!date) { toast("Choose the start date and time.", "error"); return null; }
      const endDate = fromLocal(g("endDate")), regOpenAt = fromLocal(g("regOpenAt")) || 0, regCloseAt = fromLocal(g("regCloseAt")) || NO_CLOSE;
      if (endDate && endDate < date) { toast("The end must be after the start.", "error"); return null; }
      if (regCloseAt <= regOpenAt) { toast("Registration must close after it opens.", "error"); return null; }
      if (g("imageUrl") && !safeUrl(g("imageUrl"))) { toast("The cover image link is not valid.", "error"); return null; }
      return { title: g("title"), venue: g("venue"), description: g("description"), date, endDate, status: g("status"), imageUrl: g("imageUrl"), published: fd.has("published"),
        regEnabled: fd.has("regEnabled"), regOpenAt, regCloseAt, maxParticipants: Math.max(0, parseInt(g("maxParticipants")) || 0),
        payment: { mode: g("payMode"), name: g("payName"), min: Math.max(0, Number(g("payMin")) || 0), currency: "Rs.", note: g("payNote") }, form: fields };
    };

    el.querySelector("[data-back]").onclick = list;
    el.querySelector("#tplsave").onclick = async () => {
      const d = collect(); if (!d) return; const name = prompt("Template name", d.title); if (!name) return;
      const ref = doc(collection(db, "eventTemplates"));
      const t = { name: name.slice(0, 80), title: d.title, venue: d.venue, description: d.description, maxParticipants: d.maxParticipants, payment: d.payment, form: d.form };
      try { const b = writeBatch(db); b.set(ref, t); b.set(doc(collection(db, "auditLogs")), auditEntry(ctx.email, "eventTemplate.create", name)); await b.commit(); templates.push({ id: ref.id, ...t }); toast("Template saved.", "ok"); }
      catch (err) { toast(err.message, "error"); }
    };
    form.addEventListener("submit", async (s) => {
      s.preventDefault(); const d = collect(); if (!d) return;
      const btn = s.submitter; busy(btn, true, "Saving…");
      try {
        const ref = isNew ? doc(collection(db, "events")) : doc(db, "events", e.id);
        const next = rows.filter((r) => r.id !== ref.id).concat([{ id: ref.id, ...d }]).sort((a, b) => b.date - a.date);
        const batch = writeBatch(db);
        batch.set(ref, { ...d, updatedAt: serverTimestamp() });
        if (isNew) batch.set(doc(db, "eventCounts", ref.id), { count: 0 });
        batch.set(feedRef(), { events: feedEvents(next), updatedAt: serverTimestamp() }, { merge: true });
        batch.set(doc(collection(db, "auditLogs")), auditEntry(ctx.email, isNew ? "event.create" : "event.update", d.title, d.published ? "published" : "draft"));
        await batch.commit(); cacheClear(); rows = next; toast("Event saved.", "ok"); list();
      } catch (err) { toast(err.message, "error"); busy(btn, false); }
    });
  }

  // ---------- registrations ----------
  async function regs(ev) {
    el.innerHTML = `<div class="page-head"><h1>Registrations</h1><button class="btn ghost" data-back>Back to events</button></div><p class="muted">Loading…</p>`;
    el.querySelector("[data-back]").onclick = list;
    const [cs, rs] = await Promise.all([getDoc(doc(db, "eventCounts", ev.id)), getDocs(query(collection(db, "eventRegistrations"), where("eventId", "==", ev.id), limit(500)))]);
    let items = rs.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.createdAt ? b.createdAt.toMillis() : 0) - (a.createdAt ? a.createdAt.toMillis() : 0));
    const counter = cs.exists() ? cs.data().count : 0;
    const ans = (r) => (ev.form || []).map((f) => (r.answers || {})[f.id] ? `<span class="small"><strong>${esc(f.label)}:</strong> ${esc(r.answers[f.id])}</span>` : "").filter(Boolean).join("<br>");
    const draw = () => {
      el.innerHTML = `<div class="page-head"><div><h1>Registrations</h1><p class="muted" style="margin:0">${esc(ev.title)} · ${items.length} registered${ev.maxParticipants ? " of " + ev.maxParticipants + " places" : ""}${counter > items.length ? ` · ${counter - items.length} already archived` : ""}</p></div>
        <div class="actions"><button class="btn ghost" data-csv ${items.length ? "" : "disabled"}>Export CSV</button><button class="btn ghost" data-back>Back to events</button></div></div>
        <div class="card flush"><ul class="list">${items.length ? items.map((r) => `<li><div><strong>${esc(r.name)}</strong> <span class="muted small">${esc(r.email)}${r.phone ? " · " + esc(r.phone) : ""}</span><div>${ans(r)}</div>
          ${r.payRef ? `<div class="small">Payment reference: ${esc(r.payRef)}</div>` : ""}<div class="muted small">${r.createdAt ? r.createdAt.toDate().toLocaleString() : ""}</div></div>
          <div class="actions">${r.slipPath ? `<button class="btn ghost small" data-slip="${esc(r.slipPath)}">View slip</button>` : ""}<button class="btn danger small" data-rm="${esc(r.id)}">Remove</button></div></li>`).join("") : `<li class="empty">No registrations yet.</li>`}</ul></div>`;
      el.querySelector("[data-back]").onclick = list;
      const csv = el.querySelector("[data-csv]");
      if (csv) csv.onclick = () => downloadCsv("registrations-" + ev.id + ".csv", [["Name", "Email", "Phone", ...(ev.form || []).map((f) => f.label), "Payment reference", "Slip uploaded", "Registered at"],
        ...items.map((r) => [r.name, r.email, r.phone, ...(ev.form || []).map((f) => (r.answers || {})[f.id] || ""), r.payRef || "", r.slipPath ? "Yes" : "No", r.createdAt ? r.createdAt.toDate().toISOString() : ""])]);
      el.querySelectorAll("[data-slip]").forEach((b) => b.onclick = async () => { try { window.open(await slipUrl(b.dataset.slip), "_blank", "noopener"); } catch (x) { toast("Could not open the slip.", "error"); } });
      el.querySelectorAll("[data-rm]").forEach((b) => b.onclick = async () => {
        const r = items.find((x) => x.id === b.dataset.rm);
        if (!(await confirmDialog({ title: "Remove registration?", message: r.name + " will be removed and their place freed. This cannot be undone.", okText: "Remove", danger: true }))) return;
        try {
          const batch = writeBatch(db);
          batch.delete(doc(db, "eventRegistrations", r.id));
          batch.set(doc(db, "eventCounts", ev.id), { count: increment(-1) }, { merge: true });
          batch.set(doc(collection(db, "auditLogs")), auditEntry(ctx.email, "registration.remove", ev.title, r.email));
          await batch.commit(); if (r.slipPath) deleteByPath(r.slipPath); items = items.filter((x) => x.id !== r.id); toast("Registration removed.", "ok"); draw();
        } catch (err) { toast(err.message, "error"); }
      });
    };
    draw();
  }

  el.addEventListener("click", async (e) => {
    if (e.target.closest("[data-new]")) return edit(null);
    const ed = e.target.closest("[data-edit]"); if (ed) return edit(rows.find((r) => r.id === ed.dataset.edit));
    const py = e.target.closest("[data-pays]");
    if (py) { const ev = rows.find((r) => r.id === py.dataset.pays); stopPay = await openPayments(el, ctx, { type: "event", id: ev.id, title: ev.title, currency: (ev.payment && ev.payment.currency) || "Rs." }, () => { stopPay = null; list(); }).catch((x) => { toast(x.message, "error"); return null; }); return; }
    const rg = e.target.closest("[data-regs]"); if (rg) return regs(rows.find((r) => r.id === rg.dataset.regs)).catch((x) => toast(x.message, "error"));
    const del = e.target.closest("[data-del]"); if (!del) return;
    const ev = rows.find((r) => r.id === del.dataset.del);
    try {
      const c = await getDoc(doc(db, "eventCounts", ev.id)); const n = c.exists() ? c.data().count : 0;
      if (n > 0) return toast(`This event has ${n} registration(s). Mark it Cancelled or Completed instead. Registrations are kept until they are archived to Google Sheets.`, "warn");
      if (!(await confirmDialog({ title: "Delete event?", message: "“" + ev.title + "” will be deleted permanently.", okText: "Delete event", danger: true }))) return;
      const next = rows.filter((r) => r.id !== ev.id);
      const batch = writeBatch(db);
      batch.delete(doc(db, "events", ev.id)); batch.delete(doc(db, "eventCounts", ev.id));
      batch.set(feedRef(), { events: feedEvents(next), updatedAt: serverTimestamp() }, { merge: true });
      batch.set(doc(collection(db, "auditLogs")), auditEntry(ctx.email, "event.delete", ev.title));
      await batch.commit(); cacheClear(); if (ev.imageUrl) deleteByUrl(ev.imageUrl); rows = next; toast("Event deleted.", "ok"); list();
    } catch (err) { toast(err.message, "error"); }
  });
  list();
}
