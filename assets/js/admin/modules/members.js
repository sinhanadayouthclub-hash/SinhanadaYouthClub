import { db, doc, getDocs, collection, query, where, limit, writeBatch, serverTimestamp } from "../../firebase-init.js";
import { esc, toast, busy, confirmDialog } from "../../ui.js";
import { auditEntry } from "../session.js";
import { slipUrl } from "../../storage.js";
import { loadArchiveConfig, callScript } from "../archiveClient.js";

export const title = "Membership";
const TABS = [["pending", "Pending"], ["approved", "Members"], ["rejected", "Rejected"]];

export async function render(host, ctx) {
  const el = document.createElement("div"); host.appendChild(el);
  let tab = "pending";
  const mailCfg = await loadArchiveConfig();
  const cache = {};

  async function load(t, force) {
    if (cache[t] && !force) return cache[t];
    const src = t === "approved" ? "memberStatus" : "membershipApplications";
    const snap = await getDocs(query(collection(db, src), where("status", "==", t), limit(200)));
    return (cache[t] = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (a.createdAt ? a.createdAt.toMillis() : 0) - (b.createdAt ? b.createdAt.toMillis() : 0)));
  }

  const note = (batch, id, title_, body) => batch.set(doc(collection(db, "memberNotes", id, "items")), { type: "membership", title: title_, body, createdAt: serverTimestamp() });

  async function draw(force) {
    el.innerHTML = `<h1>Membership</h1><p class="muted">Review applications. Approving updates the member's status, shows them a welcome message on future visits and posts them a notification. Application data stays here until it is archived to Google Sheets.</p>
      <div class="tabs-a">${TABS.map(([k, l]) => `<button class="btn ${k === tab ? "primary" : "ghost"} small" data-tab="${k}">${l}</button>`).join(" ")}</div><div id="body" style="margin-top:14px"><div class="skeleton"></div></div>`;
    el.querySelectorAll("[data-tab]").forEach((b) => b.onclick = () => { tab = b.dataset.tab; draw(false); });
    let items; try { items = await load(tab, force); } catch (e) { return el.querySelector("#body").innerHTML = `<div class="notice error">${esc(e.message)}</div>`; }
    const body = el.querySelector("#body");
    if (!items.length) return body.innerHTML = `<div class="card"><p class="empty">${tab === "pending" ? "No applications are waiting." : "Nothing here."}</p></div>`;
    body.innerHTML = `<div class="card flush"><ul class="list">${items.map((a) => tab === "approved"
      ? `<li><div><strong>${esc(a.name)}</strong> <span class="tag">${esc(a.type)}</span><div class="muted small">ID ${esc(a.id)}</div></div><button class="btn danger small" data-remove="${a.id}">Remove member</button></li>`
      : `<li style="align-items:flex-start"><div><strong>${esc(a.fullName)}</strong> <span class="tag">${a.type === "member" ? "Club member" : "Non-member"}</span>
        <div class="small">Age ${esc(a.age)} · ${esc(a.phone)} · ${esc(a.email)}</div><div class="small">${esc(a.address)}</div>
        ${a.info ? `<div class="small muted">${esc(a.info)}</div>` : ""}
        ${a.type === "nonmember" ? `<div class="small">Payment: ${a.payWhen === "now" ? "paying now" : "paying later"}${a.payRef ? " · ref " + esc(a.payRef) : ""}${a.slipPath ? "" : a.payWhen === "now" ? " · no slip" : ""}</div>` : ""}
        <div class="muted small">${a.createdAt ? a.createdAt.toDate().toLocaleString() : ""} · ID ${esc(a.id)}${a.rejectReason ? " · reason: " + esc(a.rejectReason) : ""}</div></div>
        <div class="actions">${a.slipPath ? `<button class="btn ghost small" data-slip="${esc(a.slipPath)}">View slip</button>` : ""}
        ${tab === "pending" ? `<button class="btn primary small" data-ok="${a.id}">Approve</button><button class="btn danger small" data-no="${a.id}">Reject</button>` : `<button class="btn ghost small" data-ok="${a.id}">Approve instead</button>`}</div></li>`).join("")}</ul></div>`;
  }

  async function decide(id, status) {
    const a = (cache[tab] || []).find((x) => x.id === id); if (!a) return;
    let reason = "";
    if (status === "rejected") { reason = prompt("Reason for rejecting (shown to the applicant, optional)") ; if (reason === null) return; }
    else if (!(await confirmDialog({ title: "Approve application?", message: a.fullName + " will become a member and be notified.", okText: "Approve" }))) return;
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, "membershipApplications", id), { status, decidedAt: serverTimestamp(), decidedBy: ctx.email, rejectReason: reason.slice(0, 300) });
      batch.update(doc(db, "memberStatus", id), { status });
      note(batch, id, status === "approved" ? "Your membership was approved" : "Your application was not approved",
        status === "approved" ? "Welcome to the club! Your membership is now active." : "Unfortunately your application was not approved." + (reason ? " Reason: " + reason.slice(0, 300) : ""));
      batch.set(doc(collection(db, "auditLogs")), auditEntry(ctx.email, "membership." + (status === "approved" ? "approve" : "reject"), a.fullName, id));
      await batch.commit();
      Object.keys(cache).forEach((k) => delete cache[k]); toast(status === "approved" ? "Member approved." : "Application rejected.", "ok");
      if (status === "approved" && mailCfg.emailApprovals && a.email) {
        callScript(mailCfg, ctx.user, "email", { to: a.email, subject: "Your membership is approved", body: "Hello " + a.fullName + ",\n\nYour membership application has been approved. Welcome to the club!\n\nThank you." })
          .then(() => toast("Approval email sent.", "ok")).catch((x) => toast("Approved, but the email was not sent: " + x.message, "warn"));
      }
      draw(false);
    } catch (err) { toast(err.message, "error"); }
  }

  el.addEventListener("click", async (e) => {
    const ok = e.target.closest("[data-ok]"); if (ok) return decide(ok.dataset.ok, "approved");
    const no = e.target.closest("[data-no]"); if (no) return decide(no.dataset.no, "rejected");
    const sl = e.target.closest("[data-slip]"); if (sl) { try { window.open(await slipUrl(sl.dataset.slip), "_blank", "noopener"); } catch (x) { toast("Could not open the slip.", "error"); } return; }
    const rm = e.target.closest("[data-remove]"); if (!rm) return;
    const m = (cache.approved || []).find((x) => x.id === rm.dataset.remove);
    if (!(await confirmDialog({ title: "Remove member?", message: m.name + " will no longer be shown as a member.", okText: "Remove member", danger: true }))) return;
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, "memberStatus", m.id));
      batch.set(doc(collection(db, "auditLogs")), auditEntry(ctx.email, "member.remove", m.name, m.id));
      await batch.commit(); delete cache.approved; toast("Member removed.", "ok"); draw(false);
    } catch (err) { toast(err.message, "error"); }
  });
  draw(false);
}
