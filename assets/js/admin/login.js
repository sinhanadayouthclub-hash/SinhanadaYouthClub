import {
  auth, isConfigured, onAuthStateChanged, signOut, setPersistence,
  browserLocalPersistence, browserSessionPersistence, signInWithEmailAndPassword,
  createUserWithEmailAndPassword, sendEmailVerification, sendPasswordResetEmail,
  GoogleAuthProvider, signInWithPopup
} from "../firebase-init.js";
import { isAuthorizedAdmin } from "./session.js";
import { busy } from "../ui.js";

const $ = (s) => document.querySelector(s);
const msg = (text, type = "error") => {
  const el = $("#msg");
  el.textContent = text;
  el.className = "notice " + type;
  el.hidden = !text;
};

const ERRORS = {
  "auth/invalid-credential": "Email or password is incorrect.",
  "auth/wrong-password": "Email or password is incorrect.",
  "auth/user-not-found": "Email or password is incorrect.",
  "auth/invalid-email": "Enter a valid email address.",
  "auth/email-already-in-use": "This email already has an account. Use Sign in instead.",
  "auth/weak-password": "Use a password with at least 8 characters.",
  "auth/too-many-requests": "Too many attempts. Wait a few minutes and try again.",
  "auth/popup-closed-by-user": "Google sign-in was closed before it finished.",
  "auth/unauthorized-domain": "This domain is not authorised in Firebase. Add it under Authentication > Settings > Authorized domains.",
  "auth/network-request-failed": "Network problem. Check your connection and try again."
};
const explain = (e) => ERRORS[e.code] || "Something went wrong (" + (e.code || e.message) + ").";

window.__loginReady = true;
function main() {
  if (!isConfigured) {
    $("#setup").hidden = false;
    $("#card").hidden = true;
    return;
  }
  let mode = "signin";
  let working = false;

  const setMode = (m) => {
    mode = m;
    $("#title").textContent = m === "signin" ? "Admin sign in" : "Activate admin account";
    $("#submit").textContent = m === "signin" ? "Sign in" : "Create account";
    $("#confirm-row").hidden = m === "signin";
    $("#remember-row").hidden = m !== "signin";
    $("#forgot").hidden = m !== "signin";
    $("#toggle").textContent = m === "signin" ? "First time? Activate your invited account" : "Back to sign in";
    $("#password").autocomplete = m === "signin" ? "current-password" : "new-password";
    msg("");
  };

  async function finish(user) {
    if (!user.emailVerified) {
      await sendEmailVerification(user).catch(() => {});
      await signOut(auth);
      return msg("Verify your email first. We sent a link to " + user.email + ". Open it, then sign in again.", "warn");
    }
    if (!(await isAuthorizedAdmin(user))) {
      await signOut(auth);
      return msg("This account is not an admin. Ask an existing admin to add your email.", "error");
    }
    location.replace("dashboard.html");
  }

  onAuthStateChanged(auth, async (u) => {
    if (!u || working) return;
    if (await isAuthorizedAdmin(u)) location.replace("dashboard.html");
  });

  $("#toggle").addEventListener("click", () => setMode(mode === "signin" ? "register" : "signin"));

  $("#form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (working) return;
    const email = $("#email").value.trim().toLowerCase();
    const password = $("#password").value;
    const btn = $("#submit");
    working = true; busy(btn, true, mode === "signin" ? "Signing in…" : "Creating…"); msg("");
    try {
      if (mode === "signin") {
        await setPersistence(auth, $("#remember").checked ? browserLocalPersistence : browserSessionPersistence);
        const cred = await signInWithEmailAndPassword(auth, email, password);
        await finish(cred.user);
      } else {
        if (password.length < 8) throw { code: "auth/weak-password" };
        if (password !== $("#confirm").value) return msg("Passwords do not match.");
        const cred = await createUserWithEmailAndPassword(auth, email, password);
        await sendEmailVerification(cred.user);
        await signOut(auth);
        setMode("signin");
        msg("Account created. Open the verification link we emailed to " + email + ", then sign in.", "ok");
      }
    } catch (err) { msg(explain(err)); }
    finally { working = false; busy(btn, false); }
  });

  $("#google").addEventListener("click", async () => {
    if (working) return;
    working = true; msg("");
    try {
      await setPersistence(auth, $("#remember").checked ? browserLocalPersistence : browserSessionPersistence);
      const cred = await signInWithPopup(auth, new GoogleAuthProvider());
      await finish(cred.user);
    } catch (err) { msg(explain(err)); }
    finally { working = false; }
  });

  $("#forgot").addEventListener("click", async () => {
    const email = $("#email").value.trim().toLowerCase();
    if (!email) return msg("Enter your email above first, then select Forgot password.", "warn");
    try { await sendPasswordResetEmail(auth, email); } catch (err) { if (err.code === "auth/invalid-email") return msg(explain(err)); }
    msg("If an account exists for " + email + ", a reset link is on its way.", "ok");
  });

  setMode("signin");
}
main();
