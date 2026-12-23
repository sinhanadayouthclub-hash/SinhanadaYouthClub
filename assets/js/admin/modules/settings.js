import { db, doc, getDoc, writeBatch, collection, serverTimestamp } from "../../firebase-init.js";
import { esc, toast, busy } from "../../ui.js";
import { auditEntry } from "../session.js";
import { SITE_DEFAULTS, cacheClear, safeUrl } from "../../site/shared.js";
import { imageField, bindImageFields } from "../imagefield.js";

export const title = "Site settings";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const GROUPS = [
  ["Club identity", [["clubName","Club name","text"],["tagline","Tagline","text"],["logoUrl","Logo","image"],["coverUrl","Cover photo (wide, shown at the top of the homepage)","image"]]],
  ["Homepage welcome and objectives", [["welcomeTitle","Welcome heading","text"],["welcomeText","Welcome message","textarea"],["objectives","Club objectives (one per line)","lines"]]],
  ["About page", [["aboutText","About us","textarea"],["mission","Mission","textarea"],["vision","Vision","textarea"]]],
  ["Contact details", [["email","Email","text"],["phone","Phone","text"],["whatsapp","WhatsApp number (with country code)","text"],["address","Address","textarea"],["mapUrl","Map link (Google Maps share link)","text"]]],
  ["Social links", [["facebook","Facebook page link","text"],["instagram","Instagram link","text"],["youtube","YouTube link","text"],["tiktok","TikTok link","text"]]],
  ["Footer", [["footerText","Footer text","text"]]]
];
const SECTIONS = [["welcome","Welcome message"],["objectives","Club objectives"],["events","Upcoming events"],["news","Latest news"],["projects","Featured projects"],["join","Join our club button"]];
const BANK = [["bankName","Bank name"],["accountName","Account holder name"],["accountNumber","Account number"],["branch","Branch"],["instructions","Payment instructions (for example, what to write as the reference)"]];
const URL_KEYS = ["logoUrl","coverUrl","mapUrl","facebook","instagram","youtube","tiktok"];

const field = (k, l, t, v) =>
  t === "image" ? imageField(k, l, v)
  : t === "textarea" ? `<label class="full">${esc(l)}<textarea name="${k}" rows="4" maxlength="3000">${esc(v)}</textarea></label>`
  : t === "lines" ? `<label class="full">${esc(l)}<textarea name="${k}" rows="5" maxlength="1500">${esc((v || []).join("\n"))}</textarea></label>`
  : `<label>${esc(l)}<input type="text" name="${k}" value="${esc(v)}" maxlength="200"></label>`;

export async function render(el, ctx) {
  const [s, b] = await Promise.all([getDoc(doc(db, "settings", "site")), getDoc(doc(db, "settings", "bank"))]);
  const site = { ...SITE_DEFAULTS, ...(s.exists() ? s.data() : {}) };
  site.sections = { ...SITE_DEFAULTS.sections, ...(site.sections || {}) };
  const bank = b.exists() ? b.data() : {};

  el.innerHTML = `<h1>Site settings</h1><p class="muted">Everything on the homepage, About, Contact and footer comes from here.</p>
  <form id="f" novalidate>
    ${GROUPS.map(([t, fs]) => `<fieldset class="card"><legend>${t}</legend><div class="fgrid">${fs.map(([k, l, ty]) => field(k, l, ty, site[k])).join("")}</div></fieldset>`).join("")}
    <fieldset class="card"><legend>Homepage sections</legend><p class="muted small">Untick a section to hide it. Events, news and projects also stay hidden until they have content.</p>
      <div class="toggles">${SECTIONS.map(([k, l]) => `<label class="check"><input type="checkbox" name="sec_${k}" ${site.sections[k] ? "checked" : ""}> ${l}</label>`).join("")}</div></fieldset>
    <fieldset class="card"><legend>Bank and payment details</legend>
      <p class="muted small">Shown publicly to people who choose to pay by bank transfer. Only enter details you are happy to publish.</p>
      <div class="fgrid">${BANK.map(([k, l]) => field(k, l, k === "instructions" ? "textarea" : "text", bank[k])).join("")}</div></fieldset>
    <div class="sticky-save"><button class="btn primary" type="submit">Save settings</button></div>
  </form>`;
  const form = el.querySelector("#f");
  bindImageFields(form, "site");

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(form), get = (k) => String(fd.get(k) ?? "").trim();
    const data = {};
    GROUPS.forEach(([, fs]) => fs.forEach(([k, , t]) => { data[k] = t === "lines" ? get(k).split("\n").map((x) => x.trim()).filter(Boolean).slice(0, 12) : get(k); }));
    if (!data.clubName) return toast("Enter the club name.", "error");
    if (data.email && !EMAIL_RE.test(data.email)) return toast("Enter a valid email address.", "error");
    for (const k of URL_KEYS) if (data[k] && !safeUrl(data[k])) return toast("“" + data[k].slice(0, 30) + "” is not a valid link. Start links with https://", "error");
    data.sections = Object.fromEntries(SECTIONS.map(([k]) => [k, fd.has("sec_" + k)]));
    const bankData = Object.fromEntries(BANK.map(([k]) => [k, get(k)]));
    const btn = e.submitter; busy(btn, true, "Saving…");
    try {
      const batch = writeBatch(db);
      batch.set(doc(db, "settings", "site"), { ...data, updatedAt: serverTimestamp() });
      batch.set(doc(db, "settings", "bank"), { ...bankData, updatedAt: serverTimestamp() });
      batch.set(doc(collection(db, "auditLogs")), auditEntry(ctx.email, "settings.update", "site + bank"));
      await batch.commit();
      cacheClear();
      toast("Settings saved.", "ok");
    } catch (err) { toast(err.message, "error"); } finally { busy(btn, false); }
  });
}
