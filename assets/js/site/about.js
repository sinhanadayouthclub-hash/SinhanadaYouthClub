import { mountShell, esc, paras } from "./core.js";
(async () => {
  const { main, site } = await mountShell();
  document.title = "About Us · " + site.clubName;
  const has = site.aboutText || site.mission || site.vision || site.objectives.length;
  main.insertAdjacentHTML("beforeend", `<div class="section narrow"><h1>About us</h1>
    ${has ? "" : `<p class="muted">Our story is coming soon.</p>`}
    ${paras(site.aboutText)}
    ${site.mission ? `<div class="panel"><h2>Our mission</h2>${paras(site.mission)}</div>` : ""}
    ${site.vision ? `<div class="panel"><h2>Our vision</h2>${paras(site.vision)}</div>` : ""}
    ${site.objectives.length ? `<h2>What we work towards</h2><ul class="obj">${site.objectives.map((o) => `<li>${esc(o)}</li>`).join("")}</ul>` : ""}</div>`);
})();
