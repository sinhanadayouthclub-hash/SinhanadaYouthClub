import { db, doc, getDoc, getDocs, collection, query, where, limit, getCountFromServer, writeBatch, Timestamp, serverTimestamp } from "../../firebase-init.js";
import { esc, toast, busy, confirmDialog } from "../../ui.js";
import { auditEntry } from "../session.js";
import { listFiles, fileMeta, deleteByPath } from "../../storage.js";

export const title = "Storage & cleanup";
const DAY = 864e5;

// time: how "age" is measured for that collection (ts = Firestore timestamp, ms = number of milliseconds)
const COLS = [
  ["auditLogs", "Audit log", "ts", "ts", "#/usage"], ["eventRegistrations", "Event registrations", "createdAt", "ts", "#/archive"],
  ["membershipApplications", "Membership applications", "createdAt", "ts", "#/archive"], ["memberStatus", "Member status records", "createdAt", "ts", "#/members"],
  ["events", "Events", "date", "ms", "#/events"], ["eventCounts", "Event counters", null, null, "#/events"], ["eventTemplates", "Event templates", null, null, "#/events"],
  ["news", "News articles", "publishAt", "ms", "#/news"], ["projects", "Projects", "startDate", "ms", "#/projects"], ["projectTemplates", "Project templates", null, null, "#/projects"],
  ["pages", "Pages", "updatedAt", "ts", "#/pages"], ["banners", "Banners", null, null, "#/banners"], ["announcements", "Announcements", "at", "ms", "#/announce"],
  ["campaigns", "Support causes", null, null, "#/support"], ["campaignTotals", "Support totals", null, null, "#/support"], ["contributions", "Contributions", "createdAt", "ts", "#/support"],
  ["archiveRuns", "Archive run history", "at", "ts", "#/usage"], ["settings", "Settings and feeds", null, null, "#/settings"], ["admins", "Administrators", null, null, "#/admins"], ["adminConfig", "Admin settings", null, null, "#/archive"]
];
const FOLDERS = [["public/site", "Site images"], ["public/banners", "Banner images"], ["public/events", "Event images"], ["public/news", "News images"], ["public/pages", "Page images"],
  ["public/projects", "Project images"], ["public/misc", "Other images"], ["slips", "Payment slips (private)"]];

const u8 = (s) => new TextEncoder().encode(s).length;
function valBytes(v) {
  if (v === null || v === undefined) return 1; if (typeof v === "string") return u8(v) + 1; if (typeof v === "number") return 8; if (typeof v === "boolean") return 1;
  if (typeof v.toMillis === "function") return 8; if (Array.isArray(v)) return v.reduce((a, x) => a + valBytes(x), 0);
  if (typeof v === "object") return Object.entries(v).reduce((a, [k, x]) => a + u8(k) + 1 + valBytes(x), 0); return 8;
}
const docBytes = (path, data) => u8(path) + 16 + valBytes(data) + 32;
export const fmtBytes = (b) => b >= 1073741824 ? (b / 1073741824).toFixed(2) + " GB" : b >= 1048576 ? (b / 1048576).toFixed(1) + " MB" : b >= 1024 ? (b / 1024).toFixed(0) + " KB" : Math.round(b) + " B";
const cut = (type, days) => type === "ts" ? Timestamp.fromMillis(Date.now() - days * DAY) : Date.now() - days * DAY;
const bar = (used, quota, label) => { const p = Math.min(100, (used / quota) * 100); return `<div class="meter"><div style="width:${p}%;background:${p > 85 ? "#b42318" : p > 60 ? "#d99000" : "var(--teal)"}"></div></div><p class="small muted">${label}: ${fmtBytes(used)} of ${fmtBytes(quota)} (${p.toFixed(1)}%)</p>`; };

export async function render(host, ctx) {
  const el = document.createElement("div"); host.appendChild(el);
  const cs = await getDoc(doc(db, "adminConfig", "storage")).catch(() => null);
  const q = { fsGiB: 1, stGB: 5, ...(cs && cs.exists() ? cs.data() : {}) };
  const log = (b, a, t, d) => b.set(doc(collection(db, "auditLogs")), auditEntry(ctx.email, a, t, d));
  const fileCache = {}; let fsTotal = 0, stTotal = 0;

  el.innerHTML = `<h1>Storage &amp; cleanup</h1>
  <p class="muted">See what is using your free space, how old it is, and delete what you no longer need. Deleting from here removes the data from Firestore and its files from Storage together, so the space is freed.</p>

  <section><h2>1. Firestore (database) usage</h2>
    <div class="card"><p class="small muted">Sizes are <strong>estimates</strong> (counts are exact; size is the average of up to 20 sample records). Real usage also includes index storage and can be higher. For the exact figure open Firebase console &gt; Firestore &gt; Usage.</p>
    <button class="btn primary" id="fs">Calculate Firestore usage</button><div id="fsout"></div></div></section>

  <section><h2>2. File (Storage) usage</h2>
    <div class="card"><p class="small muted">Reads file details from Firebase Storage (needs Storage enabled). Scans up to 300 files per folder.</p>
    <button class="btn primary" id="st">Calculate file usage</button><div id="stout"></div></div></section>

  <section><h2>3. Browse and delete files</h2>
    <div class="card"><div class="fgrid"><label>Folder<select id="fsel">${FOLDERS.map(([p, l]) => `<option value="${p}">${l}</option>`).join("")}</select></label>
      <label>Show only older than (days, 0 = all)<input type="number" id="fold" min="0" value="0"></label></div>
      <div class="actions"><button class="btn ghost" id="fload">Load files</button><button class="btn ghost" id="fcheck" disabled>Check which files are in use</button><button class="btn danger" id="fdel" disabled>Delete selected</button></div>
      <p class="small muted" id="fnote">“In use” checking reads your content once (about one read per record). Files marked <em>Unused</em> are not linked from any banner, event, news, page, project or setting.</p>
      <div id="fout"></div></div></section>

  <section><h2>4. Clean up old records</h2><div id="tools"></div>
    <div class="card"><strong>Registrations and applications</strong><p class="small muted" style="margin:6px 0 0">These are deleted only after Google Sheets confirms a copy. Use <a href="#/archive">Archive &amp; reports</a>. Events, news, projects, support causes, banners and pages: delete them in their own sections. Their files are deleted from Storage at the same time.</p></div></section>

  <section><h2>5. Your limits</h2><form class="card" id="qf"><div class="fgrid"><label>Firestore free quota (GiB)<input type="number" step="0.1" min="0.1" name="fs" value="${q.fsGiB}"></label>
    <label>Storage free quota (GB)<input type="number" step="0.1" min="0.1" name="st" value="${q.stGB}"></label></div>
    <p class="small muted">Only used for the progress bars. Spark (free) Firestore includes 1 GiB. Check your Storage allowance in the Firebase console.</p><button class="btn ghost" type="submit">Save limits</button></form></section>`;

  // ---------- 1. Firestore ----------
  el.querySelector("#fs").onclick = async (e) => {
    const btn = e.currentTarget; busy(btn, true, "Calculating…");
    const rows = await Promise.all(COLS.map(async ([id, label, field, type, link]) => {
      try {
        const cnt = (await getCountFromServer(collection(db, id))).data().count;
        let o90 = null, o365 = null;
        if (field && cnt) {
          [o90, o365] = await Promise.all([90, 365].map((d) => getCountFromServer(query(collection(db, id), where(field, "<", cut(type, d)))).then((s) => s.data().count).catch(() => null)));
        }
        let avg = 0;
        if (cnt) { const s = await getDocs(query(collection(db, id), limit(20))); avg = s.docs.reduce((a, d) => a + docBytes(id + "/" + d.id, d.data()), 0) / (s.size || 1); }
        return { id, label, link, cnt, o90, o365, bytes: cnt * avg, field };
      } catch (err) { return { id, label, link, cnt: "–", bytes: 0, err: true }; }
    }));
    fsTotal = rows.reduce((a, r) => a + r.bytes, 0);
    el.querySelector("#fsout").innerHTML = `${bar(fsTotal, q.fsGiB * 1073741824, "Estimated Firestore use")}
      <div style="overflow:auto"><table class="tbl"><thead><tr><th>Data</th><th>Records</th><th>Est. size</th><th>Older than 90 days</th><th>Older than 1 year</th><th></th></tr></thead><tbody>
      ${rows.sort((a, b) => b.bytes - a.bytes).map((r) => `<tr><td>${esc(r.label)}</td><td>${r.cnt}</td><td>${r.err ? "–" : fmtBytes(r.bytes)}</td><td>${r.field ? (r.o90 ?? "–") : "n/a"}</td><td>${r.field ? (r.o365 ?? "–") : "n/a"}</td><td><a href="${r.link}">Manage</a></td></tr>`).join("")}</tbody></table></div>`;
    busy(btn, false);
  };

  // ---------- 2. Storage ----------
  async function scan(folder) {
    if (fileCache[folder]) return fileCache[folder];
    const paths = await listFiles(folder, 300), metas = [];
    for (let i = 0; i < paths.length; i += 10) metas.push(...await Promise.all(paths.slice(i, i + 10).map((p) => fileMeta(p).catch(() => null))));
    return (fileCache[folder] = { files: metas.filter(Boolean), capped: paths.length >= 300 });
  }
  el.querySelector("#st").onclick = async (e) => {
    const btn = e.currentTarget, out = el.querySelector("#stout"); busy(btn, true, "Scanning…");
    try {
      const res = [];
      for (const [p, l] of FOLDERS) { const s = await scan(p); const age = (d) => s.files.filter((f) => f.created < Date.now() - d * DAY).length;
        res.push({ l, n: s.files.length, bytes: s.files.reduce((a, f) => a + f.size, 0), o90: age(90), o365: age(365), capped: s.capped }); }
      stTotal = res.reduce((a, r) => a + r.bytes, 0);
      out.innerHTML = `${bar(stTotal, q.stGB * 1e9, "File storage used")}<div style="overflow:auto"><table class="tbl"><thead><tr><th>Folder</th><th>Files</th><th>Size</th><th>Older than 90 days</th><th>Older than 1 year</th></tr></thead><tbody>
        ${res.sort((a, b) => b.bytes - a.bytes).map((r) => `<tr><td>${esc(r.l)}</td><td>${r.n}${r.capped ? "+" : ""}</td><td>${fmtBytes(r.bytes)}</td><td>${r.o90}</td><td>${r.o365}</td></tr>`).join("")}</tbody></table></div>
        ${res.some((r) => r.capped) ? `<p class="small muted">“+” means the folder has more than 300 files; only the first 300 were counted.</p>` : ""}`;
    } catch (err) { out.innerHTML = `<p class="notice error">Could not read Storage. Is Firebase Storage enabled for this project? (${esc(err.code || err.message)})</p>`; }
    busy(btn, false);
  };

  // ---------- 3. file browser ----------
  let shown = [], inUse = null, curFolder = "";
  const age = (f) => Math.floor((Date.now() - f.created) / DAY);
  const drawFiles = () => {
    const out = el.querySelector("#fout");
    out.innerHTML = shown.length ? `<div style="overflow:auto"><table class="tbl"><thead><tr><th><input type="checkbox" id="all" aria-label="Select all"></th><th>File</th><th>Size</th><th>Age</th><th>Status</th></tr></thead><tbody>
      ${shown.map((f, i) => `<tr><td><input type="checkbox" data-i="${i}" ${f.sel ? "checked" : ""}></td><td class="small">${esc(f.path.split("/").slice(1).join("/"))}</td><td>${fmtBytes(f.size)}</td><td>${age(f)} d</td>
      <td>${inUse && !curFolder.startsWith("slips") ? (f.used ? '<span class="tag live">In use</span>' : '<span class="tag warn">Unused</span>') : '<span class="tag off">Not checked</span>'}</td></tr>`).join("")}</tbody></table></div>` : `<p class="muted">No files to show.</p>`;
    el.querySelector("#fdel").disabled = !shown.some((f) => f.sel);
  };
  el.querySelector("#fload").onclick = async (e) => {
    const btn = e.currentTarget; busy(btn, true, "Loading…"); inUse = null; curFolder = el.querySelector("#fsel").value;
    try { const days = Number(el.querySelector("#fold").value) || 0; const s = await scan(curFolder);
      shown = s.files.filter((f) => !days || f.created < Date.now() - days * DAY).sort((a, b) => b.size - a.size).map((f) => ({ ...f }));
      el.querySelector("#fcheck").disabled = curFolder.startsWith("slips"); drawFiles();
    } catch (err) { el.querySelector("#fout").innerHTML = `<p class="notice error">Could not read Storage (${esc(err.code || err.message)}).</p>`; }
    busy(btn, false);
  };
  el.querySelector("#fcheck").onclick = async (e) => {
    const btn = e.currentTarget; busy(btn, true, "Checking…");
    try {
      const CAP = 1000, names = ["banners", "events", "news", "pages", "projects", "campaigns"]; let blob = "", capped = false;
      const site = await getDoc(doc(db, "settings", "site")); blob += JSON.stringify(site.data() || {});
      for (const n of names) { const s = await getDocs(query(collection(db, n), limit(CAP))); if (s.size >= CAP) capped = true; blob += JSON.stringify(s.docs.map((d) => d.data())); }
      if (capped) { toast("You have more than 1000 records in one section, so “Unused” cannot be trusted. Nothing was marked.", "warn"); busy(btn, false); return; }
      shown.forEach((f) => { f.used = blob.includes(encodeURIComponent(f.path)) || blob.includes(f.path); f.sel = !f.used; });
      inUse = true; drawFiles(); toast(shown.filter((f) => !f.used).length + " unused file(s) selected. Review, then press Delete selected.", "ok");
    } catch (err) { toast(err.message, "error"); }
    busy(btn, false);
  };
  el.querySelector("#fout").addEventListener("change", (e) => {
    if (e.target.id === "all") shown.forEach((f) => f.sel = e.target.checked); else if (e.target.dataset.i) shown[+e.target.dataset.i].sel = e.target.checked; drawFiles();
  });
  el.querySelector("#fdel").onclick = async (e) => {
    const sel = shown.filter((f) => f.sel), bytes = sel.reduce((a, f) => a + f.size, 0); if (!sel.length) return;
    const slips = curFolder.startsWith("slips");
    if (!(await confirmDialog({ title: "Delete " + sel.length + " file(s)?", message: fmtBytes(bytes) + " will be freed. This cannot be undone." + (slips ? " Payment slip links saved in your archive Google Sheet will stop working." : ""), okText: "Delete files", danger: true }))) return;
    const btn = e.currentTarget; busy(btn, true, "Deleting…"); let ok = 0;
    for (const f of sel) if (await deleteByPath(f.path)) ok++;
    try { const b = writeBatch(db); log(b, "storage.delete", curFolder, ok + " file(s), " + fmtBytes(bytes)); await b.commit(); } catch (x) {}
    const gone = new Set(sel.map((f) => f.path)); shown = shown.filter((f) => !gone.has(f.path) || false);
    if (fileCache[curFolder]) fileCache[curFolder].files = fileCache[curFolder].files.filter((f) => !gone.has(f.path));
    busy(btn, false); drawFiles(); toast(ok + " of " + sel.length + " file(s) deleted.", ok === sel.length ? "ok" : "warn");
  };

  // ---------- 4. record cleanup ----------
  const TOOLS = [
    { id: "auditLogs", label: "Audit log entries", field: "ts", type: "ts", min: 180, def: 365, help: "Entries newer than 180 days can never be deleted." },
    { id: "archiveRuns", label: "Archive run history", field: "at", type: "ts", min: 30, def: 180, help: "Only the history list. Archived data in Google Sheets is not affected." },
    { id: "announcements", label: "Announcements that have expired", field: "expiresAt", type: "ms", min: 0, def: 0, help: "Only announcements whose stop time has passed." }
  ];
  el.querySelector("#tools").innerHTML = TOOLS.map((t) => `<div class="card" data-t="${t.id}" style="margin-bottom:12px"><strong>${t.label}</strong>
    <div class="row" style="margin:8px 0;flex-wrap:wrap">${t.id === "announcements" ? "" : `<label style="margin:0">Older than (days)<input type="number" min="${t.min}" value="${t.def}" style="width:110px"></label>`}
    <button class="btn ghost small" data-act="count">Check how many</button><button class="btn danger small" data-act="del" disabled>Delete</button></div><p class="small muted" style="margin:0">${t.help}</p><p class="small" data-out></p></div>`).join("");
  el.querySelector("#tools").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-act]"); if (!b) return; const card = b.closest("[data-t]"), t = TOOLS.find((x) => x.id === card.dataset.t), out = card.querySelector("[data-out]"), del = card.querySelector("[data-act=del]");
    const inp = card.querySelector("input"), days = t.id === "announcements" ? 0 : Math.floor(Number(inp.value));
    if (t.id !== "announcements" && !(days >= t.min)) return toast("Use at least " + t.min + " days.", "error");
    const mkq = () => query(collection(db, t.id), where(t.field, "<", cut(t.type, days)));
    try {
      if (b.dataset.act === "count") { const n = (await getCountFromServer(mkq())).data().count; out.textContent = n + " record(s) match."; del.disabled = !n; card.dataset.n = n; return; }
      const n = Number(card.dataset.n || 0);
      if (!(await confirmDialog({ title: "Delete " + n + " record(s)?", message: t.label + " will be permanently deleted from Firestore.", okText: "Delete", danger: true }))) return;
      busy(b, true, "Deleting…"); let total = 0;
      for (;;) { const s = await getDocs(query(mkq(), limit(400))); if (s.empty) break; const w = writeBatch(db); s.docs.forEach((d) => w.delete(d.ref)); await w.commit(); total += s.size; out.textContent = total + " deleted…"; }
      const w = writeBatch(db); log(w, "cleanup." + t.id, total + " record(s)", days ? "older than " + days + " days" : "expired"); await w.commit();
      out.textContent = total + " record(s) deleted. Space is freed."; busy(b, false); del.disabled = true; toast("Deleted " + total + " record(s).", "ok");
    } catch (err) { busy(b, false); toast(err.code === "permission-denied" ? "Not allowed. Publish the latest firestore.rules." : err.code === "failed-precondition" ? "This check needs a database index. Open the browser console for the link." : err.message, "error"); }
  });

  // ---------- 5. limits ----------
  el.querySelector("#qf").onsubmit = async (e) => {
    e.preventDefault(); const f = e.target, a = Number(f.fs.value), s = Number(f.st.value); if (!(a > 0 && s > 0)) return toast("Enter positive numbers.", "error");
    try { const b = writeBatch(db); b.set(doc(db, "adminConfig", "storage"), { fsGiB: a, stGB: s, updatedAt: serverTimestamp() }); log(b, "storage.limits", a + " GiB / " + s + " GB"); await b.commit(); q.fsGiB = a; q.stGB = s; toast("Saved.", "ok"); }
    catch (err) { toast(err.message, "error"); }
  };
}
