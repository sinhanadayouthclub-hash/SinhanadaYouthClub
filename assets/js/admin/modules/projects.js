import { db, doc, getDocs, collection, query, limit, writeBatch, serverTimestamp } from "../../firebase-init.js";
import { esc, toast, busy, confirmDialog } from "../../ui.js";
import { auditEntry } from "../session.js";
import { cacheClear, safeUrl, fmtDate } from "../../site/shared.js";
import { imageField, bindImageFields, adminSrc } from "../imagefield.js";
import { toDateInput, fromDateInput, lines, feedRef, feedProjects } from "../util.js";
import { deleteByUrl } from "../../storage.js";

export const title = "Projects";
const ST = ["planned", "ongoing", "completed"];

export async function render(host, ctx) {
  const el = document.createElement("div"); host.appendChild(el);
  const [ps, ts] = await Promise.all([getDocs(query(collection(db, "projects"), limit(100))), getDocs(query(collection(db, "projectTemplates"), limit(50)))]);
  let rows = ps.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.startDate || 0) - (a.startDate || 0));
  let templates = ts.docs.map((d) => ({ id: d.id, ...d.data() }));

  const list = () => { el.innerHTML = `<div class="page-head"><h1>Projects &amp; achievements</h1><button class="btn primary" data-new>New project</button></div>
    <div class="card flush"><ul class="list">${rows.length ? rows.map((p) => `<li><div class="li-main">${(p.images || [])[0] ? `<img class="thumb" src="${esc(adminSrc(p.images[0]))}" alt="">` : `<span class="thumb"></span>`}
      <div><strong>${esc(p.title)}</strong> <span class="tag ${p.published ? "live" : "off"}">${p.published ? "Published" : "Draft"}</span> <span class="tag">${esc(p.status)}</span>${p.featured ? ' <span class="tag warn">Featured</span>' : ""}
      <div class="muted small">${p.startDate ? "Started " + esc(fmtDate(p.startDate)) : ""}</div></div></div>
      <div class="actions"><button class="btn ghost small" data-edit="${p.id}">Edit</button><button class="btn danger small" data-del="${p.id}">Delete</button></div></li>`).join("") : `<li class="empty">No projects yet.</li>`}</ul></div>`; };

  function edit(p) {
    const isNew = !p; p = p || { title: "", description: "", images: [], startDate: null, endDate: null, status: "planned", achievements: [], featured: false, published: false };
    el.innerHTML = `<div class="page-head"><h1>${isNew ? "New project" : "Edit project"}</h1></div>
    ${isNew && templates.length ? `<div class="card" style="margin-bottom:14px"><label>Start from a template<select id="tpl"><option value="">Blank project</option>${templates.map((t) => `<option value="${t.id}">${esc(t.name)}</option>`).join("")}</select></label></div>` : ""}
    <form id="f" class="card" novalidate><div class="fgrid"><label>Title *<input type="text" name="title" maxlength="140" value="${esc(p.title)}"></label>
      <label>Status<select name="status">${ST.map((s) => `<option ${p.status === s ? "selected" : ""}>${s}</option>`).join("")}</select></label>
      <label>Start date<input type="date" name="startDate" value="${toDateInput(p.startDate)}"></label><label>Completion date<input type="date" name="endDate" value="${toDateInput(p.endDate)}"></label>
      <label class="full">Description<textarea name="description" rows="5" maxlength="4000">${esc(p.description)}</textarea></label>
      <label class="full">Achievements (one per line)<textarea name="achievements" rows="4" maxlength="1500">${esc((p.achievements || []).join("\n"))}</textarea></label>
      <label class="full">Photo links (one or more, one per line; the first picture is the cover). Normal image links, repository files or Facebook photo/post links<textarea name="images" rows="4" placeholder="https://… or assets/images/photo.jpg or a Facebook photo link">${esc((p.images || []).join("\n"))}</textarea></label></div>
      <div id="up" class="field"><button type="button" class="btn ghost small" id="upbtn">Upload images…</button><input type="file" id="upfile" accept="image/*" multiple hidden> <small class="muted">Uploads are added to the list above (needs Firebase Storage).</small>
        <p class="small muted" style="margin:8px 0 0">A Facebook <em>photo or post page</em> link (⋯ menu, Copy link) is shown as an embedded Facebook photo and must be public. A <em>direct Facebook picture address</em> works for a while but Facebook makes it expire, so upload or save photos you want to keep.</p></div>
      <label class="check"><input type="checkbox" name="featured" ${p.featured ? "checked" : ""}> Featured on the homepage</label>
      <label class="check" style="margin-top:8px"><input type="checkbox" name="published" ${p.published ? "checked" : ""}> Published</label>
      <div class="sticky-save"><button class="btn primary" type="submit">Save project</button><button class="btn ghost" type="button" id="tplsave">Save as template</button><button class="btn ghost" type="button" data-back>Back</button></div></form>`;
    const form = el.querySelector("#f");
    el.querySelector("[data-back]").onclick = list;
    const tpl = el.querySelector("#tpl");
    if (tpl) tpl.onchange = () => { const t = templates.find((x) => x.id === tpl.value); if (!t) return; form.title.value = t.title || ""; form.description.value = t.description || ""; form.achievements.value = (t.achievements || []).join("\n"); form.status.value = t.status || "planned"; toast("Template applied.", "ok"); };
    el.querySelector("#upbtn").onclick = () => el.querySelector("#upfile").click();
    el.querySelector("#upfile").onchange = async (e) => {
      const { uploadPublicImage } = await import("../../storage.js"); const btn = el.querySelector("#upbtn"); btn.disabled = true; btn.textContent = "Uploading…";
      try { for (const f of e.target.files) { const u = await uploadPublicImage(f, "projects"); form.images.value = (form.images.value.trim() + "\n" + u).trim(); } toast("Uploaded.", "ok"); }
      catch (x) { toast("Upload failed. Storage may not be enabled. Paste image links instead.", "error"); }
      btn.disabled = false; btn.textContent = "Upload images…"; e.target.value = "";
    };
    const collect = () => {
      const fd = new FormData(form), g = (k) => String(fd.get(k) || "").trim();
      if (!g("title")) { toast("Enter the project title.", "error"); return null; }
      const images = lines(g("images"), 12); if (images.some((u) => !safeUrl(u))) { toast("One of the image links is not valid.", "error"); return null; }
      const startDate = fromDateInput(g("startDate")), endDate = fromDateInput(g("endDate"));
      if (startDate && endDate && endDate < startDate) { toast("Completion must be after the start date.", "error"); return null; }
      return { title: g("title"), description: g("description"), status: g("status"), startDate, endDate, achievements: lines(g("achievements"), 20), images, featured: fd.has("featured"), published: fd.has("published") };
    };
    el.querySelector("#tplsave").onclick = async () => {
      const d = collect(); if (!d) return; const name = prompt("Template name", d.title); if (!name) return;
      const ref = doc(collection(db, "projectTemplates")), t = { name: name.slice(0, 80), title: d.title, description: d.description, achievements: d.achievements, status: d.status };
      try { const b = writeBatch(db); b.set(ref, t); b.set(doc(collection(db, "auditLogs")), auditEntry(ctx.email, "projectTemplate.create", name)); await b.commit(); templates.push({ id: ref.id, ...t }); toast("Template saved.", "ok"); } catch (err) { toast(err.message, "error"); }
    };
    form.addEventListener("submit", async (e) => {
      e.preventDefault(); const d = collect(); if (!d) return; const btn = e.submitter; busy(btn, true, "Saving…");
      try {
        const ref = isNew ? doc(collection(db, "projects")) : doc(db, "projects", p.id);
        const next = rows.filter((r) => r.id !== ref.id).concat([{ id: ref.id, ...d }]).sort((a, b) => (b.startDate || 0) - (a.startDate || 0));
        const batch = writeBatch(db);
        batch.set(ref, { ...d, updatedAt: serverTimestamp() });
        batch.set(feedRef(), { projects: feedProjects(next), updatedAt: serverTimestamp() }, { merge: true });
        batch.set(doc(collection(db, "auditLogs")), auditEntry(ctx.email, isNew ? "project.create" : "project.update", d.title, d.published ? "published" : "draft"));
        await batch.commit(); cacheClear(); rows = next; toast("Project saved.", "ok"); list();
      } catch (err) { toast(err.message, "error"); busy(btn, false); }
    });
  }

  el.addEventListener("click", async (e) => {
    if (e.target.closest("[data-new]")) return edit(null);
    const ed = e.target.closest("[data-edit]"); if (ed) return edit(rows.find((r) => r.id === ed.dataset.edit));
    const del = e.target.closest("[data-del]"); if (!del) return; const p = rows.find((r) => r.id === del.dataset.del);
    if (!(await confirmDialog({ title: "Delete project?", message: "“" + p.title + "” will be deleted permanently.", okText: "Delete project", danger: true }))) return;
    try {
      const next = rows.filter((r) => r.id !== p.id), batch = writeBatch(db);
      batch.delete(doc(db, "projects", p.id));
      batch.set(feedRef(), { projects: feedProjects(next), updatedAt: serverTimestamp() }, { merge: true });
      batch.set(doc(collection(db, "auditLogs")), auditEntry(ctx.email, "project.delete", p.title));
      await batch.commit(); cacheClear(); (p.images || []).forEach((u) => deleteByUrl(u)); rows = next; toast("Project deleted.", "ok"); list();
    } catch (err) { toast(err.message, "error"); }
  });
  list();
}
