// Sending email (password reset) through Resend's HTTP API: https://resend.com
// Set RESEND_API_KEY and MAIL_FROM (e.g. "TripMate <hello@yourdomain.com>"). Without a key, in development
// the email is printed to the server console instead so the flow can be tested locally.
const isProd = () => process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);

export async function sendMail({ to, subject, text, html }) {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    if (isProd()) {
      console.warn('[mail] RESEND_API_KEY is not set: email not sent');
      return { sent: false };
    }
    console.log(`\n[mail:dev] To: ${to}\n[mail:dev] Subject: ${subject}\n${text}\n`);
    return { sent: false, dev: true };
  }
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: process.env.MAIL_FROM || 'TripMate <onboarding@resend.dev>', to: [to], subject, text, html }),
  });
  if (!r.ok) {
    const body = await r.text().catch(() => '');
    console.warn(`[mail] Resend refused (${r.status}): ${body.slice(0, 200)}`);
    return { sent: false };
  }
  return { sent: true };
}

// The app's public address for links in emails. Never taken from the request (a forged Host/Origin
// header could otherwise point reset links at someone else's site).
export function appUrl() {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/+$/, '');
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  return `http://localhost:${process.env.PORT || 3000}`;
}
