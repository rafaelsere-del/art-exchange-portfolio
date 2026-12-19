// Emails the admin when someone submits an application.
// The recipient is fixed on the server (ADMIN_NOTIFY_EMAIL, or FROM_EMAIL if that isn't set),
// so this endpoint can't be used to send mail to anyone else.

const esc = (v, max = 600) =>
  String(v ?? "")
    .slice(0, max)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export default async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  const to = process.env.ADMIN_NOTIFY_EMAIL || process.env.FROM_EMAIL;
  if (!to || !process.env.BREVO_API_KEY) return json({ error: "Email not configured" }, 500);

  let a;
  try { a = await req.json(); } catch { return json({ error: "Bad request" }, 400); }
  if (!a?.name || !a?.email) return json({ error: "Missing fields" }, 400);

  const imageUrl = typeof a.artworkImageUrl === "string" &&
    a.artworkImageUrl.startsWith("https://firebasestorage.googleapis.com/") ? a.artworkImageUrl : null;
  const site = process.env.URL || "https://axiaart.com";

  const row = (label, value) => value ? `
    <tr>
      <td style="padding:6px 12px 6px 0;color:#6a7260;font-size:12px;text-transform:uppercase;letter-spacing:.08em;vertical-align:top;white-space:nowrap">${label}</td>
      <td style="padding:6px 0;color:#14120e;font-size:14px;line-height:1.5">${value}</td>
    </tr>` : "";

  const htmlContent = `
  <div style="background:#f7f5f0;padding:24px 12px;font-family:Helvetica,Arial,sans-serif">
    <div style="max-width:560px;margin:0 auto;background:#fff;border-radius:8px;overflow:hidden">
      <div style="background:#14120e;color:#f7f5f0;padding:18px 24px;font-family:Georgia,serif;font-size:20px;letter-spacing:.2em">
        AXIA <span style="color:#b8953a">◇</span> ART
      </div>
      <div style="padding:24px">
        <p style="margin:0 0 4px;color:#b8953a;font-size:12px;text-transform:uppercase;letter-spacing:.12em">New application</p>
        <h1 style="margin:0 0 18px;font-family:Georgia,serif;font-weight:normal;font-size:26px;color:#14120e">${esc(a.name, 120)}</h1>
        ${imageUrl ? `<img src="${esc(imageUrl, 2000)}" alt="" style="width:100%;max-height:360px;object-fit:cover;border-radius:6px;margin-bottom:18px">` : ""}
        <table style="border-collapse:collapse;width:100%">
          ${row("Email", `<a href="mailto:${esc(a.email, 200)}" style="color:#b8953a">${esc(a.email, 200)}</a>`)}
          ${row("Location", esc(a.location, 200))}
          ${row("Artwork", esc([a.artworkTitle, a.artworkDescription].filter(Boolean).join(" · "), 400))}
          ${row("Statement", esc(a.artistStatement, 1200))}
          ${row("Bio", esc(a.bio, 600))}
        </table>
        <a href="${esc(site, 200)}" style="display:inline-block;margin-top:22px;background:#b8953a;color:#14120e;text-decoration:none;padding:12px 20px;border-radius:6px;font-size:13px;letter-spacing:.1em;text-transform:uppercase">Review in admin</a>
        <p style="margin:14px 0 0;color:#6a7260;font-size:12px">Sign in, then open Admin › Applications.</p>
      </div>
    </div>
  </div>`;

  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "Content-Type": "application/json", "api-key": process.env.BREVO_API_KEY },
    body: JSON.stringify({
      sender: { name: "Axia Art", email: process.env.FROM_EMAIL },
      to: [{ email: to }],
      ...(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a.email) ? { replyTo: { email: String(a.email).slice(0, 200), name: String(a.name).slice(0, 120) } } : {}),
      subject: `New application: ${String(a.name).slice(0, 80)}`,
      htmlContent,
    }),
  });

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    console.error("Brevo error", res.status, data);
    return json({ error: "Email failed", brevoStatus: res.status, brevoCode: data?.code, brevoMessage: data?.message }, 502);
  }
  return json({ success: true });
};

export const config = { path: "/api/notify-application" };
