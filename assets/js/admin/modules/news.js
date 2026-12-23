import { db, doc, getDocs, collection, query, orderBy, limit, writeBatch, serverTimestamp } from "../../firebase-init.js";
import { esc, toast, busy, confirmDialog } from "../../ui.js";
import { auditEntry } from "../session.js";
import { cacheClear, safeUrl, fmtDateTime } from "../../site/shared.js";
import { imageField, bindImageFields, adminSrc } from "../imagefield.js";
import { toLocal, fromLocal, lines, feedRef, feedNews } from "../util.js";
import { editorMarkup, bindEditor } from "../richeditor.js";
import { deleteByUrl } from "../../storage.js";

export const title = "News & articles";

export async function render(host, ctx) {
  const el = document.createElement("div"); host.appendChild(el);
  const snap = await getDocs(query(collection(db, "news"), orderBy("publishAt", "desc"), limit(100)));
  let rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const state = (n) => !n.published ? ["Draft", "off"] : n.publishAt > Date.now() ? ["Scheduled", "warn"] : ["Published", "live"];

  function list() {
    el.innerHTML = `<div class="page-head"><h1>News &amp; articles</h1><button class="btn primary" data-new>New article</button></div>
    <div class="card flush"><ul class="list">${rows.length ? rows.map((n) => { const [t, c] = state(n); return `<li><div class="li-main">${n.imageUrl ? `<img class="thumb" src="${esc(adminSrc(n.imageUrl))}" alt="">` : `<span class="thumb"></span>`}
      <div><strong>${esc(n.title)}</strong> <span class="tag ${c}">${t}</span><div class="muted small">${esc(fmtDateTime(n.publishAt))}</div></div></div>
      <div class="actions"><button class="btn ghost small" data-edit="${n.id}">Edit</button><button class="btn danger small" data-del="${n.id}">Delete</button></div></li>`; }).join("")
      : `<li class="empty">No articles yet.</li>`}</ul></div>`;
  }

  function edit(n) {
    const isNew = !n; n = n || { title: "", excerpt: "", content: "", imageUrl: "", images: [], layout: "banner", published: false, publishAt: Date.now() };
    el.innerHTML = `<div class="page-head"><h1>${isNew ? "New article" : "Edit article"}</h1></div><form id="f" class="card" novalidate>
      <label>Title *<input type="text" name="title" maxlength="160" value="${esc(n.title)}"></label>
      <label>Short summary (shown in lists)<textarea name="excerpt" rows="2" maxlength="300">${esc(n.excerpt)}</textarea></label>
      ${imageField("imageUrl", "Cover image", n.imageUrl || "")}
      <div id="rte">${editorMarkup("Article")}</div>
      <div class="card" style="margin-top:14px;background:#f7fafa"><strong>Photos for this article (optional, one or more)</strong>
        <label class="full" style="margin-top:8px">Photo links, one per line<textarea name="images" rows="4" placeholder="https://… or assets/images/photo.jpg or a Facebook photo link">${esc((n.images || []).join("\n"))}</textarea></label>
        <div class="field"><button type="button" class="btn ghost small" id="upbtn">Upload photos…</button><input type="file" id="upfile" accept="image/*" multiple hidden> <small class="muted">Added to the list above (needs Firebase Storage).</small></div>
        <label>Where to show them<select name="layout"><option value="banner" ${n.layout !== "story" ? "selected" : ""}>A sub banner in the middle of the article</option><option value="story" ${n.layout === "story" ? "selected" : ""}>Between the paragraphs, like a story book</option></select></label>
        <p class="small muted" style="margin:0">You can use normal image links, files in your repository, or <strong>Facebook</strong> links. A Facebook <em>photo or post page</em> link (from the ⋯ menu, Copy link) is shown as an embedded Facebook photo; it must be a public post. A <em>direct Facebook picture address</em> works for a while but Facebook makes it expire. For photos you want to keep, upload them or save them in your repository.</p></div>
      <div class="fgrid" style="margin-top:14px"><label>Publish date and time<input type="datetime-local" name="publishAt" value="${toLocal(n.publishAt)}"></label></div>
      <label class="check"><input type="checkbox" name="published" ${n.published ? "checked" : ""}> Published. A future date schedules it: it appears on the site once that time passes.</label>
      <div class="sticky-save"><button class="btn primary" type="submit">Save article</button><button class="btn ghost" type="button" data-back>Back</button></div></form>`;
    const form = el.querySelector("#f"); bindImageFields(form, "news");
    const rte = bindEditor(el.querySelector("#rte"), n.content);
    el.querySelector("[data-back]").onclick = list;
    el.querySelector("#upbtn").onclick = () => el.querySelector("#upfile").click();
    el.querySelector("#upfile").onchange = async (e) => {
      const { uploadPublicImage } = await import("../../storage.js"); const btn = el.querySelector("#upbtn"); btn.disabled = true; btn.textContent = "Uploading…";
      try { for (const f of e.target.files) { const u = await uploadPublicImage(f, "news"); form.images.value = (form.images.value.trim() + "\n" + u).trim(); } toast("Uploaded.", "ok"); }
      catch (x) { toast("Upload failed. Storage may not be enabled. Paste photo links instead.", "error"); }
      btn.disabled = false; btn.textContent = "Upload photos…"; e.target.value = "";
    };
    form.addEventListener("submit", async (e) => {
      e.preventDefault(); const fd = new FormData(form), g = (k) => String(fd.get(k) || "").trim();
      if (!g("title")) return toast("Enter a title.", "error");
      if (g("imageUrl") && !safeUrl(g("imageUrl"))) return toast("The cover image link is not valid.", "error");
      const content = rte.get(); if (!content.replace(/<[^>]*>/g, "").trim() && !/<img/.test(content)) return toast("Add some article content.", "error");
      const images = lines(g("images"), 12); if (images.some((u) => !safeUrl(u))) return toast("One of the photo links is not valid.", "error");
      const d = { title: g("title"), excerpt: g("excerpt"), imageUrl: g("imageUrl"), images, layout: g("layout") === "story" ? "story" : "banner", content, published: fd.has("published"), publishAt: fromLocal(g("publishAt")) || Date.now() };
      const btn = e.submitter; busy(btn, true, "Saving…");
      try {
        const ref = isNew ? doc(collection(db, "news")) : doc(db, "news", n.id);
        const next = rows.filter((r) => r.id !== ref.id).concat([{ id: ref.id, ...d }]).sort((a, b) => b.publishAt - a.publishAt);
        const batch = writeBatch(db);
        batch.set(ref, { ...d, updatedAt: serverTimestamp() });
        batch.set(feedRef(), { news: feedNews(next), updatedAt: serverTimestamp() }, { merge: true });
        batch.set(doc(collection(db, "auditLogs")), auditEntry(ctx.email, isNew ? "news.create" : "news.update", d.title, d.published ? "published" : "draft"));
        await batch.commit(); cacheClear(); rows = next; toast("Article saved.", "ok"); list();
      } catch (err) { toast(err.message, "error"); busy(btn, false); }
    });
  }

  el.addEventListener("click", async (e) => {
    if (e.target.closest("[data-new]")) return edit(null);
    const ed = e.target.closest("[data-edit]"); if (ed) return edit(rows.find((r) => r.id === ed.dataset.edit));
    const del = e.target.closest("[data-del]"); if (!del) return;
    const n = rows.find((r) => r.id === del.dataset.del);
    if (!(await confirmDialog({ title: "Delete article?", message: "“" + n.title + "” will be deleted permanently.", okText: "Delete article", danger: true }))) return;
    try {
      const next = rows.filter((r) => r.id !== n.id), batch = writeBatch(db);
      batch.delete(doc(db, "news", n.id));
      batch.set(feedRef(), { news: feedNews(next), updatedAt: serverTimestamp() }, { merge: true });
      batch.set(doc(collection(db, "auditLogs")), auditEntry(ctx.email, "news.delete", n.title));
      await batch.commit(); cacheClear(); if (n.imageUrl) deleteByUrl(n.imageUrl); (n.images || []).forEach((u) => deleteByUrl(u)); rows = next; toast("Article deleted.", "ok"); list();
    } catch (err) { toast(err.message, "error"); }
  });
  list();
}
