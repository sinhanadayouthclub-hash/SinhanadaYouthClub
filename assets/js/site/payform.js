// One payment / donation form, used for events and for support causes.
// Shows only what a person needs: name, amount, slip. Everything else is tucked away under "Add more details".
import { db, doc, writeBatch, serverTimestamp } from "../firebase-init.js";
import { esc } from "../ui.js";
import { rid } from "./shared.js";
import { bankHtml } from "./bank.js";
import { uploadSlip, SLIP_MAX } from "../storage.js";

export const money = (n, c) => (c || "Rs.") + " " + Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 2 });

// t = { type: "event" | "cause", id, title, kind: "payment" | "donation", min, currency, note, label }
export function mountPayPanel(box, t, bank) {
  const donate = t.kind === "donation", verb = donate ? "Donate" : "Pay", min = Number(t.min) || 0, cur = t.currency || "Rs.";
  box.innerHTML = `<section class="panel pay-panel" id="pay"><h2>${esc(t.label || (donate ? "Donate" : "Make a payment"))}</h2>
    ${t.note ? `<p>${esc(t.note)}</p>` : ""}
    <div class="bank-box"><strong>Club bank details</strong>${bankHtml(bank)}<p class="muted small" style="margin:0">Send the money by bank transfer, then tell us here so we can match it.</p></div>
    <form id="pf" novalidate>
      <label>Your name *<input name="name" maxlength="120" required autocomplete="name"></label>
      <label>Amount (${esc(cur)}) *<input name="amount" type="number" min="${min || 1}" step="0.01" inputmode="decimal" required>
        <small class="muted">${min ? `Minimum ${esc(money(min, cur))}. You are welcome to give more.` : "Any amount. Thank you!"}</small></label>
      <label>Payment slip <span class="muted">(photo or PDF, up to 5 MB)</span><input type="file" name="slip" accept="image/jpeg,image/png,image/webp,application/pdf"></label>
      <details class="more"><summary>Add phone, reference or a note (optional)</summary>
        <label>Phone<input name="phone" type="tel" maxlength="30" autocomplete="tel"></label>
        <label>Bank reference<input name="payRef" maxlength="120"></label>
        <label>Note<textarea name="message" rows="2" maxlength="500"></textarea></label>
        <label class="check"><input type="checkbox" name="anonymous"> Do not show my name on the thank-you list</label></details>
      <div class="notice error" id="pmsg" hidden role="alert"></div>
      <button class="btn pay lg" type="submit">${verb}</button>
    </form></section>`;
  const form = box.querySelector("#pf"), msg = box.querySelector("#pmsg");
  const fail = (m) => { msg.textContent = m; msg.hidden = false; msg.scrollIntoView({ block: "nearest" }); };
  let working = false;
  form.addEventListener("submit", async (e) => {
    e.preventDefault(); if (working) return;
    const fd = new FormData(form), g = (k) => String(fd.get(k) || "").trim(); msg.hidden = true;
    const amount = Math.round(Number(g("amount")) * 100) / 100, file = form.elements.slip.files[0];
    if (!g("name")) return fail("Please enter your name.");
    if (!(amount > 0) || amount > 10000000) return fail("Please enter the amount.");
    if (min && amount < min) return fail("The minimum is " + money(min, cur) + ".");
    if (file && file.size > SLIP_MAX) return fail("That file is larger than 5 MB. Please choose a smaller photo or PDF.");
    working = true; const btn = form.querySelector("button[type=submit]"); btn.disabled = true; btn.textContent = "Sending…";
    try {
      const id = rid(20); let slipPath = "";
      if (file) { try { slipPath = await uploadSlip(file, id); } catch (x) { throw Object.assign(new Error(x.message), { slip: true, code: x.code }); } }
      const b = writeBatch(db);
      b.set(doc(db, "contributions", id), { targetType: t.type, targetId: t.id, targetTitle: String(t.title).slice(0, 160), name: g("name"), email: "", phone: g("phone"), amount,
        payRef: g("payRef"), slipPath, message: g("message"), anonymous: fd.has("anonymous"), status: "pending", createdAt: serverTimestamp() });
      await b.commit();
      box.innerHTML = `<section class="panel pay-panel"><h2>Thank you, ${esc(g("name"))}!</h2><p>We have your ${esc(money(amount, cur))} ${donate ? "donation" : "payment"} note${slipPath ? " and slip" : ""}. The club will check it.</p>
        <button class="btn pay" type="button" id="again">${donate ? "Donate again" : "Make another payment"}</button></section>`;
      box.querySelector("#again").onclick = () => mountPayPanel(box, t, bank);
    } catch (err) {
      console.error(err);
      fail(err.slip ? err.message + (err.code ? "" : " Your slip could not be uploaded. Try again, or send without the slip.") : "We could not send this. It may have just closed. Please try again.");
      btn.disabled = false; btn.textContent = verb;
    } finally { working = false; }
  });
}
