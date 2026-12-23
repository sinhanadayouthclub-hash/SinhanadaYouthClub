import { db, doc, getDoc } from "../firebase-init.js";

export const DEFAULT_CFG = { url: "", appRetentionDays: 0, regRetentionDays: 30, emailApprovals: false };
export const validScriptUrl = (u) => /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(String(u || ""));

export async function loadArchiveConfig() {
  try { const s = await getDoc(doc(db, "adminConfig", "archive")); return { ...DEFAULT_CFG, ...(s.exists() ? s.data() : {}) }; }
  catch (e) { return { ...DEFAULT_CFG }; }
}

// The Apps Script web app checks the admin's Firebase sign-in token itself. No password or secret is stored in this code.
export async function callScript(cfg, user, action, payload = {}) {
  if (!validScriptUrl(cfg.url)) throw new Error("The Google Apps Script address is not set up yet. Add it under Archive & reports.");
  const idToken = await user.getIdToken();
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 90000);
  let res;
  try {
    res = await fetch(cfg.url, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ action, idToken, ...payload }), signal: ctl.signal });
  } catch (e) { throw new Error(e.name === "AbortError" ? "The archive service took too long to answer." : "Could not reach the archive service. Check the web app address and that access is set to Anyone."); }
  finally { clearTimeout(t); }
  if (!res.ok) throw new Error("The archive service returned an error (" + res.status + ").");
  let j; try { j = await res.json(); } catch (e) { throw new Error("The archive service sent an unreadable reply. Redeploy the web app with access set to Anyone."); }
  if (!j.ok) throw new Error(j.error || "The archive service refused the request.");
  return j;
}
