import { db, isConfigured, doc, getDoc, getDocs, collection, query, where, limit } from "../firebase-init.js";
import { mountShell, esc, paras } from "./core.js";
import { fmtDateTime } from "./shared.js";
import { loadBank } from "./bank.js";
import { mountPayPanel, money } from "./payform.js";
import { img } from "./media.js";

const id = new URLSearchParams(location.search).get("id");
const NO_END = 4102444800000;
const open = (c) => c.active && Date.now() < (c.deadline || NO_END);
const bar = (c, t) => c.target > 0 ? `<div class="meter" role="progressbar" aria-valuemin="0" aria-valuemax="${c.target}" aria-valuenow="${t.confirmed || 0}"><div style="width:${Math.min(100, ((t.confirmed || 0) / c.target) * 100)}%"></div></div>
  <p class="raised"><span><strong>${esc(money(t.confirmed, c.currency))}</strong> received</span><span>Goal ${esc(money(c.target, c.currency))}</span></p>` : (t.confirmed ? `<p class="raised"><span><strong>${esc(money(t.confirmed, c.currency))}</strong> received so far</span></p>` : "");

(async () => {
  const { main, site } = await mountShell();
  document.title = "Support Us · " + site.clubName;
  if (!isConfigured) return;
  if (id) return detail(main, site);
  let rows = [];
  try {
    const s = await getDocs(query(collection(db, "campaigns"), where("published", "==", true), limit(30)));
    rows = await Promise.all(s.docs.map(async (d) => ({ id: d.id, ...d.data(), t: await getDoc(doc(db, "campaignTotals", d.id)).then((x) => (x.exists() ? x.data() : {})).catch(() => ({})) })));
    rows.sort((a, b) => Number(open(b)) - Number(open(a)) || ((b.createdAt && b.createdAt.toMillis()) || 0) - ((a.createdAt && a.createdAt.toMillis()) || 0));
  } catch (e) { console.error(e); }
  main.insertAdjacentHTML("beforeend", `<div class="section"><h1>Support us</h1><p class="muted">Help the club with its work. Choose a cause below.</p>
    ${rows.length ? `<div class="items">${rows.map((c) => `<article class="item">${c.imageUrl ? img(c.imageUrl) : ""}<div class="item-b">
      <span class="badge ${open(c) ? "upcoming" : "completed"}">${open(c) ? (c.kind === "payment" ? "Payment" : "Donation") : "Closed"}</span>
      <h3><a href="support.html?id=${encodeURIComponent(c.id)}">${esc(c.title)}</a></h3>${bar(c, c.t)}
      ${c.deadline && c.deadline < NO_END ? `<p class="meta">Until ${esc(fmtDateTime(c.deadline))}</p>` : ""}</div></article>`).join("")}</div>` : `<p class="muted">There is nothing to support right now. Please check back soon.</p>`}</div>`);
})();

async function detail(main, site) {
  let c = null, t = {};
  try {
    const [s, x] = await Promise.all([getDoc(doc(db, "campaigns", id)), getDoc(doc(db, "campaignTotals", id)).catch(() => null)]);
    if (s.exists() && s.data().published) { c = s.data(); t = x && x.exists() ? x.data() : {}; }
  } catch (e) {}
  if (!c) return main.insertAdjacentHTML("beforeend", `<div class="section narrow"><h1>Not found</h1><p>This page does not exist or is not published.</p><a class="btn ghost" href="support.html">Back</a></div>`);
  document.title = c.title + " · " + site.clubName;
  const isOpen = open(c), bank = isOpen ? await loadBank() : {};
  main.insertAdjacentHTML("beforeend", `${c.imageUrl ? `<div class="page-hero">${img(c.imageUrl)}</div>` : ""}
    <article class="section narrow"><a href="support.html">← All causes</a><h1>${esc(c.title)}</h1>${bar(c, t)}
      ${c.deadline && c.deadline < NO_END ? `<p class="meta">${isOpen ? "Open until " : "Closed on "}${esc(fmtDateTime(c.deadline))}</p>` : ""}${paras(c.description)}
      ${(t.recent || []).length ? `<h2>Thank you to our supporters</h2><ul class="supporters">${t.recent.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : ""}
      ${isOpen ? `<div id="paybox"></div>` : `<p class="notice warn">This is not accepting payments right now.</p>`}</article>`);
  if (isOpen) mountPayPanel(main.querySelector("#paybox"), { type: "cause", id, title: c.title, kind: c.kind, min: c.minAmount || 0, currency: c.currency, note: c.note, label: c.kind === "payment" ? "Make a payment" : "Give your support" }, bank);
}
