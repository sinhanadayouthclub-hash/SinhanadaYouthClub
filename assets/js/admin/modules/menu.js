import { db, doc, getDoc, getDocs, collection, query, limit, writeBatch, serverTimestamp } from "../../firebase-init.js";
import { esc, toast, busy } from "../../ui.js";
import { auditEntry } from "../session.js";
import { DEFAULT_MENU, ROUTES, uid, cacheClear, safeUrl } from "../../site/shared.js";

export const title = "Navigation menu";

export async function render(host, ctx) {
  const el = document.createElement("div"); host.appendChild(el);
  const [ms, ps] = await Promise.all([getDoc(doc(db, "settings", "menu")), getDocs(query(collection(db, "pages"), limit(200)))]);
  let items = JSON.parse(JSON.stringify(ms.exists() && ms.data().items ? ms.data().items : DEFAULT_MENU));
  const pages = ps.docs.map((d) => ({ slug: d.id, title: d.data().title, published: !!d.data().published }));
  const pageOf = (slug) => pages.find((p) => p.slug === slug);

  const find = (id, list = items, parent = null) => {
    for (let i = 0; i < list.length; i++) {
      if (list[i].id === id) return { list, i, parent };
      const r = find(id, list[i].children || [], list[i]); if (r) return r;
    } return null;
  };
  const kindText = (it) => it.kind === "route" ? "built-in page" : it.kind === "page" ? "page: " + it.ref + (pageOf(it.ref) && !pageOf(it.ref).published ? " (draft, hidden)" : "") : it.kind === "url" ? "link: " + it.ref : "dropdown heading";
  const row = (it, top, first, last) => `<li data-id="${it.id}"><div class="mrow">
      <input class="mlabel" value="${esc(it.label)}" maxlength="40" aria-label="Menu label"><span class="kind">${esc(kindText(it))}</span>
      <span class="tools"><button class="btn ghost tiny" data-act="up" ${first ? "disabled" : ""} aria-label="Move up">↑</button><button class="btn ghost tiny" data-act="down" ${last ? "disabled" : ""} aria-label="Move down">↓</button>
      ${top ? `<button class="btn ghost tiny" data-act="nest" ${first || (it.children || []).length ? "disabled" : ""}>Nest under previous</button>` : `<button class="btn ghost tiny" data-act="unnest">Move to top level</button>`}
      <label class="check"><input type="checkbox" data-act="show" ${it.off ? "" : "checked"}> Show</label><button class="btn danger tiny" data-act="del">Delete</button></span></div>
      ${(it.children || []).length ? `<ul>${it.children.map((c, i, a) => row(c, false, i === 0, i === a.length - 1)).join("")}</ul>` : ""}</li>`;

  function draw() {
    el.innerHTML = `<h1>Navigation menu</h1><p class="muted">This is the side menu on every public page. You can nest items one level deep. Changes apply when you save.</p>
    <ul class="mtree" id="tree">${items.length ? items.map((it, i, a) => row(it, true, i === 0, i === a.length - 1)).join("") : `<li class="empty card">The menu is empty. Add an item below.</li>`}</ul>
    <p><button class="btn ghost small" type="button" id="std">Add missing standard pages (Events, News, Gallery, Join…)</button></p>
    <form class="card" id="add" style="margin-top:16px"><strong>Add menu item</strong>
      <div class="fgrid" style="margin-top:10px"><label>Type<select name="kind"><option value="page">A page I created</option><option value="route">A built-in page</option><option value="url">A web link</option><option value="group">A dropdown heading</option></select></label>
        <label>Label<input type="text" name="label" maxlength="40"></label>
        <label data-for="page">Page<select name="page">${pages.map((p) => `<option value="${esc(p.slug)}">${esc(p.title)}${p.published ? "" : " (draft)"}</option>`).join("") || `<option value="">No pages yet</option>`}</select></label>
        <label data-for="route" hidden>Built-in page<select name="route">${Object.entries(ROUTES).map(([k, r]) => `<option value="${k}">${esc(r.label)}</option>`).join("")}</select></label>
        <label data-for="url" hidden>Web address<input type="text" name="url" placeholder="https://…"></label></div>
      <button class="btn ghost" type="submit">Add to menu</button></form>
    <div class="sticky-save"><button class="btn primary" id="save">Save menu</button></div>`;
    const form = el.querySelector("#add");
    const sync = () => form.querySelectorAll("[data-for]").forEach((l) => l.hidden = l.dataset.for !== form.kind.value);
    form.kind.addEventListener("change", sync); sync();
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const k = form.kind.value; let label = form.label.value.trim(), ref = "";
      if (k === "page") { ref = form.page.value; if (!ref) return toast("Create a page first.", "error"); label = label || pageOf(ref).title; }
      if (k === "route") { ref = form.route.value; label = label || ROUTES[ref].label; }
      if (k === "url") { ref = form.url.value.trim(); if (!safeUrl(ref)) return toast("Enter a valid web address.", "error"); }
      if (!label) return toast("Enter a label.", "error");
      const it = { id: uid(), label, kind: k, ref };
      if (k === "page") it.hidden = !pageOf(ref).published;
      if (k === "group") it.children = [];
      items.push(it); draw();
    });
    el.querySelector("#save").addEventListener("click", save);
    el.querySelector("#std").addEventListener("click", () => {
      const have = new Set(); const w = (l) => l.forEach((i) => { if (i.kind === "route") have.add(i.ref); w(i.children || []); }); w(items);
      let n = 0; Object.entries(ROUTES).forEach(([k, r]) => { if (!have.has(k)) { items.push({ id: uid(), label: r.label, kind: "route", ref: k }); n++; } });
      toast(n ? n + " item(s) added. Reorder if needed, then save." : "All standard pages are already in the menu.", n ? "ok" : "info"); draw();
    });
  }

  async function save(e) {
    const btn = e.currentTarget; busy(btn, true, "Saving…");
    try {
      items.forEach((it) => { if (it.kind === "page") it.hidden = !(pageOf(it.ref) && pageOf(it.ref).published); (it.children || []).forEach((c) => { if (c.kind === "page") c.hidden = !(pageOf(c.ref) && pageOf(c.ref).published); }); });
      const batch = writeBatch(db);
      batch.set(doc(db, "settings", "menu"), { items, updatedAt: serverTimestamp() });
      batch.set(doc(collection(db, "auditLogs")), auditEntry(ctx.email, "menu.update", "navigation"));
      await batch.commit(); cacheClear(); toast("Menu saved.", "ok");
    } catch (err) { toast(err.message, "error"); } finally { busy(btn, false); }
  }

  el.addEventListener("input", (e) => { if (e.target.matches(".mlabel")) { const r = find(e.target.closest("li").dataset.id); if (r) r.list[r.i].label = e.target.value; } });
  el.addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]"); if (!b || b.tagName !== "BUTTON") return;
    const id = b.closest("li").dataset.id, r = find(id); if (!r) return;
    const { list, i, parent } = r, it = list[i], act = b.dataset.act;
    if (act === "up" && i > 0) [list[i - 1], list[i]] = [list[i], list[i - 1]];
    else if (act === "down" && i < list.length - 1) [list[i + 1], list[i]] = [list[i], list[i + 1]];
    else if (act === "nest" && i > 0 && !(it.children || []).length) { const prev = list[i - 1]; prev.children = prev.children || []; prev.children.push(list.splice(i, 1)[0]); }
    else if (act === "unnest" && parent) { list.splice(i, 1); const pr = find(parent.id); pr.list.splice(pr.i + 1, 0, it); }
    else if (act === "del") list.splice(i, 1);
    else return;
    draw();
  });
  el.addEventListener("change", (e) => {
    if (!e.target.matches('[data-act="show"]')) return;
    const r = find(e.target.closest("li").dataset.id); if (r) { r.list[r.i].off = !e.target.checked; }
  });
  draw();
}
