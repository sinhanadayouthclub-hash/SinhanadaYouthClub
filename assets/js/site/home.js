import { mountShell, loadBanners, loadFeed, esc, safeUrl, paras } from "./core.js";
import { ROUTES, cached } from "./shared.js";
import { db, doc, getDoc } from "../firebase-init.js";

const item = (it) => `<article class="item">${it.imageUrl ? `<img src="${esc(safeUrl(it.imageUrl))}" referrerpolicy="no-referrer" alt="" loading="lazy">` : ""}
  <div class="item-b"><h3>${it.href ? `<a href="${esc(safeUrl(it.href))}">${esc(it.title)}</a>` : esc(it.title)}</h3>
  ${it.meta ? `<p class="meta">${esc(it.meta)}</p>` : ""}${it.excerpt ? `<p>${esc(it.excerpt)}</p>` : ""}</div></article>`;
const feedSection = (title, items) => items && items.length
  ? `<section class="section"><h2>${title}</h2><div class="items">${items.slice(0, 6).map(item).join("")}</div></section>` : "";

(async () => {
  const { main, site } = await mountShell();
  document.title = site.clubName;
  const [all, feed] = await Promise.all([loadBanners().catch(() => []), loadFeed().catch(() => ({}))]);
  const now = Date.now();
  const banners = all.filter((b) => (!b.startAt || now >= b.startAt) && (!b.expiresAt || now < b.expiresAt))
    .sort((a, b) => (a.order || 0) - (b.order || 0));
  const S = site.sections;
  if (feed.news) feed.news = feed.news.filter((n) => !n.at || n.at <= now);
  let welcome = "";
  try {
    const m = JSON.parse(localStorage.getItem("sy:member") || "null");
    if (m && m.id) {
      const st = await cached("ms:" + m.id, 30 * 60e3, async () => { const d = await getDoc(doc(db, "memberStatus", m.id)); return d.exists() ? { name: d.data().name, status: d.data().status } : null; });
      if (st && st.status === "approved") welcome = `<div class="welcome-back" role="status">Welcome back, <strong>${esc(st.name)}</strong>! Thank you for being part of ${esc(site.clubName)}.</div>`;
    }
  } catch (e) {}
  const logo = `<img src="${esc(safeUrl(site.logoUrl) || "assets/images/logo.png")}" referrerpolicy="no-referrer" alt="${esc(site.clubName)} logo">`;

  const slide = (b, i) => `<figure class="slide${i ? "" : " on"}">${b.imageUrl ? `<img src="${esc(safeUrl(b.imageUrl))}" referrerpolicy="no-referrer" alt="">` : ""}
    <figcaption>${b.title ? `<h2>${esc(b.title)}</h2>` : ""}${b.subtitle ? `<p>${esc(b.subtitle)}</p>` : ""}
    ${safeUrl(b.linkUrl) ? `<a class="btn amber" href="${esc(safeUrl(b.linkUrl))}">${esc(b.linkText || "Learn more")}</a>` : ""}</figcaption></figure>`;
  const hero = banners.length
    ? `<section class="hero" aria-roledescription="carousel" aria-label="Club banners">${banners.map(slide).join("")}
       ${banners.length > 1 ? `<button class="car prev" aria-label="Previous banner">‹</button><button class="car next" aria-label="Next banner">›</button>` : ""}</section>`
    : `<section class="hero hero-default"><div><h2>${esc(site.clubName)}</h2>${site.tagline ? `<p>${esc(site.tagline)}</p>` : ""}</div></section>`;

  main.insertAdjacentHTML("beforeend", `
    <section class="cover">${site.coverUrl ? `<img src="${esc(safeUrl(site.coverUrl))}" referrerpolicy="no-referrer" alt="">` : ""}</section>
    <section class="profile"><div class="avatar">${logo}</div><div><h1>${esc(site.clubName)}</h1>${site.tagline ? `<p class="muted">${esc(site.tagline)}</p>` : ""}</div></section>
    ${S.join && ROUTES.join ? `<div class="join-row"><a class="btn amber lg" href="${ROUTES.join.href}">Join our club</a></div>` : ""}
    ${welcome}${hero}
    ${S.welcome && (site.welcomeText || site.welcomeTitle) ? `<section class="section narrow"><h2>${esc(site.welcomeTitle)}</h2>${paras(site.welcomeText)}</section>` : ""}
    ${S.objectives && site.objectives.length ? `<section class="section"><h2>Our objectives</h2><ul class="obj">${site.objectives.map((o) => `<li>${esc(o)}</li>`).join("")}</ul></section>` : ""}
    ${S.events ? feedSection("Upcoming events", feed.events) : ""}
    ${S.news ? feedSection("Latest news", feed.news) : ""}
    ${S.projects ? feedSection("Featured projects", feed.projects) : ""}
    ${S.join && ROUTES.join ? `<section class="section cta"><h2>Be part of ${esc(site.clubName)}</h2><a class="btn amber lg" href="${ROUTES.join.href}">Join our club</a></section>` : ""}`);

  if (banners.length > 1) {
    const slides = [...main.querySelectorAll(".slide")]; let i = 0, paused = false;
    const show = (n) => { slides[i].classList.remove("on"); i = (n + slides.length) % slides.length; slides[i].classList.add("on"); };
    main.querySelector(".prev").onclick = () => show(i - 1);
    main.querySelector(".next").onclick = () => show(i + 1);
    const hero = main.querySelector(".hero");
    hero.addEventListener("mouseenter", () => paused = true); hero.addEventListener("mouseleave", () => paused = false);
    hero.addEventListener("focusin", () => paused = true); hero.addEventListener("focusout", () => paused = false);
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) setInterval(() => { if (!paused && !document.hidden) show(i + 1); }, 6000);
  }
})();
