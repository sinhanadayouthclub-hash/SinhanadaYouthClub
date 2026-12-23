export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function toast(message, type = "info") {
  let box = document.getElementById("toasts");
  if (!box) {
    box = document.createElement("div");
    box.id = "toasts";
    box.setAttribute("aria-live", "polite");
    document.body.appendChild(box);
  }
  const t = document.createElement("div");
  t.className = "toast " + type;
  t.textContent = message;
  box.appendChild(t);
  setTimeout(() => t.remove(), 4500);
}

export function confirmDialog({ title, message, okText = "Confirm", danger = false }) {
  return new Promise((resolve) => {
    const d = document.createElement("dialog");
    d.className = "modal";
    d.innerHTML = `<h3>${esc(title)}</h3><p>${esc(message)}</p>
      <div class="row end"><button class="btn ghost" data-v="0">Cancel</button>
      <button class="btn ${danger ? "danger" : "primary"}" data-v="1">${esc(okText)}</button></div>`;
    d.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-v]");
      if (b) { resolve(b.dataset.v === "1"); d.close(); }
    });
    d.addEventListener("cancel", () => resolve(false));
    d.addEventListener("close", () => d.remove());
    document.body.appendChild(d);
    d.showModal();
  });
}

export const fmtTime = (ts) => (ts && ts.toDate ? ts.toDate().toLocaleString() : "—");

export function busy(btn, on, label) {
  if (!btn) return;
  if (on) { btn.dataset.label = btn.textContent; btn.disabled = true; btn.textContent = label || "Working…"; }
  else { btn.disabled = false; btn.textContent = btn.dataset.label || btn.textContent; }
}

export const skeleton = (rows = 4) =>
  `<div class="skeleton-wrap" aria-hidden="true">${'<div class="skeleton"></div>'.repeat(rows)}</div>`;
