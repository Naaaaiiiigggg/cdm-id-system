// Vercel serverless function: POST /api/send-request-received
// Header:  Authorization: Bearer <the student's Firebase ID token>
// Body:    { "requestNo": "REQ-20261129-AB12" }
//
// Called by the app right after a student submits an ID request. It
//   1. saves an in-app alert ("We received your request ...") so it shows under Alerts, and
//   2. emails the student a confirmation, from our Gmail sender (same setup and environment
//      variables as api/send-notification.js: FIREBASE_SERVICE_ACCOUNT, SMTP_USER, SMTP_PASS).
//
// Safety: the caller must be signed in and must OWN the request. The email address comes from the
// signed-in account, never from the request, so this cannot be used to email other people. Only a request
// made in the last 15 minutes is accepted, and each request can only be confirmed once.
const { initializeApp, getApps, cert } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const nodemailer = require('nodemailer');

const SITE = (process.env.SITE_URL || 'https://cdm-id-pwa.vercel.app').replace(/\/$/, '');
const ID_RE = /^[A-Za-z0-9_-]{1,100}$/;
const MAX_AGE_MS = 15 * 60 * 1000;
const ALREADY_EXISTS = 6; // gRPC code Firestore uses when a document id is taken

let mailer;
let db;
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

const esc = (s) => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

function when(ms) {
  try {
    return new Date(ms).toLocaleString('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short' });
  } catch (e) {
    return '';
  }
}

function emailHtml({ name, requestNo, type, reason, submitted }) {
  return `
  <div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#1c2b22">
    <h2 style="color:#1F7A4D;margin-bottom:4px">Colegio de Montalban</h2>
    <p style="margin-top:0;color:#5b6b61">Student ID Issuance and Replacement System</p>
    <p>${name ? `Hello ${esc(name)},` : 'Hello,'}</p>
    <p>We received your ID request. Here are the details:</p>
    <div style="background:#F1F8F4;border-left:4px solid #1F7A4D;padding:12px 14px;border-radius:6px;margin:16px 0;font-size:14px;line-height:1.7">
      Request number: <b>${esc(requestNo)}</b><br>
      Type: <b>${esc(type)}</b><br>
      ${reason ? `Reason: <b>${esc(reason)}</b><br>` : ''}
      ${submitted ? `Submitted: <b>${esc(submitted)}</b><br>` : ''}
      Status: <b>Submitted</b>
    </div>
    <p>The Registrar will review your request. You will get another email each time its status changes.</p>
    <p style="margin:24px 0">
      <a href="${esc(SITE)}" style="background:#1F7A4D;color:#fff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:bold">Open the app</a>
    </p>
    <p style="font-size:13px;color:#5b6b61">This is an automatic message. If you did not make this request, please contact the Registrar's Office.</p>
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

  const requestNo = String(req.body?.requestNo || '');
  if (!ID_RE.test(requestNo)) return res.status(400).json({ error: 'requestNo is required.' });

  let alertRef;
  let claimed = false;
  let sent = false;
  try {
    init();

    let uid;
    try {
      uid = (await getAuth().verifyIdToken(token)).uid;
    } catch (e) {
      return res.status(401).json({ error: 'Your session expired. Please sign in again.' });
    }

    const reqSnap = await db.collection('requests').doc(requestNo).get();
    // Same answer whether it does not exist or belongs to someone else.
    if (!reqSnap.exists || reqSnap.data().uid !== uid) return res.status(404).json({ error: 'Request not found.' });
    const r = reqSnap.data();
    const created = r.createdAt && r.createdAt.toMillis ? r.createdAt.toMillis() : 0;
    if (!created || Date.now() - created > MAX_AGE_MS) return res.status(400).json({ error: 'This request is too old to confirm.' });

    // One alert per request: a fixed id means a second call fails here instead of sending a second email.
    alertRef = db.collection('notifications').doc(`received-${requestNo}`);
    try {
      await alertRef.create({
        uid,
        requestNo,
        message: `We received your ID request ${requestNo} (${r.type}). The Registrar will review it soon.`,
        createdAt: FieldValue.serverTimestamp(),
        emailSentAt: FieldValue.serverTimestamp(),
      });
    } catch (e) {
      if (e && e.code === ALREADY_EXISTS) return res.status(200).json({ ok: true, skipped: 'already-sent' });
      throw e;
    }
    claimed = true;

    const student = await getAuth().getUser(uid);
    if (!student.email) return res.status(200).json({ ok: true, skipped: 'no-email' });

    // The name is nice to have. If it cannot be read, the email is still sent.
    let name = '';
    try {
      if (r.studentNo) {
        // fieldMask: download only the name, not the stored ID photo
        const [stu] = await db.getAll(db.collection('registrar_students').doc(String(r.studentNo)), { fieldMask: ['name'] });
        if (stu && stu.exists) name = stu.data().name || '';
      }
    } catch (e) {
      console.warn('send-request-received: name skipped:', e.message);
    }

    const info = { name, requestNo, type: r.type, reason: r.reason, submitted: when(created) };
    await mailer.sendMail({
      from: `"CdM Student ID" <${process.env.SMTP_USER}>`,
      to: student.email,
      subject: `We received your ID request ${requestNo}`,
      text: `${name ? `Hello ${name},` : 'Hello,'}\n\nWe received your ID request.\n\n`
        + `Request number: ${requestNo}\nType: ${r.type}\n${r.reason ? `Reason: ${r.reason}\n` : ''}`
        + `${info.submitted ? `Submitted: ${info.submitted}\n` : ''}Status: Submitted\n\n`
        + `The Registrar will review your request. You will get another email each time its status changes.\n\nOpen the app: ${SITE}`,
      html: emailHtml(info),
    });
    sent = true;
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error('send-request-received failed:', e.code || '', e.message);
    return res.status(502).json({ error: 'Could not send the email.' });
  } finally {
    // The in-app alert stays. Only the "email sent" mark is removed if no email went out.
    if (claimed && !sent && alertRef) {
      try {
        await alertRef.update({ emailSentAt: FieldValue.delete() });
      } catch (e) {
        console.error('send-request-received: could not clear the mark:', e.message);
      }
    }
  }
};
