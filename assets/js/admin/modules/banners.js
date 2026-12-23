import { db, doc, collection, getDocs, query, limit, writeBatch } from "../../firebase-init.js";
import { esc, toast, busy, confirmDialog } from "../../ui.js";
import { auditEntry } from "../session.js";
import { cacheClear, safeUrl } from "../../site/shared.js";
import { imageField, bindImageFields, adminSrc } from "../imagefield.js";
import { deleteByUrl } from "../../storage.js";

export const title = "Banners";
const toLocal = (ms) => ms ? new Date(ms - new Date(ms).getTimezoneOffset() * 6e4).toISOString().slice(0, 16) : "";
const status = (b) => { const n = Date.now();
  if (!b.active) return ["Off", "off"]; if (b.startAt && n < b.startAt) return ["Scheduled", "warn"];
  if (b.expiresAt && n >= b.expiresAt) return ["Expired", "off"]; return ["Live", "live"]; };

export async function render(host, ctx) {
  const el = document.createElement("div"); host.appendChild(el); // own container: listeners die with it
  const snap = await getDocs(query(collection(db, "banners"), limit(100)));
  let rows = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (a.order || 0) - (b.order || 0));

  const list = () => {
    el.innerHTML = `<div class="page-head"><h1>Banners</h1><button class="btn primary" data-new>New banner</button></div>
    <p class="muted">Live banners rotate in the 3:1 hero on the homepage. With none live, the homepage shows a default gradient.</p>
    <div class="card flush"><ul class="list">${rows.length ? rows.map((b) => { const [t, c] = status(b); return `
      <li><div class="li-main">${b.imageUrl ? `<img class="thumb" src="${esc(adminSrc(b.imageUrl))}" alt="">` : `<span class="thumb"></span>`}
        <div><strong>${esc(b.title || "(No title)")}</strong> <span class="tag ${c}">${t}</span>
        <div class="muted small">${b.expiresAt ? "Expires " + new Date(b.expiresAt).toLocaleString() : "No expiry"} · order ${b.order || 0}</div></div></div>
        <div class="actions"><button class="btn ghost small" data-edit="${b.id}">Edit</button><button class="btn danger small" data-del="${b.id}">Delete</button></div></li>`; }).join("")
      : `<li class="empty">No banners yet. Create one to feature an event or announcement on the homepage.</li>`}</ul></div>`;
  };

  const form = (b) => {
    el.innerHTML = `<div class="page-head"><h1>${b.id ? "Edit banner" : "New banner"}</h1></div>
    <form class="card" id="f" novalidate>
      <div class="fgrid"><label>Title<input type="text" name="title" maxlength="120" value="${esc(b.title)}"></label>
        <label>Subtitle<input type="text" name="subtitle" maxlength="200" value="${esc(b.subtitle)}"></label></div>
      ${imageField("imageUrl", "Banner image (3:1, for example 1800×600)", b.imageUrl || "")}
      <div class="fgrid"><label>Button link (optional)<input type="text" name="linkUrl" value="${esc(b.linkUrl)}" placeholder="https://… or about.html"></label>
        <label>Button text<input type="text" name="linkText" maxlength="40" value="${esc(b.linkText)}"></label>
        <label>Start showing (optional)<input type="datetime-local" name="startAt" value="${toLocal(b.startAt)}"></label>
        <label>Expires (optional)<input type="datetime-local" name="expiresAt" value="${toLocal(b.expiresAt)}"></label>
        <label>Display order (lowest first)<input type="number" name="order" value="${b.order || 0}"></label></div>
      <label class="check"><input type="checkbox" name="active" ${b.active !== false ? "checked" : ""}> Banner is on</label>
      <div class="sticky-save"><button class="btn primary" type="submit">Save banner</button><button class="btn ghost" type="button" data-cancel>Cancel</button></div></form>`;
    bindImageFields(el, "banners");
    el.querySelector("[data-cancel]").onclick = list;
    el.querySelector("#f").addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target), g = (k) => String(fd.get(k) || "").trim();
      const startAt = g("startAt") ? new Date(g("startAt")).getTime() : null, expiresAt = g("expiresAt") ? new Date(g("expiresAt")).getTime() : null;
      if (!g("title") && !g("imageUrl")) return toast("Add a title or an image.", "error");
      if (g("linkUrl") && !safeUrl(g("linkUrl"))) return toast("The button link is not valid.", "error");
      if (g("imageUrl") && !safeUrl(g("imageUrl"))) return toast("The image link is not valid.", "error");
      if (startAt && expiresAt && expiresAt <= startAt) return toast("Expiry must be after the start time.", "error");
      const ref = b.id ? doc(db, "banners", b.id) : doc(collection(db, "banners"));
      const data = { title: g("title"), subtitle: g("subtitle"), imageUrl: g("imageUrl"), linkUrl: g("linkUrl"), linkText: g("linkText"),
        startAt, expiresAt, order: Number(g("order")) || 0, active: fd.has("active") };
      const btn = e.submitter; busy(btn, true, "Saving…");
      try {
        const batch = writeBatch(db);
        batch.set(ref, data);
        batch.set(doc(collection(db, "auditLogs")), auditEntry(ctx.email, b.id ? "banner.update" : "banner.create", data.title || ref.id));
        await batch.commit(); cacheClear();
        rows = rows.filter((r) => r.id !== ref.id).concat([{ id: ref.id, ...data }]).sort((a, c) => (a.order || 0) - (c.order || 0));
        toast("Banner saved.", "ok"); list();
      } catch (err) { toast(err.message, "error"); busy(btn, false); }
    });
  };

  el.addEventListener("click", async (e) => {
    if (e.target.closest("[data-new]")) return form({});
    const ed = e.target.closest("[data-edit]"); if (ed) return form(rows.find((r) => r.id === ed.dataset.edit));
    const del = e.target.closest("[data-del]"); if (!del) return;
    const b = rows.find((r) => r.id === del.dataset.del);
    if (!(await confirmDialog({ title: "Delete banner?", message: "“" + (b.title || "Untitled") + "” will be removed from the homepage.", okText: "Delete banner", danger: true }))) return;
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, "banners", b.id));
      batch.set(doc(collection(db, "auditLogs")), auditEntry(ctx.email, "banner.delete", b.title || b.id));
      await batch.commit(); cacheClear(); if (b.imageUrl) deleteByUrl(b.imageUrl); rows = rows.filter((r) => r.id !== b.id); toast("Banner deleted.", "ok"); list();
    } catch (err) { toast(err.message, "error"); }
  });
  list();
}
