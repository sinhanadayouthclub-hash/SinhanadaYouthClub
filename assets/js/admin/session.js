import { db, doc, getDoc, serverTimestamp } from "../firebase-init.js";

// UX-only check. Real enforcement happens in firestore.rules (isAdmin()).
export async function isAuthorizedAdmin(user) {
  if (!user || !user.email || !user.emailVerified) return false;
  try {
    const snap = await getDoc(doc(db, "admins", user.email.toLowerCase()));
    return snap.exists();
  } catch (e) {
    return false;
  }
}

// Build an audit-log document. Always write it in the SAME batch as the action
// it describes, so an action can never succeed without being logged.
export function auditEntry(actorEmail, action, target = "", details = "") {
  return {
    actorEmail,
    action,
    target: String(target).slice(0, 200),
    details: String(details).slice(0, 500),
    ts: serverTimestamp()
  };
}
