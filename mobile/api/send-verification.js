// Vercel serverless function: POST /api/send-verification
// Header:  Authorization: Bearer <the guest's Firebase ID token>
//
// Registration step 3. Generates a 6-digit verification PIN, stores its salted SHA-256 hash in
// Firestore (verify_pins/{uid}, server-only), and emails the PIN to the Registrar's email for
// this student. No email or password is attached to Firebase Auth until the PIN is verified.
const crypto = require('crypto');
const { initializeApp, getApps, cert } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');
const nodemailer = require('nodemailer');

let db;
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
  if (!db) db = getFirestore();
  if (!mailer) {
    mailer = nodemailer.createTransport({
      service: 'gmail',
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });
  }
}

const PIN_TTL_MS = 10 * 60_000;
const COOLDOWN_MS = 60_000;

function emailHtml(pin) {
  return `
  <div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#1c2b22">
    <h2 style="color:#0E3B2A;margin-bottom:4px">Colegio de Montalban</h2>
    <p style="margin-top:0;color:#5b6b61">Student ID Issuance and Replacement System</p>
    <p>Enter this 6-digit verification code in the app to confirm your email address:</p>
    <div style="margin:24px 0;padding:18px;background:#E6F0EB;border-radius:12px;text-align:center">
      <span style="font-size:32px;font-weight:800;letter-spacing:8px;color:#0E3B2A">${pin}</span>
    </div>
    <p style="font-size:13px;color:#5b6b61">This code expires in 10 minutes. Do not share it with anyone.</p>
    <p style="font-size:13px;color:#5b6b61">If you didn't start creating a CdM Student ID account, you can ignore this email.</p>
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
  if (!token) return res.status(401).json({ error: 'Start the registration again.' });

  let uid = '';
  let wrotePin = false;
  try {
    init();
    const decoded = await getAuth().verifyIdToken(token);
    uid = decoded.uid;

    const v = await db.collection('verifications').doc(uid).get();
    if (!v.exists) return res.status(403).json({ error: 'Start the registration again.' });
    if (v.data().emailVerified === true) return res.status(200).json({ ok: true, verified: true });

    const studentNo = v.data().studentNo;
    const taken = await db.collection('registered_students').doc(studentNo).get();
    if (taken.exists) return res.status(409).json({ error: 'This student number already has an account.' });

    const reg = await db.collection('registrar_students').doc(studentNo).get();
    const email = String(reg.exists ? reg.data().email || '' : '').trim().toLowerCase();
    if (!email) return res.status(400).json({ error: 'Your Registrar record has no email yet. Please see the Registrar.' });

    const pinRef = db.collection('verify_pins').doc(uid);
    const existing = await pinRef.get();
    const now = Date.now();
    if (existing.exists && now - (existing.data().sentAt || 0) < COOLDOWN_MS) {
      return res.status(429).json({ error: 'Please wait a minute before asking for another code.' });
    }

    const pin = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
    const salt = crypto.randomBytes(16).toString('hex');
    const pinHash = crypto.createHash('sha256').update(`${salt}:${pin}`).digest('hex');

    await pinRef.set({
      pinHash,
      salt,
      expiresAt: now + PIN_TTL_MS,
      attempts: 0,
      sentAt: now,
    });
    wrotePin = true;

    await mailer.sendMail({
      from: `"CdM Student ID" <${process.env.SMTP_USER}>`,
      to: email,
      subject: 'Your CdM Student ID verification code',
      text: `Your 6-digit verification code is: ${pin}\n\nThis code expires in 10 minutes. If you didn't request this, ignore this email.`,
      html: emailHtml(pin),
    });

    return res.status(200).json({ ok: true });
  } catch (e) {
    if (uid && wrotePin) {
      await db.collection('verify_pins').doc(uid).delete().catch(() => {});
    }
    console.error('send-verification failed:', e.code || '', e.message); // never log the PIN
    const code = String(e.code || '');
    if (code.startsWith('auth/') && (code.includes('id-token') || code.includes('argument-error'))) {
      return res.status(401).json({ error: 'Your session expired. Please start again.' });
    }
    return res.status(500).json({ error: 'Could not send the verification code.' });
  }
};
