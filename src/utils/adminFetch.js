import { auth } from "../firebase";

// fetch() for admin-only Netlify functions: adds the signed in user's Firebase token.
export async function adminFetch(url, options = {}) {
  const user = auth.currentUser;
  if (!user) throw new Error("You need to be signed in to send emails.");
  const token = await user.getIdToken();
  return fetch(url, { ...options, headers: { ...(options.headers || {}), Authorization: `Bearer ${token}` } });
}
