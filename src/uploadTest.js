// TEMPORARY diagnostic page: tests the applicant image upload exactly like ApplyPage does.
import { storage, auth } from "./firebase";
import { ref, uploadBytesResumable, uploadBytes, getDownloadURL } from "firebase/storage";
import { onAuthStateChanged } from "firebase/auth";
import { db } from "./firebase";
import { collection, addDoc, updateDoc, doc, getDocs, query, where, setDoc } from "firebase/firestore";
import { toJpeg, withTimeout } from "./utils/images";

const out = document.getElementById("log");
const t0 = performance.now();
const log = (...a) => { out.textContent += `[${((performance.now() - t0) / 1000).toFixed(1)}s] ${a.join(" ")}\n`; };
addEventListener("securitypolicyviolation", e => log("CSP BLOCKED:", e.violatedDirective, e.blockedURI));
addEventListener("unhandledrejection", e => log("UNHANDLED:", e.reason?.code || "", e.reason?.message || e.reason));

function makeJpeg() {
  const c = document.createElement("canvas"); c.width = 900; c.height = 1200;
  const g = c.getContext("2d");
  for (let i = 0; i < 4000; i++) { g.fillStyle = `hsl(${Math.random() * 360},60%,50%)`; g.fillRect(Math.random() * 900, Math.random() * 1200, 30, 30); }
  return new Promise(r => c.toBlob(r, "image/jpeg", 0.85));
}

function resumable(path, blob) {
  return new Promise(resolve => {
    const task = uploadBytesResumable(ref(storage, path), blob, { contentType: "image/jpeg" });
    const stall = setTimeout(() => { log("  STALLED 40s, cancelling"); task.cancel(); }, 40000);
    task.on("state_changed",
      s => log(`  progress ${s.bytesTransferred}/${s.totalBytes} state=${s.state}`),
      e => { clearTimeout(stall); log("  ERROR code=" + e.code, "| " + e.message, "| server: " + (e.customData?.serverResponse || "")); resolve(false); },
      () => { clearTimeout(stall); log("  DONE"); resolve(true); });
  });
}

onAuthStateChanged(auth, async user => {
  log("signed in:", user ? `yes (${user.uid})` : "no (anonymous, like a new applicant)");
  log("bucket:", storage.app.options.storageBucket);
  const blob = await makeJpeg();
  log("test image:", blob.size, "bytes");

  if (!location.search.includes("only4")) {
  const id = "_uploadtest_" + Date.now();
  log(`TEST 1 resumable upload to applications/${id}/artwork.jpg`);
  const ok = await resumable(`applications/${id}/artwork.jpg`, blob);
  if (ok) {
    try { log("  url:", (await getDownloadURL(ref(storage, `applications/${id}/artwork.jpg`))).slice(0, 90) + "…"); }
    catch (e) { log("  getDownloadURL ERROR", e.code, e.message); }
  }

  log("TEST 2 simple upload (uploadBytes) to same folder");
  try {
    await Promise.race([uploadBytes(ref(storage, `applications/${id}/artwork2.jpg`), blob, { contentType: "image/jpeg" }),
      new Promise((_, rej) => setTimeout(() => rej(new Error("timeout 40s")), 40000))]);
    log("  DONE");
  } catch (e) { log("  ERROR", e.code || "", e.message); }

  // TEST 3: the full ApplyPage flow with a HEIF photo
  log("TEST 3 full apply flow with a HEIF photo");
  try {
    log("  duplicate check…");
    try {
      const ex = await withTimeout(getDocs(query(collection(db, "applications"), where("email", "==", "uploadtest@example.com"), where("status", "in", ["pending", "accepted"]))), 12000, "timeout");
      log("  duplicate check ok, found", ex.size);
    } catch (e) { log("  duplicate check failed (skipped):", e.code || "", e.message); }

    log("  addDoc…");
    const d = await withTimeout(addDoc(collection(db, "applications"), {
      name: "Upload test (Claude, please delete)", email: "uploadtest@example.com", bio: "test", location: "test",
      artistStatement: "test", artworkTitle: "test", artworkDescription: "test", artworkImageUrl: null,
      status: "pending", createdAt: new Date(),
    }), 20000, "addDoc timeout");
    log("  addDoc ok", d.id);

    const res = await fetch("/uploadtest.heif");
    const file = new File([await res.blob()], "IMG_1234.heic", { type: "image/heif" });
    log("  heif file", file.size, "bytes; converting…");
    const jpeg = await toJpeg(file, step => log("   step:", step));
    log("  converted to", jpeg.type, jpeg.size, "bytes");

    const ok = await resumable(`applications/${d.id}/artwork.jpg`, jpeg);
    if (ok) {
      const url = await getDownloadURL(ref(storage, `applications/${d.id}/artwork.jpg`));
      log("  url ok");
      try { await withTimeout(updateDoc(doc(db, "applications", d.id), { artworkImageUrl: url }), 20000, "updateDoc timeout"); log("  updateDoc ok"); }
      catch (e) { log("  updateDoc ERROR", e.code || "", e.message); }
    }
  } catch (e) { log("  TEST 3 ERROR", e.code || "", e.message); }

  }

  log("TEST 4 image first, then create the application with the image (setDoc)");
  try {
    const newRef = doc(collection(db, "applications"));
    const blob2 = await makeJpeg();
    const ok = await resumable(`applications/${newRef.id}/artwork.jpg`, blob2);
    const url = ok ? await getDownloadURL(ref(storage, `applications/${newRef.id}/artwork.jpg`)) : null;
    await withTimeout(setDoc(newRef, {
      name: "Upload test 4 (Claude, please delete)", email: "uploadtest4@example.com", bio: "test", location: "test",
      artistStatement: "test", artworkTitle: "test", artworkDescription: "test", artworkImageUrl: url,
      status: "pending", createdAt: new Date(),
    }), 20000, "setDoc timeout");
    log("  setDoc with image ok", newRef.id);
  } catch (e) { log("  TEST 4 ERROR", e.code || "", e.message); }
  const n2 = await fetch("/api/notify-application", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Upload test (Claude, please delete)", email: "rafael.sere@gmail.com", artworkTitle: "test" }) });
  log("  notify-application:", n2.status, await n2.text());
  log("FINISHED");
}, { once: true });
