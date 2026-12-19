import { useState } from "react";
import { ref as storageRef, uploadBytes, getDownloadURL } from "firebase/storage";
import { doc, setDoc } from "firebase/firestore";
import { storage, db } from "../firebase";
import { RADIUS } from "../styles/theme";

/* Admin editor for the homepage swipe demo.
   Cards are saved in settings/homepage as `swipeDemo`, the match image as `swipeDemoYourWork`. */

const MAX_CARDS = 6;
const MAX_MB = 5;

const input = {
  width: "100%", padding: "7px 9px", fontSize: "0.72rem", border: "1px solid rgba(0,0,0,0.15)",
  borderRadius: RADIUS, fontFamily: "'DM Sans',sans-serif", background: "white", boxSizing: "border-box",
};
const smallBtn = {
  padding: "5px 9px", fontSize: "0.62rem", border: "1px solid rgba(0,0,0,0.15)", background: "white",
  borderRadius: RADIUS, cursor: "pointer", fontFamily: "'DM Sans',sans-serif",
};
const label = { fontSize: "0.6rem", color: "#6a7260", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 3 };

const MAX_SIDE = 1600;
const isHeic = (file) => /hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name);

/* Every upload is turned into a JPG of at most 1600px a side, so it shows in every browser
   (phone photos are often HEIC/HEIF, which most browsers can't display) and loads fast.
   Each step has a time limit, so the button can never stay on "Uploading…" forever. */
const withTimeout = (promise, ms, message) =>
  Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error(message)), ms))]);

const HEIC_FAIL = "Couldn't convert this HEIC/HEIF photo. Please use a JPG (set the camera to JPEG, or upload a screenshot).";

async function decode(file, onStep) {
  try {
    return await createImageBitmap(file);
  } catch {
    if (!isHeic(file)) throw new Error("This image format isn't supported. Please use JPG or PNG.");
  }
  onStep?.("Converting photo…");
  const { heicTo } = await import("heic-to/csp");
  return withTimeout(
    heicTo({ blob: file, type: "bitmap" }).catch(() => { throw new Error(HEIC_FAIL); }),
    60000,
    HEIC_FAIL
  );
}

async function toJpeg(file, onStep) {
  const bitmap = await decode(file, onStep);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  return new Promise((resolve, reject) =>
    canvas.toBlob(b => (b ? resolve(b) : reject(new Error("Could not process the image."))), "image/jpeg", 0.85));
}

async function uploadImage(file, uid, onStep) {
  if (!file.type.startsWith("image/") && !isHeic(file)) throw new Error("Please choose an image file.");
  if (file.size > MAX_MB * 4 * 1024 * 1024) throw new Error(`Image is over ${MAX_MB * 4} MB. Please use a smaller one.`);
  const jpeg = await toJpeg(file, onStep);
  onStep?.("Uploading…");
  const base = file.name.replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9._]/g, "_").slice(0, 60);
  const ref = storageRef(storage, `artworks/${uid}/swipe-demo_${Date.now()}_${base}.jpg`);
  await withTimeout(uploadBytes(ref, jpeg, { contentType: "image/jpeg" }), 90000,
    "Upload timed out. Check your connection and try again.");
  return getDownloadURL(ref);
}

export default function SwipeDemoAdmin({ user, users, cards = [], yourWork = null, onChange, onYourWorkChange }) {
  const [busy, setBusy] = useState(null); // card id or "your-work" while uploading
  const [error, setError] = useState("");
  const [picking, setPicking] = useState(false);
  const [yourWorkMsg, setYourWorkMsg] = useState("");
  const [yourWorkStep, setYourWorkStep] = useState("");
  const [cardStep, setCardStep] = useState("");

  const update = (id, patch) => onChange(cards.map(c => (c.id === id ? { ...c, ...patch } : c)));
  const remove = (id) => onChange(cards.filter(c => c.id !== id));
  const move = (i, dir) => {
    const j = i + dir;
    if (j < 0 || j >= cards.length) return;
    const next = [...cards];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };

  const addFromUpload = async (file) => {
    if (!file || cards.length >= MAX_CARDS) return;
    const id = `sd_${Date.now()}`;
    setError(""); setBusy(id);
    try {
      const imageUrl = await uploadImage(file, user.uid, setCardStep);
      const title = file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ");
      onChange([...cards, { id, imageUrl, title, artist: "", place: "", medium: "" }]);
    } catch (e) {
      setError(e?.message || "Upload failed. Please try a JPG photo.");
    } finally { setBusy(null); setCardStep(""); }
  };

  const replaceImage = async (id, file) => {
    if (!file) return;
    setError(""); setBusy(id);
    try { update(id, { imageUrl: await uploadImage(file, user.uid, setCardStep) }); }
    catch (e) { setError(e?.message || "Upload failed. Please try a JPG photo."); }
    finally { setBusy(null); setCardStep(""); }
  };

  const addFromPlatform = (u, art) => {
    if (cards.length >= MAX_CARDS) return;
    onChange([...cards, {
      id: `sd_${u.uid}_${art.id}`,
      imageUrl: art.imageUrl,
      title: art.title || "Untitled",
      artist: u.name || "",
      place: u.location || "",
      medium: [art.medium, art.size].filter(Boolean).join(" · "),
    }]);
  };

  // The match image saves itself straight away, so it can't be lost by forgetting "Save homepage".
  const saveYourWork = async (url) => {
    onYourWorkChange(url);
    await withTimeout(
      setDoc(doc(db, "settings", "homepage"), { swipeDemoYourWork: url, updatedAt: new Date(), updatedBy: user.uid }, { merge: true }),
      20000, "Saving timed out. Try again, or use Save homepage below.");
  };

  const setYourWork = async (file) => {
    if (!file) return;
    setYourWorkMsg(""); setBusy("your-work");
    try {
      const url = await uploadImage(file, user.uid, setYourWorkStep);
      setYourWorkStep("Saving…");
      await saveYourWork(url);
      setYourWorkMsg("Saved. It now shows on the match screen.");
    } catch (e) {
      console.error("Match image upload failed", e);
      setYourWorkMsg(`Upload failed: ${e?.message || e?.code || "please try a JPG photo"}`);
    } finally { setBusy(null); setYourWorkStep(""); }
  };

  const removeYourWork = async () => {
    try { await saveYourWork(null); setYourWorkMsg("Removed."); }
    catch (e) { setYourWorkMsg(`Could not remove: ${e?.message || e?.code}`); }
  };

  const platformArt = (users || [])
    .filter(u => u.hasArtwork)
    .flatMap(u => u.artworks.filter(a => a.imageUrl?.startsWith("https://")).map(a => ({ u, a })));

  return (
    <div style={{ background: "white", borderRadius: RADIUS, padding: "24px 28px", boxShadow: "0 2px 12px rgba(0,0,0,0.06)", marginBottom: 24 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 4 }}>
        <div style={{ fontFamily: "'Cormorant Garamond',serif", fontSize: "1.3rem", fontWeight: 600 }}>Swipe demo</div>
        <div style={{ fontSize: "0.62rem", color: "#6a7260" }}>{cards.length}/{MAX_CARDS} cards</div>
      </div>
      <p style={{ fontSize: "0.72rem", color: "#6a7260", marginBottom: 16, lineHeight: 1.6 }}>
        The cards visitors swipe in the homepage hero. Add at least 3. Portrait images (3:4) look best.
        Only use work you have permission to show. With fewer than 2 cards the homepage shows the placeholder deck.
      </p>

      {error && <div style={{ fontSize: "0.7rem", color: "#a33", marginBottom: 12 }}>{error}</div>}

      <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 14 }}>
        {cards.map((c, i) => (
          <div key={c.id} style={{ display: "flex", gap: 12, padding: 10, border: "1px solid rgba(0,0,0,0.1)", borderRadius: RADIUS, alignItems: "flex-start", flexWrap: "wrap" }}>
            <label style={{ width: 72, height: 96, borderRadius: RADIUS, overflow: "hidden", background: "#e8e4db", flexShrink: 0, cursor: "pointer", position: "relative", display: "block" }} title="Replace image">
              {c.imageUrl && <img src={c.imageUrl} alt={c.title} style={{ width: "100%", height: "100%", objectFit: "cover" }} />}
              {busy === c.id && <span style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center", background: "rgba(255,255,255,0.7)", fontSize: "0.6rem" }}>{cardStep || "Uploading…"}</span>}
              <input type="file" accept="image/*,.heic,.heif" hidden onChange={e => replaceImage(c.id, e.target.files?.[0])} />
            </label>
            <div style={{ flex: 1, minWidth: 200, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <div><div style={label}>Title</div><input style={input} value={c.title} onChange={e => update(c.id, { title: e.target.value })} /></div>
              <div><div style={label}>Artist</div><input style={input} value={c.artist} onChange={e => update(c.id, { artist: e.target.value })} /></div>
              <div><div style={label}>Place</div><input style={input} value={c.place} placeholder="e.g. Montevideo" onChange={e => update(c.id, { place: e.target.value })} /></div>
              <div><div style={label}>Medium and size</div><input style={input} value={c.medium} placeholder="e.g. Oil on canvas · 60×80" onChange={e => update(c.id, { medium: e.target.value })} /></div>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
              <button style={smallBtn} onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up">↑</button>
              <button style={smallBtn} onClick={() => move(i, 1)} disabled={i === cards.length - 1} aria-label="Move down">↓</button>
              <button style={{ ...smallBtn, color: "#a33" }} onClick={() => remove(c.id)}>Remove</button>
            </div>
          </div>
        ))}
        {busy && busy.startsWith("sd_") && !cards.some(c => c.id === busy) && (
          <div style={{ fontSize: "0.7rem", color: "#6a7260" }}>{cardStep || "Uploading…"}</div>
        )}
      </div>

      {cards.length < MAX_CARDS && (
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 14 }}>
          <label style={{ ...smallBtn, padding: "9px 14px", background: "#14120e", color: "#f7f5f0", border: "none" }}>
            Upload image
            <input type="file" accept="image/*,.heic,.heif" hidden onChange={e => { addFromUpload(e.target.files?.[0]); e.target.value = ""; }} />
          </label>
          {platformArt.length > 0 && (
            <button style={{ ...smallBtn, padding: "9px 14px" }} onClick={() => setPicking(p => !p)}>
              {picking ? "Close" : "Pick from platform artworks"}
            </button>
          )}
        </div>
      )}

      {error && <div style={{ fontSize: "0.7rem", color: "#a33", margin: "-4px 0 14px" }}>{error}</div>}

      {picking && (
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 18 }}>
          {platformArt.map(({ u, a }) => {
            const added = cards.some(c => c.id === `sd_${u.uid}_${a.id}`);
            return (
              <div key={u.uid + a.id} onClick={() => !added && addFromPlatform(u, a)}
                style={{ width: 90, cursor: added ? "default" : "pointer", opacity: added ? 0.4 : 1, border: "1px solid rgba(0,0,0,0.1)", borderRadius: RADIUS, overflow: "hidden" }}>
                <img src={a.imageUrl} alt={a.title} style={{ width: "100%", height: 110, objectFit: "cover", display: "block" }} />
                <div style={{ padding: "4px 6px", fontSize: "0.56rem", lineHeight: 1.3 }}>{a.title || "Untitled"}<br /><span style={{ color: "#6a7260" }}>{u.name}</span></div>
              </div>
            );
          })}
        </div>
      )}

      <div style={{ borderTop: "1px solid rgba(0,0,0,0.08)", paddingTop: 14, display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <div style={{ width: 54, height: 70, borderRadius: RADIUS, overflow: "hidden", background: "#e8e4db", flexShrink: 0 }}>
          {yourWork && <img src={yourWork} alt="Your work" style={{ width: "100%", height: "100%", objectFit: "cover" }} />}
        </div>
        <div style={{ flex: 1, minWidth: 180 }}>
          <div style={{ fontSize: "0.78rem", fontWeight: 600 }}>Match screen image</div>
          <div style={{ fontSize: "0.65rem", color: "#6a7260", lineHeight: 1.5 }}>Shown as "Your work" next to the matched piece. Optional. Saves on its own.</div>
          {yourWorkMsg && <div style={{ fontSize: "0.68rem", marginTop: 4, color: yourWorkMsg.startsWith("Saved") || yourWorkMsg === "Removed." ? "#5a7a5e" : "#a33" }}>{yourWorkMsg}</div>}
        </div>
        <label style={{ ...smallBtn, padding: "9px 14px", display: "inline-block" }}>
          {busy === "your-work" ? (yourWorkStep || "Uploading…") : yourWork ? "Replace" : "Upload"}
          <input type="file" accept="image/*,.heic,.heif" hidden onChange={e => { setYourWork(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
        {yourWork && <button style={{ ...smallBtn, color: "#a33", padding: "9px 14px" }} onClick={removeYourWork}>Remove</button>}
      </div>
    </div>
  );
}
