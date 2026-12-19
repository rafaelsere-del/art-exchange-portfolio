/* Shared image helpers: every upload becomes a JPG of at most 1600px a side, so it shows
   in every browser (phone photos are often HEIC/HEIF, which most browsers can't display)
   and uploads fast on mobile. withTimeout makes sure no step can hang forever. */
export const MAX_SIDE = 1600;
export const isHeic = (file) => /hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name);

export const withTimeout = (promise, ms, message) =>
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

export async function toJpeg(file, onStep) {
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

