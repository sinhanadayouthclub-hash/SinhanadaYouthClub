// Pictures for articles and projects: normal image links, repository files, or Facebook links.
import { esc } from "../ui.js";
import { safeUrl } from "./shared.js";

const FB_PAGE = /^https:\/\/(?:(?:www|m|web|mbasic)\.)?facebook\.com\/|^https:\/\/(?:fb\.watch|fb\.me)\//i;
export const classify = (u) => { const url = safeUrl(u); return { url, kind: url && FB_PAGE.test(url) ? "fb" : "img" }; };
export const imgOf = (list) => { const x = (list || []).map(classify).find((i) => i.url && i.kind === "img"); return x ? x.url : ""; };

// no-referrer: some hosts (Facebook pictures included) refuse images that are shown on other websites
export const img = (u, alt = "") => `<img src="${esc(u)}" alt="${esc(alt)}" loading="lazy" referrerpolicy="no-referrer">`;
export const fbEmbed = (u) => `<div class="fb-embed"><iframe src="https://www.facebook.com/plugins/post.php?href=${encodeURIComponent(u)}&show_text=false&width=500" title="Facebook photo or post" width="500" height="560" loading="lazy" allow="encrypted-media; picture-in-picture; web-share" allowfullscreen scrolling="no"></iframe><a class="small" href="${esc(u)}" target="_blank" rel="noopener">Open on Facebook</a></div>`;
const one = (it) => it.kind === "fb" ? fbEmbed(it.url) : `<figure class="story-img">${img(it.url)}</figure>`;

export const banner = (urls) => urls.length ? `<div class="subbanner" role="group" aria-roledescription="carousel" aria-label="Photos">
  ${urls.map((u, i) => `<figure class="sb-slide${i ? "" : " on"}"><a href="${esc(u)}" target="_blank" rel="noopener">${img(u)}</a></figure>`).join("")}
  ${urls.length > 1 ? `<button type="button" class="car prev" aria-label="Previous photo">‹</button><button type="button" class="car next" aria-label="Next photo">›</button><div class="sb-count" aria-live="polite">1 / ${urls.length}</div>` : ""}</div>` : "";

export function bindBanners(root) {
  root.querySelectorAll(".subbanner").forEach((b) => {
    const s = [...b.querySelectorAll(".sb-slide")]; if (s.length < 2) return;
    let i = 0; const cnt = b.querySelector(".sb-count");
    const show = (n) => { s[i].classList.remove("on"); i = (n + s.length) % s.length; s[i].classList.add("on"); cnt.textContent = (i + 1) + " / " + s.length; };
    b.querySelector(".prev").onclick = () => show(i - 1); b.querySelector(".next").onclick = () => show(i + 1);
  });
}

// layout "banner": one sub banner in the middle of the text. layout "story": pictures spread between paragraphs.
export function weave(html, urls, layout) {
  const items = (urls || []).map(classify).filter((x) => x.url);
  if (!items.length) return html;
  const dom = new DOMParser().parseFromString("<body>" + html + "</body>", "text/html");
  const blocks = [...dom.body.childNodes].filter((n) => n.nodeType === 1 || (n.nodeType === 3 && n.textContent.trim()))
    .map((n) => n.nodeType === 1 ? n.outerHTML : `<p>${esc(n.textContent.trim())}</p>`);
  const n = blocks.length, out = [];
  if (layout === "story") {
    if (!n) return items.map(one).join("");
    const at = items.map((_, k) => Math.min(n, Math.max(1, Math.round(((k + 1) * n) / (items.length + 1)))));
    blocks.forEach((b, i) => { out.push(b); items.forEach((it, k) => { if (at[k] === i + 1) out.push(one(it)); }); });
    return out.join("");
  }
  const fbs = items.filter((x) => x.kind === "fb");
  const extra = banner(items.filter((x) => x.kind === "img").map((x) => x.url)) + (fbs.length ? `<div class="fb-row">${fbs.map((x) => fbEmbed(x.url)).join("")}</div>` : "");
  if (!n) return extra;
  const mid = Math.max(1, Math.ceil(n / 2));
  blocks.forEach((b, i) => { out.push(b); if (i + 1 === mid) out.push(extra); });
  return out.join("");
}
