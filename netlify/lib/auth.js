// Checks that a request comes from a signed in Axia admin.
// Verifies the Firebase ID token against Google's public keys (no service account needed),
// then reads the caller's own users/{uid} doc with that same token to confirm role === "admin".
import { createRemoteJWKSet, jwtVerify } from "jose";

const PROJECT_ID = process.env.FIREBASE_PROJECT_ID || "artxart-b2e22";
const JWKS = createRemoteJWKSet(
  new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com")
);

export async function requireAdmin(req) {
  const header = req.headers.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return { ok: false, status: 401, error: "Not signed in" };

  let uid;
  try {
    const { payload } = await jwtVerify(token, JWKS, {
      issuer: `https://securetoken.google.com/${PROJECT_ID}`,
      audience: PROJECT_ID,
    });
    uid = payload.sub;
  } catch {
    return { ok: false, status: 401, error: "Invalid or expired sign in" };
  }

  const res = await fetch(
    `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/users/${encodeURIComponent(uid)}?mask.fieldPaths=role`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!res.ok) return { ok: false, status: 403, error: "Not allowed" };
  const doc = await res.json();
  if (doc?.fields?.role?.stringValue !== "admin") return { ok: false, status: 403, error: "Admins only" };

  return { ok: true, uid };
}
