// Whitelist HTML sanitizer used on save (admin) and again on render (public).
const ALLOWED = { P:[],BR:[],STRONG:[],B:[],EM:[],I:[],U:[],H2:[],H3:[],H4:[],UL:[],OL:[],LI:[],BLOCKQUOTE:[],HR:[],
  FIGURE:[],FIGCAPTION:[],TABLE:[],THEAD:[],TBODY:[],TR:[],TH:[],TD:[],DIV:[],SPAN:[],A:["href","title"],IMG:["src","alt","title"] };
const DROP = new Set(["SCRIPT","STYLE","IFRAME","OBJECT","EMBED","FORM","INPUT","BUTTON","TEXTAREA","SELECT","LINK","META","SVG","MATH","NOSCRIPT","TEMPLATE"]);
const okUrl = (u, img) => {
  u = u.trim();
  if (/^(https?:|mailto:|tel:)/i.test(u)) return true;
  if (img && /^data:image\/(png|jpe?g|webp|gif);base64,/i.test(u)) return true;
  return !/^[a-z][a-z0-9+.-]*:/i.test(u) && !u.startsWith("//");
};
export function sanitizeHtml(html) {
  const dom = new DOMParser().parseFromString("<body>" + html + "</body>", "text/html");
  const walk = (node) => {
    [...node.childNodes].forEach((ch) => {
      if (ch.nodeType === 3) return;
      if (ch.nodeType !== 1) { ch.remove(); return; }
      const tag = ch.tagName.toUpperCase();
      if (DROP.has(tag)) { ch.remove(); return; }
      walk(ch);
      const allow = ALLOWED[tag];
      if (!allow) { ch.replaceWith(...ch.childNodes); return; }
      [...ch.attributes].forEach((a) => { if (!allow.includes(a.name)) ch.removeAttribute(a.name); });
      if (tag === "A") {
        const h = ch.getAttribute("href") || "";
        if (!okUrl(h, false)) ch.removeAttribute("href");
        if (/^https?:/i.test(h)) { ch.setAttribute("target", "_blank"); ch.setAttribute("rel", "noopener noreferrer"); }
      }
      if (tag === "IMG") {
        if (!okUrl(ch.getAttribute("src") || "", true)) ch.remove(); else { ch.setAttribute("loading", "lazy"); ch.setAttribute("referrerpolicy", "no-referrer"); }
      }
    });
  };
  walk(dom.body);
  return dom.body.innerHTML;
}
