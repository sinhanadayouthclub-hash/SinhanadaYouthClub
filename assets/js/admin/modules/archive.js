import { db, doc, getDoc, getDocs, collection, query, where, orderBy, limit, getCountFromServer, writeBatch, increment, serverTimestamp } from "../../firebase-init.js";
import { esc, toast, busy, confirmDialog, fmtTime } from "../../ui.js";
import { auditEntry } from "../session.js";
import { loadArchiveConfig, callScript, validScriptUrl } from "../archiveClient.js";
import { slipUrl } from "../../storage.js";

export const title = "Archive & reports";
const iso = (t) => (t && t.toDate ? t.toDate().toISOString() : "");

export async function render(host, ctx) {
  const el = document.createElement("div"); host.appendChild(el);
  let cfg = await loadArchiveConfig();
  const runs = (await getDocs(query(collection(db, "archiveRuns"), orderBy("at", "desc"), limit(10))).catch(() => ({ docs: [] }))).docs.map((d) => ({ id: d.id, ...d.data() }));

  el.innerHTML = `<h1>Archive &amp; reports</h1>
  <section><h2>Reports</h2><p class="muted small">Counts are read on demand to save database reads.</p><button class="btn ghost" id="rep">Load reports</button><div id="repout"></div></section>

  <section><h2>Google Sheets archive</h2>
    <p class="muted">Old applications and registrations are copied to your Google Sheet. A record is deleted from Firestore only after the sheet confirms it holds a copy. Failed records stay here and are retried the next time. Setup: docs/ARCHIVE-SETUP.md.</p>
    <form class="card" id="cfg" novalidate><div class="fgrid">
      <label class="full">Apps Script web app address<input type="text" name="url" value="${esc(cfg.url)}" placeholder="https://script.google.com/macros/s/…/exec"></label>
      <label>Archive applications after (days since decision)<input type="number" name="appDays" min="0" max="3650" value="${cfg.appRetentionDays}"></label>
      <label>Archive event registrations after (days since the event)<input type="number" name="regDays" min="0" max="3650" value="${cfg.regRetentionDays}"></label></div>
      <label class="check"><input type="checkbox" name="emailApprovals" ${cfg.emailApprovals ? "checked" : ""}> Email applicants when I approve them (sent from the Google account that owns the script, roughly 100 per day)</label>
      <div class="sticky-save" style="position:static"><button class="btn primary" type="submit">Save settings</button><button class="btn ghost" type="button" id="ping">Test connection</button></div></form>
    <div class="card" style="margin-top:14px"><div class="page-head" style="margin:0"><strong>Archive now</strong><button class="btn primary" id="scan">Scan for records to archive</button></div><div id="scanout" class="muted" style="margin-top:10px">Scanning looks only at records older than your retention settings.</div></div>
  </section>

  <section><h2>Recent archive runs</h2><div class="card flush"><ul class="list" id="runs">${runs.length ? runs.map((r) => `<li><div><strong>${r.archived} archived${r.failed ? `, <span style="color:var(--red)">${r.failed} failed</span>` : ""}</strong> of ${r.attempted}
    <div class="muted small">${esc(r.by)} · ${fmtTime(r.at)}${r.message ? " · " + esc(r.message) : ""}</div></div></li>`).join("") : `<li class="empty">No archive runs yet.</li>`}</ul></div></section>`;

  // ---------- reports ----------
  el.querySelector("#rep").onclick = async (e) => {
    const btn = e.currentTarget; busy(btn, true, "Loading…");
    const n = (q) => getCountFromServer(q).then((s) => s.data().count).catch(() => "–");
    const [members, pending, evs, upcoming, news, projects] = await Promise.all([
      n(query(collection(db, "memberStatus"), where("status", "==", "approved"))), n(query(collection(db, "membershipApplications"), where("status", "==", "pending"))),
      n(collection(db, "events")), n(query(collection(db, "events"), where("date", ">=", Date.now()))),
      n(query(collection(db, "news"), where("published", "==", true))), n(query(collection(db, "projects"), where("published", "==", true)))]);
    const es = await getDocs(query(collection(db, "events"), orderBy("date", "desc"), limit(10))).catch(() => ({ docs: [] }));
    const counts = await Promise.all(es.docs.map((d) => getDoc(doc(db, "eventCounts", d.id)).then((c) => (c.exists() ? c.data().count : 0)).catch(() => "–")));
    el.querySelector("#repout").innerHTML = `<div class="grid"><div class="stat"><span class="stat-n">${members}</span><span>Members</span></div><div class="stat"><span class="stat-n">${pending}</span><span>Applications waiting</span></div>
      <div class="stat"><span class="stat-n">${evs}</span><span>Events</span></div><div class="stat"><span class="stat-n">${upcoming}</span><span>Upcoming events</span></div>
      <div class="stat"><span class="stat-n">${news}</span><span>Published articles</span></div><div class="stat"><span class="stat-n">${projects}</span><span>Published projects</span></div></div>
      <h3 style="margin-top:16px">Registrations, latest events</h3><div class="card flush"><ul class="list">${es.docs.map((d, i) => `<li><span>${esc(d.data().title)}</span><strong>${counts[i]}</strong></li>`).join("") || `<li class="empty">No events yet.</li>`}</ul></div>
      <p class="muted small">Registration totals include records already archived.</p>`;
    busy(btn, false);
  };

  // ---------- settings ----------
  el.querySelector("#cfg").onsubmit = async (e) => {
    e.preventDefault(); const f = e.target, url = f.url.value.trim();
    if (url && !validScriptUrl(url)) return toast("The address must look like https://script.google.com/macros/s/…/exec", "error");
    const a = Math.floor(Number(f.appDays.value)), r = Math.floor(Number(f.regDays.value));
    if (!(a >= 0 && a <= 3650 && r >= 0 && r <= 3650)) return toast("Retention must be between 0 and 3650 days.", "error");
    const btn = e.submitter; busy(btn, true, "Saving…");
    try {
      const data = { url, appRetentionDays: a, regRetentionDays: r, emailApprovals: f.emailApprovals.checked };
      const b = writeBatch(db); b.set(doc(db, "adminConfig", "archive"), { ...data, updatedAt: serverTimestamp() });
      b.set(doc(collection(db, "auditLogs")), auditEntry(ctx.email, "archive.settings", "retention " + a + "/" + r + " days")); await b.commit();
      cfg = { ...cfg, ...data }; toast("Saved.", "ok");
    } catch (err) { toast(err.message, "error"); } finally { busy(btn, false); }
  };
  el.querySelector("#ping").onclick = async (e) => {
    const btn = e.currentTarget; busy(btn, true, "Testing…");
    try { const j = await callScript({ ...cfg, url: el.querySelector("[name=url]").value.trim() }, ctx.user, "ping"); toast("Connected. The script recognised " + j.email + " as an administrator.", "ok"); }
    catch (err) { toast(err.message, "error"); } finally { busy(btn, false); }
  };

  // ---------- scan + archive ----------
  let found = [];
  el.querySelector("#scan").onclick = async (e) => {
    const btn = e.currentTarget, out = el.querySelector("#scanout"); busy(btn, true, "Scanning…");
    try {
      const now = Date.now(), appCut = now - cfg.appRetentionDays * 864e5, regCut = now - cfg.regRetentionDays * 864e5;
      const as = await getDocs(query(collection(db, "membershipApplications"), where("status", "in", ["approved", "rejected"]), limit(200)));
      const apps = as.docs.filter((d) => d.data().decidedAt && d.data().decidedAt.toMillis() <= appCut).map((d) => ({ kind: "application", id: d.id, data: d.data() }));
      const es = await getDocs(query(collection(db, "events"), where("date", "<=", regCut), orderBy("date", "desc"), limit(40)));
      const regs = [];
      for (const ev of es.docs) {
        const rs = await getDocs(query(collection(db, "eventRegistrations"), where("eventId", "==", ev.id), limit(400)));
        rs.docs.forEach((d) => regs.push({ kind: "registration", id: d.id, data: d.data(), event: { id: ev.id, ...ev.data() } }));
      }
      found = [...apps, ...regs];
      const failed = found.filter((x) => x.data.archiveStatus === "failed").length;
      out.innerHTML = found.length ? `<p><strong>${apps.length}</strong> application(s) and <strong>${regs.length}</strong> registration(s) are ready${failed ? `, including <strong>${failed}</strong> that failed before and will be retried` : ""}.</p>
        <button class="btn primary" id="go">Archive ${found.length} record(s) to Google Sheets</button><p class="muted small" id="prog"></p>` : "Nothing is due for archiving yet.";
      const go = out.querySelector("#go"); if (go) go.onclick = () => run(go, out.querySelector("#prog"));
    } catch (err) { out.innerHTML = `<span style="color:var(--red)">${esc(err.message)}</span>`; } finally { busy(btn, false); }
  };

  async function toRecord(x) {
    const d = x.data, slip = d.slipPath ? await slipUrl(d.slipPath).catch(() => "") : "";
    if (x.kind === "application") return { id: x.id, createdAt: iso(d.createdAt), decidedAt: iso(d.decidedAt), decidedBy: d.decidedBy || "", status: d.status, fullName: d.fullName, age: d.age, phone: d.phone, email: d.email, address: d.address, info: d.info || "", type: d.type, payWhen: d.payWhen || "", payRef: d.payRef || "", slipLink: slip, rejectReason: d.rejectReason || "" };
    const labels = Object.fromEntries((x.event.form || []).map((f) => [f.id, f.label]));
    return { id: x.id, eventId: x.event.id, eventTitle: x.event.title, registeredAt: iso(d.createdAt), name: d.name, email: d.email, phone: d.phone || "", answers: Object.entries(d.answers || {}).map(([k, v]) => (labels[k] || k) + ": " + v).join("; "), payRef: d.payRef || "", slipLink: slip };
  }
  const markFailed = async (chunk, msg) => {
    const b = writeBatch(db);
    chunk.forEach((c) => b.update(doc(db, c.kind === "application" ? "membershipApplications" : "eventRegistrations", c.id), { archiveStatus: "failed", archiveError: String(msg).slice(0, 200), archiveAt: serverTimestamp(), archiveAttempts: increment(1) }));
    await b.commit().catch(() => {});
  };

  async function run(btn, prog) {
    if (!(await confirmDialog({ title: "Archive records?", message: found.length + " record(s) will be copied to Google Sheets, then deleted from Firestore once the sheet confirms each one.", okText: "Start archiving" }))) return;
    busy(btn, true, "Archiving…");
    const st = { attempted: found.length, archived: 0, failed: 0, failedIds: [], message: "" };
    for (const kind of ["application", "registration"]) {
      const list = found.filter((x) => x.kind === kind);
      for (let i = 0; i < list.length; i += 25) {
        const chunk = list.slice(i, i + 25); prog.textContent = `Archiving ${kind}s: ${Math.min(i + 25, list.length)} of ${list.length}…`;
        let results;
        try { results = (await callScript(cfg, ctx.user, "archive", { kind, records: await Promise.all(chunk.map(toRecord)) })).results; }
        catch (err) { st.message = err.message; st.failed += chunk.length; st.failedIds.push(...chunk.map((c) => c.id)); await markFailed(chunk, err.message); continue; }
        const ok = new Set(results.filter((r) => r.status === "archived" || r.status === "duplicate").map((r) => r.id));
        const good = chunk.filter((c) => ok.has(c.id)), bad = chunk.filter((c) => !ok.has(c.id));
        if (good.length) {
          const b = writeBatch(db);
          good.forEach((c) => { b.delete(doc(db, kind === "application" ? "membershipApplications" : "eventRegistrations", c.id)); if (kind === "application" && c.data.status === "rejected") b.delete(doc(db, "memberStatus", c.id)); });
          try { await b.commit(); st.archived += good.length; } catch (err) { st.failed += good.length; st.message = "Archived to the sheet but could not delete: " + err.message; }
        }
        if (bad.length) { st.failed += bad.length; st.failedIds.push(...bad.map((c) => c.id)); st.message = (results.find((r) => r.error) || {}).error || st.message; await markFailed(bad, st.message || "Not confirmed by the sheet"); }
      }
    }
    try {
      const b = writeBatch(db);
      b.set(doc(collection(db, "archiveRuns")), { at: serverTimestamp(), by: ctx.email, attempted: st.attempted, archived: st.archived, failed: st.failed, failedIds: st.failedIds.slice(0, 20), message: st.message.slice(0, 200) });
      b.set(doc(collection(db, "auditLogs")), auditEntry(ctx.email, "archive.run", st.archived + " archived, " + st.failed + " failed"));
      await b.commit();
    } catch (e) {}
    found = []; busy(btn, false); btn.remove();
    prog.innerHTML = `<strong>${st.archived} archived</strong>${st.failed ? `, <span style="color:var(--red)">${st.failed} failed and kept for retry</span>${st.message ? ": " + esc(st.message) : ""}` : ""}.`;
    toast(st.failed ? "Some records could not be archived and were kept." : "Archive complete.", st.failed ? "warn" : "ok");
  }
}
