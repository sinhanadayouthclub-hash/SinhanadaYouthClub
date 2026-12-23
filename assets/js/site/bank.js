import { db, isConfigured, doc, getDoc } from "../firebase-init.js";
import { cached } from "./shared.js";
import { esc } from "../ui.js";

export async function loadBank() {
  if (!isConfigured) return {};
  try {
    return await cached("bank", 10 * 60e3, async () => {
      const s = await getDoc(doc(db, "settings", "bank"));
      const d = s.exists() ? s.data() : {}; delete d.updatedAt; return d;
    });
  } catch (e) { return {}; }
}
export function bankHtml(b) {
  const rows = [["Bank", b.bankName], ["Account name", b.accountName], ["Account number", b.accountNumber], ["Branch", b.branch]].filter(([, v]) => v);
  if (!rows.length) return `<p class="muted">The club will share bank details with you. Please contact us.</p>`;
  return `<dl class="bank">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join("")}</dl>${b.instructions ? `<p class="muted">${esc(b.instructions)}</p>` : ""}`;
}
