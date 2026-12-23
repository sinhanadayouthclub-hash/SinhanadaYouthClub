import { esc, toast, busy } from "../../ui.js";
import { loadGallery, detectRepo, galleryFolder } from "../../site/gallerysrc.js";
import { galleryConfig } from "../../site/gallery-config.js";
import { compressImage } from "../../storage.js";

export const title = "Gallery";

export async function render(host) {
  const el = document.createElement("div"); host.appendChild(el);
  const r = detectRepo(), folder = galleryFolder(), branch = galleryConfig.branch || "main";
  const gh = r ? `https://github.com/${r.owner}/${r.repo}` : "";
  el.innerHTML = `<h1>Gallery</h1>
  <p class="muted">The gallery is a folder in your GitHub repository. Photos you put in it appear on the website automatically. No database is used.</p>
  ${r ? `<div class="card"><p style="margin:0 0 10px"><strong>Repository:</strong> ${esc(r.owner + "/" + r.repo)} · <strong>Folder:</strong> <code>${esc(folder)}/</code></p>
    <div class="actions"><a class="btn primary small" href="${gh}/tree/${branch}/${esc(folder)}" target="_blank" rel="noopener">Open the gallery folder on GitHub</a>
    <a class="btn ghost small" href="${gh}/upload/${branch}/${esc(folder)}" target="_blank" rel="noopener">Upload photos on GitHub</a></div></div>`
    : `<div class="notice warn">The repository could not be detected from this address. Set <code>repo</code> in <code>assets/js/site/gallery-config.js</code> (for example <code>yourname/sihanada-site</code>).</div>`}

  <h2>What the website found</h2><div id="found" class="card"><p class="muted">Loading…</p></div>
  <p><button class="btn ghost small" id="refresh">Check again</button></p>

  <h2>How to add photos</h2>
  <div class="card"><ol style="margin:0;padding-left:20px">
    <li>Make a folder inside <code>${esc(folder)}/</code> for each tab you want, for example <code>${esc(folder)}/events</code>, <code>${esc(folder)}/projects</code>. The folder name becomes the tab name.</li>
    <li>Photos placed directly in a tab folder are shown in that tab. A <strong>sub-folder</strong> inside a tab becomes an <strong>album</strong>, for example <code>${esc(folder)}/events/camp-2026/photo1.jpg</code>.</li>
    <li><strong>Videos:</strong> add a file called <code>videos.txt</code> in any tab folder with one line per video, like <code>Opening day | https://youtu.be/xxxx</code>. You can also put <code>.mp4</code> files in the folder.</li>
    <li>Upload with <em>Add file → Upload files</em> on GitHub (you can drag a whole folder), or copy the photos into the project on your computer and push.</li>
    <li>Wait 1 to 3 minutes for GitHub Pages to publish, then refresh the gallery page.</li>
  </ol>
  <p class="small muted" style="margin-bottom:0">Order: start a folder or file name with a number (<code>01-events</code>) to control the order. The number is hidden on the website. To delete or rename a photo, open it on GitHub. Only people with write access to the repository can change the gallery.</p></div>

  <h2>Prepare photos for the web</h2>
  <div class="card"><p class="small muted">Phone photos are large. This makes them smaller (up to 1600 px wide) before you upload, so the gallery loads faster. Your originals are not changed.</p>
    <input type="file" id="pf" accept="image/*" multiple> <button class="btn primary small" id="pgo" disabled>Make smaller copies</button><p class="small" id="pout"></p></div>`;

  const found = el.querySelector("#found");
  async function check(force) {
    found.innerHTML = `<p class="muted">Loading…</p>`;
    try {
      const d = await loadGallery({ root: "../", force });
      found.innerHTML = d.cats.length ? `<div style="overflow:auto"><table class="tbl"><thead><tr><th>Tab</th><th>Folder</th><th>Photos</th><th>Albums</th><th>Videos</th></tr></thead><tbody>
        ${d.cats.map((c) => `<tr><td>${esc(c.name)}</td><td><code>${esc(d.folder + (c.key === "_" ? "" : "/" + c.key))}</code></td><td>${c.photos.length}</td><td>${c.albums.length}${c.albums.length ? " (" + c.albums.reduce((a, x) => a + x.photos.length, 0) + " photos)" : ""}</td><td>${c.videos.length}</td></tr>`).join("")}</tbody></table></div>`
        : `<p>No photos found yet in <code>${esc(d.folder)}/</code>. Follow the steps below to add some.</p>`;
    } catch (e) {
      found.innerHTML = `<p class="notice error">${e.code === "notfound" ? "The repository was not found. It must be public." : e.code === "ratelimit" ? "GitHub is limiting requests right now. Try again in a few minutes." : e.code === "norepo" ? "Repository could not be detected." : esc(e.message)}</p>`;
    }
  }
  el.querySelector("#refresh").onclick = () => check(true);
  check(false);

  const pf = el.querySelector("#pf"), go = el.querySelector("#pgo"), out = el.querySelector("#pout");
  pf.onchange = () => go.disabled = !pf.files.length;
  go.onclick = async () => {
    busy(go, true, "Working…"); let n = 0;
    for (const f of pf.files) {
      try { const b = await compressImage(f, 1600, 0.82), a = document.createElement("a"); a.href = URL.createObjectURL(b);
        a.download = f.name.replace(/\.[^.]+$/, "") + (b.type === "image/webp" ? ".webp" : ".jpg"); document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); n++; out.textContent = n + " of " + pf.files.length + " ready…"; await new Promise((r) => setTimeout(r, 300)); }
      catch (e) { toast("Could not process " + f.name, "error"); }
    }
    out.textContent = n + " smaller copies downloaded. If the browser asked to allow multiple downloads, choose Allow."; busy(go, false);
  };
}
