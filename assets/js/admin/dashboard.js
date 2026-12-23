import { auth, isConfigured, onAuthStateChanged, signOut } from "../firebase-init.js";
import { isAuthorizedAdmin } from "./session.js";
import { toast, skeleton, esc } from "../ui.js";

// Add a module here and a link in dashboard.html to add an admin section.
const routes = {
  overview: () => import("./modules/overview.js"),
  events: () => import("./modules/events.js"),
  members: () => import("./modules/members.js"),
  support: () => import("./modules/support.js"),
  news: () => import("./modules/news.js"),
  projects: () => import("./modules/projects.js"),
  gallery: () => import("./modules/gallery.js"),
  announce: () => import("./modules/announce.js"),
  archive: () => import("./modules/archive.js"),
  usage: () => import("./modules/usage.js"),
  pages: () => import("./modules/pages.js"),
  menu: () => import("./modules/menu.js"),
  banners: () => import("./modules/banners.js"),
  settings: () => import("./modules/settings.js"),
  admins: () => import("./modules/admins.js"),
  audit: () => import("./modules/audit.js")
};

const $ = (s) => document.querySelector(s);
let ctx = null;

if (!isConfigured) {
  location.replace("index.html");
} else {
  onAuthStateChanged(auth, async (user) => {
    if (!user) return location.replace("index.html");
    if (!(await isAuthorizedAdmin(user))) {
      await signOut(auth);
      return location.replace("index.html");
    }
    ctx = { user, email: user.email.toLowerCase() };
    $("#who").textContent = ctx.email;
    $("#gate").hidden = true;
    $("#shell").hidden = false;
    route();
  });
}

$("#signout").addEventListener("click", async () => { await signOut(auth); location.replace("index.html"); });

const toggleMenu = (open) => {
  document.body.classList.toggle("menu-open", open);
  $("#menu-btn").setAttribute("aria-expanded", String(open));
};
$("#menu-btn").addEventListener("click", () => toggleMenu(!document.body.classList.contains("menu-open")));
$("#scrim").addEventListener("click", () => toggleMenu(false));

async function route() {
  if (!ctx) return;
  const name = (location.hash.replace(/^#\//, "") || "overview").split("?")[0];
  const key = routes[name] ? name : "overview";
  document.querySelectorAll(".sidebar a").forEach((a) => a.classList.toggle("active", a.dataset.r === key));
  toggleMenu(false);
  const view = $("#view");
  view.innerHTML = skeleton(5);
  try {
    const mod = await routes[key]();
    document.title = mod.title + " · Sihanada Youth Club Admin";
    view.innerHTML = "";
    await mod.render(view, ctx);
    view.focus({ preventScroll: true });
  } catch (e) {
    console.error(e);
    const denied = e && e.code === "permission-denied";
    view.innerHTML = `<div class="notice error">${denied
      ? "Firestore denied this request. Publish the latest firebase/firestore.rules and confirm your email exists in the admins collection."
      : "This section could not load: " + esc(e.message || e)}</div>`;
    toast("Could not load section", "error");
  }
}
window.addEventListener("hashchange", route);
