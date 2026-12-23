import { db, doc, getDoc, getDocs, collection, query, limit, writeBatch, serverTimestamp } from "../../firebase-init.js";
import { esc, toast, busy, confirmDialog, fmtTime } from "../../ui.js";
import { auditEntry } from "../session.js";
import { DEFAULT_MENU, RESERVED, slugify, cacheClear, safeUrl, syncPageInMenu, menuHasPage } from "../../site/shared.js";
import { sanitizeHtml } from "../../sanitize.js";
import { imageField, bindImageFields } from "../imagefield.js";
import { deleteByUrl } from "../../storage.js";

export const title = "Pages";
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const TOOLS = [["Bold","bold"],["Italic","italic"],["Heading","formatBlock:H2"],["Subheading","formatBlock:H3"],["Paragraph","formatBlock:P"],
  ["Bullets","insertUnorderedList"],["Numbers","insertOrderedList"],["Quote","formatBlock:BLOCKQUOTE"],["Link","link"],["Image","image"],["Divider","insertHorizontalRule"],["Clear format","removeFormat"]];

export async function render(host, ctx) {
  const el = document.createElement("div"); host.appendChild(el);
  const snap = await getDocs(query(collection(db, "pages"), limit(200)));
  let pages = snap.docs.map((d) => ({ slug: d.id, ...d.data() })).sort((a, b) => a.title.localeCompare(b.title));
  let menu = null;
  const loadMenu = async () => { if (menu) return menu; const s = await getDoc(doc(db, "settings", "menu")); menu = s.exists() && s.data().items ? s.data().items : DEFAULT_MENU; return menu; };

  function list() {
    el.innerHTML = `<div class="page-head"><h1>Pages</h1><button class="btn primary" data-new>New page</button></div>
    <p class="muted">Pages you create here appear on the website automatically. Use “Show in navigation menu” to list them, then fine-tune order and nesting under Navigation menu.</p>
    <div class="card flush"><ul class="list">${pages.length ? pages.map((p) => `
      <li><div><strong>${esc(p.title)}</strong> <span class="tag ${p.published ? "live" : "off"}">${p.published ? "Published" : "Draft"}</span>
        <div class="muted small">page.html?p=${esc(p.slug)} · updated ${fmtTime(p.updatedAt)}</div></div>
        <div class="actions"><button class="btn ghost small" data-edit="${esc(p.slug)}">Edit</button><button class="btn danger small" data-del="${esc(p.slug)}">Delete</button></div></li>`).join("")
      : `<li class="empty">No pages yet. Create one for programs, history, rules or anything else you want to publish.</li>`}</ul></div>`;
  }

  async function edit(p) {
    const isNew = !p;
    p = p || { title: "", slug: "", layout: "standard", heroUrl: "", description: "", content: "", published: false };
    const m = await loadMenu();
    const inMenu = isNew ? true : menuHasPage(m, p.slug);
    el.innerHTML = `<div class="page-head"><h1>${isNew ? "New page" : "Edit page"}</h1></div>
    <form id="f" novalidate class="card">
      <div class="fgrid">
        <label>Page title<input type="text" name="title" maxlength="120" value="${esc(p.title)}"></label>
        <label>Page address (slug)<input type="text" name="slug" maxlength="60" value="${esc(p.slug)}" ${isNew ? "" : "readonly"} placeholder="for example youth-camp"><small class="muted">${isNew ? "Lowercase letters, numbers and hyphens. Cannot be changed later." : "The address cannot be changed after creation."}</small></label>
        <label>Layout<select name="layout">
          <option value="standard" ${p.layout === "standard" ? "selected" : ""}>Standard (comfortable reading width)</option>
          <option value="wide" ${p.layout === "wide" ? "selected" : ""}>Wide (full content width)</option>
          <option value="banner" ${p.layout === "banner" ? "selected" : ""}>With banner image on top</option></select></label>
        <label>Search description (optional)<input type="text" name="description" maxlength="160" value="${esc(p.description)}"></label>
      </div>
      ${imageField("heroUrl", "Banner image (used by the banner layout)", p.heroUrl || "")}
      <span class="lbl">Content</span>
      <div class="tb" id="tb">${TOOLS.map(([l, c]) => `<button type="button" data-cmd="${c}">${l}</button>`).join("")}<button type="button" id="htmlbtn">Edit HTML</button></div>
      <div class="editor" id="ed" contenteditable="true" role="textbox" aria-multiline="true" aria-label="Page content"></div>
      <textarea class="htmlbox" id="html" hidden spellcheck="false"></textarea>
      <div style="margin-top:14px"><label class="check"><input type="checkbox" name="published" ${p.published ? "checked" : ""}> Published (visible to everyone)</label>
      <label class="check" style="margin-top:8px"><input type="checkbox" name="inMenu" ${inMenu ? "checked" : ""}> Show in navigation menu</label></div>
      <div class="sticky-save"><button class="btn primary" type="submit">Save page</button>
        <button class="btn ghost" type="submit" data-preview="1">Save and preview</button><button class="btn ghost" type="button" data-cancel>Back to pages</button></div>
    </form>`;
    const form = el.querySelector("#f"), ed = el.querySelector("#ed"), html = el.querySelector("#html");
    ed.innerHTML = sanitizeHtml(p.content || "");
    bindImageFields(form, "pages");
    const slugEl = form.elements.slug;
    if (isNew) { let touched = false; slugEl.addEventListener("input", () => touched = true); form.elements.title.addEventListener("input", (e) => { if (!touched) slugEl.value = slugify(e.target.value); }); }

    el.querySelector("#tb").addEventListener("mousedown", (e) => { if (e.target.closest("[data-cmd]")) e.preventDefault(); });
    el.querySelector("#tb").addEventListener("click", (e) => {
      const b = e.target.closest("[data-cmd]"); if (!b) return;
      const c = b.dataset.cmd; ed.focus();
      if (c === "link") { const u = prompt("Link address (https://… or a page such as about.html)"); if (u && safeUrl(u)) document.execCommand("createLink", false, u); }
      else if (c === "image") { const u = prompt("Image address (https://… or assets/images/photo.jpg)"); if (u && safeUrl(u)) document.execCommand("insertImage", false, u); }
      else if (c.startsWith("formatBlock:")) document.execCommand("formatBlock", false, c.split(":")[1]);
      else document.execCommand(c, false, null);
    });
    ed.addEventListener("paste", (e) => { e.preventDefault(); document.execCommand("insertText", false, e.clipboardData.getData("text/plain")); });
    el.querySelector("#htmlbtn").addEventListener("click", (e) => {
      if (html.hidden) { html.value = ed.innerHTML; html.hidden = false; ed.hidden = true; e.target.textContent = "Back to visual editor"; }
      else { ed.innerHTML = sanitizeHtml(html.value); html.hidden = true; ed.hidden = false; e.target.textContent = "Edit HTML"; }
    });
    el.querySelector("[data-cancel]").onclick = list;

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(form), g = (k) => String(fd.get(k) || "").trim();
      const slug = g("slug"), titleV = g("title");
      if (!titleV) return toast("Enter a page title.", "error");
      if (!SLUG_RE.test(slug)) return toast("The page address can only use lowercase letters, numbers and hyphens.", "error");
      if (isNew && RESERVED.includes(slug)) return toast("“" + slug + "” is reserved. Choose a different address.", "error");
      if (g("heroUrl") && !safeUrl(g("heroUrl"))) return toast("The banner image link is not valid.", "error");
      const btn = e.submitter; busy(btn, true, "Saving…");
      try {
        const ref = doc(db, "pages", slug);
        if (isNew && (await getDoc(ref)).exists()) { busy(btn, false); return toast("A page with this address already exists.", "error"); }
        const content = sanitizeHtml(html.hidden ? ed.innerHTML : html.value);
        const published = fd.has("published"), wantMenu = fd.has("inMenu");
        const data = { title: titleV, slug, layout: g("layout"), heroUrl: g("heroUrl"), description: g("description"), content, published, updatedAt: serverTimestamp() };
        if (isNew) data.createdAt = serverTimestamp();
        const batch = writeBatch(db);
        batch.set(ref, data, { merge: true });
        const current = await loadMenu();
        const next = syncPageInMenu(current, { slug, title: titleV, published }, wantMenu);
        if (JSON.stringify(next) !== JSON.stringify(current)) { batch.set(doc(db, "settings", "menu"), { items: next, updatedAt: serverTimestamp() }); menu = next; }
        batch.set(doc(collection(db, "auditLogs")), auditEntry(ctx.email, isNew ? "page.create" : "page.update", slug, published ? "published" : "draft"));
        await batch.commit(); cacheClear();
        pages = pages.filter((x) => x.slug !== slug).concat([{ ...data, updatedAt: null }]).sort((a, b) => a.title.localeCompare(b.title));
        toast("Page saved.", "ok");
        if (btn.dataset.preview) { window.open("../page.html?p=" + encodeURIComponent(slug) + "&preview=1", "_blank", "noopener"); edit(pages.find((x) => x.slug === slug)); }
        else list();
      } catch (err) { toast(err.message, "error"); busy(btn, false); }
    });
  }

  el.addEventListener("click", async (e) => {
    if (e.target.closest("[data-new]")) return edit(null);
    const ed = e.target.closest("[data-edit]"); if (ed) return edit(pages.find((x) => x.slug === ed.dataset.edit));
    const del = e.target.closest("[data-del]"); if (!del) return;
    const slug = del.dataset.del, p = pages.find((x) => x.slug === slug);
    if (!(await confirmDialog({ title: "Delete page?", message: "“" + p.title + "” will be deleted permanently and removed from the menu.", okText: "Delete page", danger: true }))) return;
    try {
      const current = await loadMenu(), next = syncPageInMenu(current, { slug }, false);
      const batch = writeBatch(db);
      batch.delete(doc(db, "pages", slug));
      if (JSON.stringify(next) !== JSON.stringify(current)) { batch.set(doc(db, "settings", "menu"), { items: next, updatedAt: serverTimestamp() }); menu = next; }
      batch.set(doc(collection(db, "auditLogs")), auditEntry(ctx.email, "page.delete", slug));
      await batch.commit(); cacheClear(); if (p.heroUrl) deleteByUrl(p.heroUrl);
      pages = pages.filter((x) => x.slug !== slug); toast("Page deleted.", "ok"); list();
    } catch (err) { toast(err.message, "error"); }
  });
  list();
}
