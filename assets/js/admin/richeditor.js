import { sanitizeHtml } from "../sanitize.js";
import { safeUrl } from "../site/shared.js";
import { classify } from "../site/media.js";
import { toast } from "../ui.js";

const TOOLS = [["Bold","bold"],["Italic","italic"],["Heading","formatBlock:H2"],["Subheading","formatBlock:H3"],["Paragraph","formatBlock:P"],
  ["Bullets","insertUnorderedList"],["Numbers","insertOrderedList"],["Quote","formatBlock:BLOCKQUOTE"],["Link","link"],["Image","image"],["Clear format","removeFormat"]];

export const editorMarkup = (label = "Content") => `<span class="lbl">${label}</span>
  <div class="tb" data-tb>${TOOLS.map(([l, c]) => `<button type="button" data-cmd="${c}">${l}</button>`).join("")}</div>
  <div class="editor" data-ed contenteditable="true" role="textbox" aria-multiline="true" aria-label="${label}"></div>`;

export function bindEditor(root, html = "") {
  const ed = root.querySelector("[data-ed]"), tb = root.querySelector("[data-tb]");
  ed.innerHTML = sanitizeHtml(html);
  tb.addEventListener("mousedown", (e) => { if (e.target.closest("[data-cmd]")) e.preventDefault(); });
  tb.addEventListener("click", (e) => {
    const b = e.target.closest("[data-cmd]"); if (!b) return; const c = b.dataset.cmd; ed.focus();
    if (c === "link") { const u = prompt("Link address (https://…)"); if (u && safeUrl(u)) document.execCommand("createLink", false, u); }
    else if (c === "image") { const u = prompt("Image address (https://… or assets/images/photo.jpg)"); if (u && classify(u).kind === "fb") toast("That is a Facebook post or photo page link. Put it in the “More photos” box under the editor instead.", "warn"); else if (u && safeUrl(u)) document.execCommand("insertImage", false, u); }
    else if (c.startsWith("formatBlock:")) document.execCommand("formatBlock", false, c.split(":")[1]);
    else document.execCommand(c, false, null);
  });
  ed.addEventListener("paste", (e) => { e.preventDefault(); document.execCommand("insertText", false, e.clipboardData.getData("text/plain")); });
  return { get: () => sanitizeHtml(ed.innerHTML) };
}
