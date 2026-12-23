import { db, isConfigured, doc, getDoc, getDocs, collection, query, where, orderBy, limit, startAfter, writeBatch, increment, serverTimestamp } from "../firebase-init.js";
import { mountShell, esc, safeUrl, paras } from "./core.js";
import { fmtDateTime, emailKey, EMAIL_RE } from "./shared.js";
import { loadBank } from "./bank.js";
import { mountPayPanel, money } from "./payform.js";

const id = new URLSearchParams(location.search).get("id");
const PAGE = 9;
const STATUS = { upcoming: "Upcoming", ongoing: "Ongoing", completed: "Completed", cancelled: "Cancelled" };
const IDX = "Events need a one-time database index. See docs/PHASE3-SETUP.md (Indexes).";

(async () => {
  const { main, site } = await mountShell();
  document.title = "Events & Programs · " + site.clubName;
  if (!isConfigured) return;
  if (id) await detail(main, site); else await list(main);
})();

const card = (e) => `<article class="item">${e.imageUrl ? `<img src="${esc(safeUrl(e.imageUrl))}" alt="" loading="lazy">` : ""}
  <div class="item-b"><span class="badge ${esc(e.status)}">${STATUS[e.status] || ""}</span><h3><a href="events.html?id=${encodeURIComponent(e.id)}">${esc(e.title)}</a></h3>
  <p class="meta">${esc(fmtDateTime(e.date))}${e.venue ? " · " + esc(e.venue) : ""}</p></div></article>`;

async function list(main) {
  main.insertAdjacentHTML("beforeend", `<div class="section"><h1>Events &amp; programs</h1>
    <div class="tabs" role="tablist"><button role="tab" class="on" data-k="up">Upcoming</button><button role="tab" data-k="past">Past</button></div>
    <div id="grid" class="items"></div><p id="msg" class="muted"></p><p><button class="btn ghost" id="more" hidden>Load more</button></p></div>`);
  const grid = main.querySelector("#grid"), msg = main.querySelector("#msg"), more = main.querySelector("#more");
  const t = new Date(); t.setHours(0, 0, 0, 0); const today = t.getTime();
  const st = { up: { cur: null, done: false }, past: { cur: null, done: false } };
  let kind = "up";
  async function load(reset) {
    const s = st[kind];
    if (reset) { grid.innerHTML = ""; msg.textContent = ""; }
    if (s.done) return;
    more.disabled = true;
    try {
      const rule = kind === "up" ? [where("date", ">=", today), orderBy("date", "asc")] : [where("date", "<", today), orderBy("date", "desc")];
      const snap = await getDocs(query(collection(db, "events"), where("published", "==", true), ...rule, ...(s.cur ? [startAfter(s.cur)] : []), limit(PAGE)));
      grid.insertAdjacentHTML("beforeend", snap.docs.map((d) => card({ id: d.id, ...d.data() })).join(""));
      s.cur = snap.docs[snap.docs.length - 1] || s.cur; s.done = snap.size < PAGE;
      if (!grid.children.length) msg.textContent = kind === "up" ? "No upcoming events right now. Please check back soon." : "No past events yet.";
    } catch (e) { msg.textContent = e.code === "failed-precondition" ? IDX : "Events could not be loaded."; console.error(e); s.done = true; }
    more.hidden = s.done; more.disabled = false;
  }
  main.querySelector(".tabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-k]"); if (!b) return; kind = b.dataset.k;
    main.querySelectorAll(".tabs button").forEach((x) => x.classList.toggle("on", x === b)); load(true);
    more.hidden = st[kind].done;
  });
  more.onclick = () => load(false);
  load(true);
}

function fieldHtml(f) {
  const n = "f_" + f.id, req = f.required ? " required" : "", lab = `${esc(f.label)}${f.required ? " *" : ""}`;
  const opts = (f.options || []);
  if (f.type === "dropdown") return `<label>${lab}<select name="${n}"${req}><option value="">Select…</option>${opts.map((o) => `<option>${esc(o)}</option>`).join("")}</select></label>`;
  if (f.type === "radio") return `<fieldset class="grp"><legend>${lab}</legend>${opts.map((o) => `<label class="check"><input type="radio" name="${n}" value="${esc(o)}"${req}> ${esc(o)}</label>`).join("")}</fieldset>`;
  if (f.type === "checkbox") return opts.length
    ? `<fieldset class="grp" data-multi="${n}" ${f.required ? "data-req" : ""}><legend>${lab}</legend>${opts.map((o) => `<label class="check"><input type="checkbox" name="${n}" value="${esc(o)}"> ${esc(o)}</label>`).join("")}</fieldset>`
    : `<label class="check"><input type="checkbox" name="${n}" value="Yes"${req}> ${lab}</label>`;
  const type = f.type === "email" ? "email" : f.type === "phone" ? "tel" : "text";
  return `<label>${lab}<input type="${type}" name="${n}" maxlength="300"${req}></label>`;
}

async function detail(main, site) {
  let ev, count = 0, totals = {};
  try {
    const [s, c, t] = await Promise.all([getDoc(doc(db, "events", id)), getDoc(doc(db, "eventCounts", id)).catch(() => null), getDoc(doc(db, "campaignTotals", id)).catch(() => null)]);
    if (!s.exists()) throw new Error("none");
    ev = s.data(); count = c && c.exists() ? c.data().count || 0 : 0; totals = t && t.exists() ? t.data() : {};
  } catch (e) {
    return main.insertAdjacentHTML("beforeend", `<div class="section narrow"><h1>Event not found</h1><p>This event does not exist or is not published.</p><a class="btn ghost" href="events.html">All events</a></div>`);
  }
  document.title = ev.title + " · " + site.clubName;
  const now = Date.now(), max = ev.maxParticipants || 0, cancelled = ev.status === "cancelled";
  // Show a panel only when it is useful. A message appears only when registration was offered but is not possible right now.
  const regClosed = !ev.regEnabled || cancelled || ev.status === "completed" ? "" :
    now < (ev.regOpenAt || 0) ? "Registration opens on " + fmtDateTime(ev.regOpenAt) + "." :
    now >= (ev.regCloseAt || 4102444800000) ? "Registration has closed." :
    max && count >= max ? "This event is full." : "";
  const canRegister = ev.regEnabled && !cancelled && ev.status !== "completed" && !regClosed;
  const pay = ev.payment && ev.payment.mode && ev.payment.mode !== "none" && !cancelled ? ev.payment : null;
  const bank = pay ? await loadBank() : null;

  main.insertAdjacentHTML("beforeend", `${ev.imageUrl ? `<div class="page-hero"><img src="${esc(safeUrl(ev.imageUrl))}" alt="" referrerpolicy="no-referrer"></div>` : ""}
    <article class="section narrow"><a href="events.html">← All events</a><p><span class="badge ${esc(ev.status)}">${STATUS[ev.status] || ""}</span></p>
      <h1>${esc(ev.title)}</h1>
      <p class="meta"><strong>${esc(fmtDateTime(ev.date))}</strong>${ev.endDate ? " to " + esc(fmtDateTime(ev.endDate)) : ""}${ev.venue ? "<br>" + esc(ev.venue) : ""}</p>
      ${paras(ev.description)}
      ${cancelled ? `<p class="notice error">This event has been cancelled.</p>` : ""}
      ${regClosed ? `<p class="notice warn">${esc(regClosed)}</p>` : ""}
      ${canRegister && max ? `<p class="muted">${count} of ${max} places taken.</p>` : ""}
      ${canRegister ? `<section class="panel" id="reg"><h2>Register</h2><form id="rf" novalidate>
        <label>Full name *<input name="name" maxlength="120" required autocomplete="name"></label>
        <label>Email *<input type="email" name="email" maxlength="120" required autocomplete="email"></label>
        <label>Phone<input type="tel" name="phone" maxlength="30" autocomplete="tel"></label>
        ${(ev.form || []).map(fieldHtml).join("")}
        <div id="rmsg" class="notice error" hidden role="alert"></div>
        <button class="btn amber lg" type="submit">Register</button></form></section>` : ""}
      ${pay ? `${pay.mode === "donation" && totals.confirmed ? `<p class="raised"><span><strong>${esc(money(totals.confirmed, pay.currency))}</strong> donated so far. Thank you!</span></p>` : ""}<div id="paybox"></div>` : ""}
    </article>`);

  if (pay) mountPayPanel(main.querySelector("#paybox"), { type: "event", id, title: ev.title, kind: pay.mode, min: pay.min || 0, currency: pay.currency || "Rs.", note: pay.note, label: pay.name || (pay.mode === "donation" ? "Donate" : "Pay") }, bank);

  const form = main.querySelector("#rf"); if (!form) return;
  const fail = (t) => { const m = main.querySelector("#rmsg"); m.textContent = t; m.hidden = false; m.scrollIntoView({ block: "nearest" }); };
  let working = false;
  form.addEventListener("submit", async (e) => {
    e.preventDefault(); if (working) return;
    const fd = new FormData(form), g = (k) => String(fd.get(k) || "").trim();
    main.querySelector("#rmsg").hidden = true;
    const name = g("name"), email = g("email").toLowerCase();
    if (!name) return fail("Please enter your name.");
    if (!EMAIL_RE.test(email)) return fail("Please enter a valid email address.");
    const answers = {};
    for (const f of ev.form || []) {
      const n = "f_" + f.id; let v = "";
      if (f.type === "checkbox" && (f.options || []).length) v = fd.getAll(n).join(", ");
      else if (f.type === "checkbox") v = fd.has(n) ? "Yes" : "No";
      else v = g(n);
      if (f.required && (!v || (f.type === "checkbox" && !(f.options || []).length && v === "No"))) return fail("Please complete: " + f.label);
      if (f.type === "email" && v && !EMAIL_RE.test(v)) return fail("Enter a valid email for: " + f.label);
      answers[f.id] = v;
    }
    const key = emailKey(email), regId = id + "_" + key;
    if (localStorage.getItem("sy:reg:" + regId)) return fail("This email is already registered for this event.");
    working = true; const btn = form.querySelector("button[type=submit]"); btn.disabled = true; btn.textContent = "Registering…";
    try {
      const batch = writeBatch(db);
      batch.set(doc(db, "eventRegistrations", regId), { eventId: id, emailKey: key, name, email, phone: g("phone"), answers, status: "registered", createdAt: serverTimestamp() });
      batch.update(doc(db, "eventCounts", id), { count: increment(1), lastReg: regId });
      await batch.commit();
      localStorage.setItem("sy:reg:" + regId, "1");
      try { const l = JSON.parse(localStorage.getItem("sy:myregs") || "[]"); l.unshift({ eventId: id, title: ev.title, date: ev.date, at: Date.now() }); localStorage.setItem("sy:myregs", JSON.stringify(l.slice(0, 20))); } catch (x) {}
      main.querySelector("#reg").innerHTML = `<h2>You are registered</h2><p>Thank you, ${esc(name)}. Your place at <strong>${esc(ev.title)}</strong> on ${esc(fmtDateTime(ev.date))} is confirmed.</p>
        <p class="muted small">Keep this page or take a screenshot as your confirmation.</p>`;
    } catch (err) {
      console.error(err);
      fail(err.code === "permission-denied" ? "We could not complete your registration. This email may already be registered, or registration has just closed or filled up." : "Something went wrong. Please try again.");
      btn.disabled = false; btn.textContent = "Register";
    } finally { working = false; }
  });
}
