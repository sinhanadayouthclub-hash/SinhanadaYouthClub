import { db, isConfigured, doc, getDoc, writeBatch, serverTimestamp } from "../firebase-init.js";
import { mountShell, esc } from "./core.js";
import { rid, EMAIL_RE } from "./shared.js";
import { loadBank, bankHtml } from "./bank.js";
import { uploadSlip } from "../storage.js";

const KEY = "sy:member";
const STATUS = { pending: ["Pending review", "ongoing"], approved: ["Approved member", "upcoming"], rejected: ["Not approved", "cancelled"] };
const saved = () => { try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) { return null; } };

(async () => {
  const { main, site } = await mountShell();
  document.title = "Join Our Club · " + site.clubName;
  if (!isConfigured) return;
  main.insertAdjacentHTML("beforeend", `<div class="section narrow"><h1>Join ${esc(site.clubName)}</h1><div id="status"></div><div id="formbox"></div>
    <section class="panel"><h2>Check an application</h2><form id="chk" class="row-form"><input name="id" placeholder="Application ID" aria-label="Application ID" required><button class="btn ghost" type="submit">Check status</button></form><div id="chkres"></div></section></div>`);
  const statusBox = main.querySelector("#status"), formBox = main.querySelector("#formbox");

  const statusCard = (s, id) => { const [t, c] = STATUS[s.status] || ["Unknown", ""]; return `<div class="panel"><span class="badge ${c}">${t}</span>
    <p><strong>${esc(s.name || "")}</strong><br><span class="muted small">Application ID: ${esc(id)}</span></p>
    ${s.status === "pending" ? "<p>Thank you! The club is reviewing your application. Check back here any time.</p>" : ""}
    ${s.status === "approved" ? "<p>Welcome to the club! We are glad to have you.</p>" : ""}
    ${s.status === "rejected" ? `<p>Your application was not approved this time. Please contact the club if you have questions.</p><button class="btn ghost" id="again">Apply again</button>` : ""}</div>`; };

  async function refresh() {
    const m = saved(); if (!m) { showForm(); return; }
    try {
      const s = await getDoc(doc(db, "memberStatus", m.id));
      if (!s.exists()) { localStorage.removeItem(KEY); return showForm(); }
      localStorage.setItem(KEY, JSON.stringify({ ...m, name: s.data().name, status: s.data().status }));
      statusBox.innerHTML = statusCard(s.data(), m.id);
      if (s.data().status === "rejected") { showForm(); statusBox.querySelector("#again").onclick = () => { localStorage.removeItem(KEY); statusBox.innerHTML = ""; formBox.scrollIntoView(); }; }
      else formBox.innerHTML = "";
    } catch (e) { statusBox.innerHTML = `<div class="notice error">Could not check your application status right now.</div>`; showForm(); }
  }

  async function showForm() {
    const bank = await loadBank();
    formBox.innerHTML = `<form id="jf" class="panel" novalidate><h2>Membership application</h2>
      <label>Full name *<input name="fullName" maxlength="120" required autocomplete="name"></label>
      <div class="two"><label>Age *<input type="number" name="age" min="5" max="100" required inputmode="numeric"></label>
      <label>Contact number *<input type="tel" name="phone" maxlength="30" required autocomplete="tel"></label></div>
      <label>Email *<input type="email" name="email" maxlength="120" required autocomplete="email"></label>
      <label>Address *<textarea name="address" rows="2" maxlength="300" required></textarea></label>
      <label>Additional information<textarea name="info" rows="3" maxlength="1000"></textarea></label>
      <fieldset class="grp"><legend>Membership type *</legend>
        <label class="check"><input type="radio" name="type" value="member" checked> Club member</label>
        <label class="check"><input type="radio" name="type" value="nonmember"> Non-member</label></fieldset>
      <div id="paybox" hidden class="panel inner"><fieldset class="grp"><legend>Membership payment</legend>
        <label class="check"><input type="radio" name="payWhen" value="now" checked> Pay now</label>
        <label class="check"><input type="radio" name="payWhen" value="later"> Pay later</label></fieldset>
        <div id="nowbox"><h3>Club bank details</h3>${bankHtml(bank)}
          <label>Payment reference (optional)<input name="payRef" maxlength="120"></label>
          <label>Payment slip <span class="muted">(photo or PDF, up to 5 MB, optional)</span><input type="file" name="slip" accept="image/jpeg,image/png,image/webp,application/pdf"></label></div></div>
      <div id="jmsg" class="notice error" hidden role="alert"></div>
      <button class="btn amber lg" type="submit">Submit application</button></form>`;
    const f = formBox.querySelector("#jf");
    const sync = () => { const nm = f.type.value === "nonmember"; f.querySelector("#paybox").hidden = !nm; f.querySelector("#nowbox").hidden = !(nm && f.payWhen.value === "now"); };
    f.addEventListener("change", sync); sync();
    let working = false;
    f.addEventListener("submit", async (e) => {
      e.preventDefault(); if (working) return;
      const fd = new FormData(f), g = (k) => String(fd.get(k) || "").trim();
      const fail = (t) => { const m = f.querySelector("#jmsg"); m.textContent = t; m.hidden = false; m.scrollIntoView({ block: "nearest" }); };
      f.querySelector("#jmsg").hidden = true;
      const age = Number(g("age"));
      if (g("fullName").length < 2) return fail("Please enter your full name.");
      if (!Number.isInteger(age) || age < 5 || age > 100) return fail("Please enter a valid age.");
      if (g("phone").length < 5) return fail("Please enter a contact number.");
      if (!EMAIL_RE.test(g("email"))) return fail("Please enter a valid email address.");
      if (!g("address")) return fail("Please enter your address.");
      const type = g("type"), payWhen = type === "nonmember" ? g("payWhen") : "na";
      working = true; const btn = f.querySelector("button[type=submit]"); btn.disabled = true; btn.textContent = "Submitting…";
      try {
        const id = rid(20); let slipPath = "";
        const file = payWhen === "now" && f.elements.slip.files[0];
        if (file) { try { slipPath = await uploadSlip(file, id); } catch (x) { throw Object.assign(new Error(x.message || "slip"), { slip: true, msg: x.code ? x.message : "" }); } }
        const batch = writeBatch(db);
        batch.set(doc(db, "membershipApplications", id), { fullName: g("fullName"), age, phone: g("phone"), email: g("email").toLowerCase(), address: g("address"), info: g("info"), type, payWhen,
          payRef: payWhen === "now" ? g("payRef") : "", slipPath, status: "pending", createdAt: serverTimestamp() });
        batch.set(doc(db, "memberStatus", id), { name: g("fullName"), type, status: "pending", createdAt: serverTimestamp() });
        await batch.commit();
        localStorage.setItem(KEY, JSON.stringify({ id, name: g("fullName"), status: "pending" }));
        formBox.innerHTML = ""; statusBox.innerHTML = `<div class="panel"><h2>Application received</h2><p>Thank you, ${esc(g("fullName"))}. Your application is pending review.</p>
          <p>Your application ID is <strong id="aid">${esc(id)}</strong>. Keep it safe: you can use it to check your status.</p><button class="btn ghost" id="copy">Copy ID</button></div>`;
        statusBox.querySelector("#copy").onclick = () => navigator.clipboard && navigator.clipboard.writeText(id);
      } catch (err) {
        console.error(err);
        fail(err.slip ? (err.msg || "The payment slip could not be uploaded. Remove the slip, submit, and send the slip to the club.") : "We could not submit your application. Please check your details and try again.");
        btn.disabled = false; btn.textContent = "Submit application";
      } finally { working = false; }
    });
  }

  main.querySelector("#chk").addEventListener("submit", async (e) => {
    e.preventDefault(); const id = e.target.id.value.trim(), out = main.querySelector("#chkres");
    if (!/^[a-z0-9]{20}$/.test(id)) return out.innerHTML = `<p class="notice error">That does not look like an application ID.</p>`;
    try { const s = await getDoc(doc(db, "memberStatus", id)); out.innerHTML = s.exists() ? statusCard(s.data(), id) : `<p class="notice error">No application found with that ID.</p>`; }
    catch (x) { out.innerHTML = `<p class="notice error">Could not check right now.</p>`; }
  });
  refresh();
})();
