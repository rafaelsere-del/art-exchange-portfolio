// TEMPORARY diagnostic page: tests the applicant image upload exactly like ApplyPage does.
import { storage, auth } from "./firebase";
import { ref, uploadBytesResumable, uploadBytes, getDownloadURL } from "firebase/storage";
import { onAuthStateChanged } from "firebase/auth";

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
  log("FINISHED");
}, { once: true });
