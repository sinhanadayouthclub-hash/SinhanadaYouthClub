import { db, collection, getDocs, query, orderBy, limit, startAfter } from "../../firebase-init.js";
import { esc, fmtTime, toast } from "../../ui.js";

export const title = "Audit log";
const PAGE = 25;

export async function render(el) {
  let rows = [], cursor = null, more = false;
  el.innerHTML = `
    <h1>Audit log</h1>
    <p class="muted">Every admin change is recorded here. Entries cannot be edited. Entries older than 180 days can be removed under Storage &amp; cleanup to free space.</p>
    <label class="search">Filter loaded entries<input id="f" type="search" placeholder="Admin email or action"></label>
    <div class="card flush"><ul class="list" id="list"></ul>
      <div class="row center pad"><button class="btn ghost small" id="more" hidden>Load more</button></div></div>`;
  const listEl = el.querySelector("#list"), moreBtn = el.querySelector("#more"), f = el.querySelector("#f");

  const draw = () => {
    const t = f.value.trim().toLowerCase();
    const shown = rows.filter((r) => !t || (r.actorEmail + " " + r.action + " " + r.target).toLowerCase().includes(t));
    listEl.innerHTML = shown.length
      ? shown.map((a) => `<li><div><strong>${esc(a.action)}</strong>${a.target ? " · " + esc(a.target) : ""}
          <div class="muted small">${esc(a.actorEmail)}${a.details ? " · " + esc(a.details) : ""}</div></div>
          <time class="muted small">${fmtTime(a.ts)}</time></li>`).join("")
      : `<li class="empty">No matching entries.</li>`;
    moreBtn.hidden = !more;
  };

  async function load() {
    const base = [collection(db, "auditLogs"), orderBy("ts", "desc")];
    const q = cursor ? query(...base, startAfter(cursor), limit(PAGE)) : query(...base, limit(PAGE));
    const snap = await getDocs(q);
    rows = rows.concat(snap.docs.map((d) => d.data()));
    cursor = snap.docs[snap.docs.length - 1] || cursor;
    more = snap.size === PAGE;
    draw();
  }
  await load();
  moreBtn.addEventListener("click", () => load().catch((e) => toast(e.message, "error")));
  f.addEventListener("input", draw);
}
