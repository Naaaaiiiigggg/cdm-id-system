// Vercel serverless function: POST /api/send-reset  { "email": "student@example.com" }
//
// Why this exists: Firebase blocks custom email-template / action-URL changes on this project,
// so its own reset email can't open our ResetPassword page. Here we ask Firebase (Admin SDK)
// for a one-time reset code, build a link to OUR page, and send it with our own mailer.
// Firebase still verifies the code and saves the new password (see ResetPassword.js).
//
// Env vars (Vercel > Project > Settings > Environment Variables):
//   FIREBASE_SERVICE_ACCOUNT  the full service-account JSON (one line)
//   SMTP_USER                 Gmail address that sends the emails
//   SMTP_PASS                 Gmail App Password (needs 2-step verification on)
//   SITE_URL                  optional, default https://cdm-id-pwa.vercel.app
const { initializeApp, getApps, cert } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const nodemailer = require('nodemailer');

const SITE = (process.env.SITE_URL || 'https://cdm-id-pwa.vercel.app').replace(/\/$/, '');
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Set up Firebase Admin and the mailer on first use, with clear errors if a setting is missing.
let mailer;
function init() {
  const missing = ['FIREBASE_SERVICE_ACCOUNT', 'SMTP_USER', 'SMTP_PASS'].filter((k) => !process.env[k]);
  if (missing.length) throw new Error('Missing environment variables: ' + missing.join(', '));
  if (!getApps().length) {
    let key;
    try {
      key = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
    } catch (e) {
      throw new Error('FIREBASE_SERVICE_ACCOUNT is not valid JSON (paste the whole key file contents)');
    }
    initializeApp({ credential: cert(key) });
  }
  if (!mailer) {
    mailer = nodemailer.createTransport({
      service: 'gmail',
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });
  }
}

// Very small per-instance throttle: 1 request per email per 60 s (demo-level protection against spam).
const lastSent = new Map();

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

function emailHtml(url) {
  return `
  <div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#1c2b22">
    <h2 style="color:#1F7A4D;margin-bottom:4px">Colegio de Montalban</h2>
    <p style="margin-top:0;color:#5b6b61">Student ID Issuance and Replacement System</p>
    <p>We received a request to reset your password. Click the button below to choose a new one.</p>
    <p style="margin:24px 0">
      <a href="${esc(url)}" style="background:#1F7A4D;color:#fff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:bold">Set a new password</a>
    </p>
    <p style="font-size:13px;color:#5b6b61">If the button doesn't work, copy this link into your browser:<br>
      <span style="word-break:break-all">${esc(url)}</span></p>
    <p style="font-size:13px;color:#5b6b61">The link can be used once and expires soon. If you didn't ask for this, you can ignore this email; your password stays the same.</p>
  </div>`;
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const email = String(req.body?.email || '').trim().toLowerCase();
  if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'Enter a valid email address.' });

  const now = Date.now();
  if (now - (lastSent.get(email) || 0) < 60_000) {
    return res.status(429).json({ error: 'Too many attempts. Please wait a minute.' });
  }
  lastSent.set(email, now);

  try {
    init();
    // Firebase creates the one-time code; we only reuse its code, not its link.
    const link = await getAuth().generatePasswordResetLink(email);
    const code = new URL(link).searchParams.get('oobCode');
    const url = `${SITE}/?mode=resetPassword&oobCode=${encodeURIComponent(code)}`;
    await mailer.sendMail({
      from: `"CdM Student ID" <${process.env.SMTP_USER}>`,
      to: email,
      subject: 'Reset your CdM Student ID password',
      text: `Open this link to set a new password:\n${url}\n\nIf you didn't ask for this, ignore this email.`,
      html: emailHtml(url),
    });
  } catch (e) {
    // Unknown email, Firebase error or mail error: log the reason (never the link) and answer the same,
    // so nobody can use this endpoint to find out which emails are registered.
    console.error('send-reset failed:', e.code || '', e.message);
  }
  return res.status(200).json({ ok: true });
};
