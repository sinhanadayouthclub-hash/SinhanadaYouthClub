import { esc, toast } from "../ui.js";
import { uploadPublicImage } from "../storage.js";

export const adminSrc = (u) => (/^(https?:|data:)/i.test(u) ? u : "../" + String(u).replace(/^\/+/, ""));

export function imageField(name, label, value = "") {
  return `<div class="field" data-img="${name}"><span class="lbl" id="l-${name}">${esc(label)}</span>
    <div class="imgrow"><input type="text" name="${name}" value="${esc(value)}" aria-labelledby="l-${name}" placeholder="https://… or assets/images/logo.png">
    <button type="button" class="btn ghost small" data-upload>Upload</button><input type="file" accept="image/jpeg,image/png,image/webp" hidden></div>
    <img class="imgprev" alt="" ${value ? `src="${esc(adminSrc(value))}"` : "hidden"}>
    <small class="muted">Paste a link, use a file from your GitHub repo (for example assets/images/logo.png), or upload (needs Firebase Storage).</small></div>`;
}

export function bindImageFields(root, folder = "site") {
  root.querySelectorAll("[data-img]").forEach((box) => {
    const input = box.querySelector("input[type=text]"), file = box.querySelector("input[type=file]"), prev = box.querySelector(".imgprev"), btn = box.querySelector("[data-upload]");
    const refresh = () => { const v = input.value.trim(); prev.hidden = !v; if (v) prev.src = adminSrc(v); };
    input.addEventListener("change", refresh);
    btn.addEventListener("click", () => file.click());
    file.addEventListener("change", async () => {
      const f = file.files[0]; if (!f) return;
      btn.disabled = true; btn.textContent = "Uploading…";
      try { input.value = await uploadPublicImage(f, folder); refresh(); toast("Image uploaded.", "ok"); }
      catch (e) { toast(e.message && !e.code ? e.message : "Upload failed. Storage may not be enabled for this project. Paste an image link instead.", "error"); }
      finally { btn.disabled = false; btn.textContent = "Upload"; file.value = ""; }
    });
  });
}
