// Optional image upload to Firebase Storage (needs Storage enabled; usually Blaze plan).
import { getApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getStorage, ref, uploadBytes, getDownloadURL, deleteObject, listAll, getMetadata, updateMetadata } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-storage.js";

const toBlob = (c, type, q) => new Promise((r) => c.toBlob(r, type, q));

export async function compressImage(file, maxW = 1600, quality = 0.82) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, maxW / bmp.width);
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  let blob = await toBlob(c, "image/webp", quality);
  if (!blob || blob.type !== "image/webp") blob = await toBlob(c, "image/jpeg", quality);
  return blob;
}

export async function uploadPublicImage(file, folder = "misc") {
  if (file.size > 15 * 1024 * 1024) throw new Error("Choose an image under 15 MB.");
  const blob = await compressImage(file);
  const ext = blob.type === "image/webp" ? "webp" : "jpg";
  const r = ref(getStorage(getApp()), `public/${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`);
  await uploadBytes(r, blob, { contentType: blob.type, cacheControl: "public,max-age=31536000" });
  return getDownloadURL(r);
}

// Payment slips are private: stored under slips/<id>/ and readable only by admins (see storage.rules).
// A slip can be a photo (JPG, PNG, WebP) or a PDF, up to 5 MB.
export const SLIP_MAX = 5 * 1024 * 1024;
const SLIP_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
export async function uploadSlip(file, id) {
  if (!SLIP_TYPES.includes(file.type)) throw Object.assign(new Error("Please choose a photo (JPG, PNG or WebP) or a PDF."), { code: "slip-type" });
  if (file.size > SLIP_MAX) throw Object.assign(new Error("That file is larger than 5 MB."), { code: "slip-size" });
  let blob = file, type = file.type, ext = "pdf";
  if (type !== "application/pdf") { blob = await compressImage(file, 1600, 0.8); type = blob.type; ext = type === "image/webp" ? "webp" : "jpg"; }
  const path = `slips/${id}/slip.${ext}`;
  await uploadBytes(ref(getStorage(getApp()), path), blob, { contentType: type });
  return path;
}
export const slipUrl = (path) => getDownloadURL(ref(getStorage(getApp()), path));
export async function deleteByUrl(url) {
  try { if (/firebasestorage\.googleapis\.com|storage\.googleapis\.com/.test(url)) await deleteObject(ref(getStorage(getApp()), url)); } catch (e) { /* already gone or not ours */ }
}

// ---- used by the admin Storage & cleanup page ----
export async function deleteByPath(path) {
  try { await deleteObject(ref(getStorage(getApp()), path)); return true; } catch (e) { return false; }
}
// Lists file paths under a folder (including sub-folders), up to `cap` files.
export async function listFiles(path, cap = 300) {
  const out = [], stack = [ref(getStorage(getApp()), path)]; let folders = 0;
  while (stack.length && out.length < cap) {
    const res = await listAll(stack.pop());
    for (const i of res.items) if (out.length < cap) out.push(i.fullPath);
    for (const p of res.prefixes) if (folders++ < 400) stack.push(p);
  }
  return out;
}
export async function fileMeta(path) {
  const m = await getMetadata(ref(getStorage(getApp()), path));
  return { path, size: m.size, created: Date.parse(m.timeCreated) || 0, type: m.contentType };
}

// Saves a slip to the admin's computer as "<name>.<ext>".
// Best: read the file and save it under the new name (needs the one-time CORS setup in docs/PAYMENTS-SI.md).
// Fallback: set the file's download name on the server and open the link. In that case the browser cannot tell us
// whether the download finished, so the caller asks the admin to check before deleting anything.
const cleanName = (t) => String(t).replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
export function saveBlob(blob, fileName) {
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = fileName;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
export async function downloadSlip(path, baseName) {
  const ext = ((path.match(/\.([a-z0-9]+)$/i) || [])[1] || "jpg").toLowerCase();
  const fileName = (cleanName(baseName) || "payment") + "." + ext;
  const r = ref(getStorage(getApp()), path);
  const url = await getDownloadURL(r);
  try {
    const res = await fetch(url); if (!res.ok) throw new Error("http " + res.status);
    saveBlob(await res.blob(), fileName);
    return { fileName, verified: true };
  } catch (e) {
    await updateMetadata(r, { contentDisposition: `attachment; filename="${fileName.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(fileName)}` });
    const a = document.createElement("a"); a.href = await getDownloadURL(r); a.rel = "noopener";
    document.body.appendChild(a); a.click(); a.remove();
    return { fileName, verified: false };
  }
}
