// Vercel serverless function: POST /api/send-verification
// Header:  Authorization: Bearer <the student's Firebase ID token>
//
// During registration the student's account has an email that nobody has proven yet.
// This function emails a verification link to THAT email, using our own Gmail sender
// (same setup as api/send-reset.js, same environment variables).
//
// Safety: the email address is read from the signed-in account itself, never from the request,
// so this cannot be used to send mail to other people. The link may only point back to our site
// (or to localhost, for testing).
const { initializeApp, getApps, cert } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const nodemailer = require('nodemailer');

const SITE = (process.env.SITE_URL || 'https://cdm-id-pwa.vercel.app').replace(/\/$/, '');
const ALLOWED_ORIGINS = [
  SITE,
  'http://localhost:8081',
  'http://localhost:8082',
  'http://localhost:19006',
  'http://127.0.0.1:8081',
];
const pickOrigin = (o) => {
  const x = String(o || '').replace(/\/$/, '');
  return ALLOWED_ORIGINS.includes(x) ? x : SITE;
};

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

// Small per-instance throttle: 1 email per account per 60 s.
const lastSent = new Map();

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

function emailHtml(url) {
  return `
  <div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#1c2b22">
    <h2 style="color:#1F7A4D;margin-bottom:4px">Colegio de Montalban</h2>
    <p style="margin-top:0;color:#5b6b61">Student ID Issuance and Replacement System</p>
    <p>Thanks for registering. Please confirm that this is your email address.</p>
    <p style="margin:24px 0">
      <a href="${esc(url)}" style="background:#1F7A4D;color:#fff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:bold">Verify my email</a>
    </p>
    <p style="font-size:13px;color:#5b6b61">If the button doesn't work, copy this link into your browser:<br>
      <span style="word-break:break-all">${esc(url)}</span></p>
    <p style="font-size:13px;color:#5b6b61">After verifying, go back to the registration screen. If you didn't create an account, you can ignore this email.</p>
  </div>`;
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const header = String(req.headers?.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return res.status(401).json({ error: 'Sign in first.' });

  let uid = '';
  try {
    init();
    const decoded = await getAuth().verifyIdToken(token);
    uid = decoded.uid;
    const user = await getAuth().getUser(uid);
    if (!user.email) return res.status(400).json({ error: 'This account has no email yet.' });
    if (user.emailVerified) return res.status(200).json({ ok: true, verified: true });

    const now = Date.now();
    if (now - (lastSent.get(uid) || 0) < 60_000) {
      return res.status(429).json({ error: 'Please wait a minute before asking for another email.' });
    }
    lastSent.set(uid, now);

    // Firebase creates the one-time code; we only reuse its code, not its link.
    const link = await getAuth().generateEmailVerificationLink(user.email);
    const code = new URL(link).searchParams.get('oobCode');
    const url = `${pickOrigin(req.body?.origin)}/?mode=verifyEmail&oobCode=${encodeURIComponent(code)}`;
    await mailer.sendMail({
      from: `"CdM Student ID" <${process.env.SMTP_USER}>`,
      to: user.email,
      subject: 'Verify your email for CdM Student ID',
      text: `Open this link to verify your email:\n${url}\n\nIf you didn't create an account, ignore this email.`,
      html: emailHtml(url),
    });
    return res.status(200).json({ ok: true });
  } catch (e) {
    if (uid) lastSent.delete(uid); // let the student try again right away
    console.error('send-verification failed:', e.code || '', e.message); // never log the link
    const code = String(e.code || '');
    if (code.startsWith('auth/') && (code.includes('id-token') || code.includes('argument-error'))) {
      return res.status(401).json({ error: 'Your session expired. Please start again.' });
    }
    return res.status(500).json({ error: 'Could not send the verification email.' });
  }
};
