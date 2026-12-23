import { auth, db, isConfigured, doc, getDoc } from "../firebase-init.js";
import { mountShell, esc, safeUrl } from "./core.js";
import { cached } from "./shared.js";
import { sanitizeHtml } from "../sanitize.js";

(async () => {
  const { main, site } = await mountShell();
  const q = new URLSearchParams(location.search);
  const slug = (q.get("p") || "").toLowerCase();
  const preview = q.get("preview") === "1";
  const missing = () => { document.title = "Page not found · " + site.clubName;
    main.insertAdjacentHTML("beforeend", `<div class="section narrow"><h1>Page not found</h1><p>This page does not exist or is not published yet.</p><a class="btn ghost" href="index.html">Back to home</a></div>`); };
  if (!isConfigured || !/^[a-z0-9-]{1,60}$/.test(slug)) return missing();

  let page = null;
  try {
    if (preview) {
      await auth.authStateReady();
      const s = await getDoc(doc(db, "pages", slug)); page = s.exists() ? s.data() : null;
    } else {
      page = await cached("page:" + slug, 5 * 60e3, async () => {
        const s = await getDoc(doc(db, "pages", slug));
        if (!s.exists()) return null;
        const d = s.data(); delete d.updatedAt; delete d.createdAt; return d;
      });
    }
  } catch (e) { page = null; }
  if (!page) return missing();

  document.title = page.title + " · " + site.clubName;
  if (page.description) { const m = document.createElement("meta"); m.name = "description"; m.content = page.description; document.head.appendChild(m); }
  const hero = page.layout === "banner" && page.heroUrl ? `<div class="page-hero"><img src="${esc(safeUrl(page.heroUrl))}" alt=""></div>` : "";
  main.insertAdjacentHTML("beforeend", `${preview && !page.published ? `<div class="setup-note">Preview only. This page is not published, so visitors cannot see it.</div>` : ""}
    ${hero}<article class="section ${page.layout === "wide" ? "" : "narrow"} rich"><h1>${esc(page.title)}</h1>${sanitizeHtml(page.content || "")}</article>`);
})();
