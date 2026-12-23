import { mountShell, esc, safeUrl } from "./core.js";
(async () => {
  const { main, site } = await mountShell();
  document.title = "Contact Us · " + site.clubName;
  const digits = (s) => String(s || "").replace(/[^\d]/g, "");
  const rows = [
    site.address && ["Visit us", `<p>${esc(site.address)}</p>${safeUrl(site.mapUrl) ? `<a class="btn ghost" href="${esc(safeUrl(site.mapUrl))}" target="_blank" rel="noopener">Open map</a>` : ""}`],
    site.phone && ["Call us", `<a class="btn ghost" href="tel:${esc(site.phone.replace(/[^\d+]/g, ""))}">${esc(site.phone)}</a>`],
    site.whatsapp && ["WhatsApp", `<a class="btn ghost" href="https://wa.me/${digits(site.whatsapp)}" target="_blank" rel="noopener">Message us</a>`],
    site.email && ["Email us", `<a class="btn ghost" href="mailto:${esc(site.email)}?subject=${encodeURIComponent("Message for " + site.clubName)}">${esc(site.email)}</a>`]
  ].filter(Boolean);
  main.insertAdjacentHTML("beforeend", `<div class="section"><h1>Contact us</h1>
    ${rows.length ? `<div class="items">${rows.map(([t, h]) => `<div class="panel"><h2>${t}</h2>${h}</div>`).join("")}</div>`
      : `<p class="muted">Contact details will be added soon.</p>`}</div>`);
})();
