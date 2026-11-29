const { initializeApp, getApps, cert } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const nodemailer = require('nodemailer');

const SITE = (process.env.SITE_URL || 'https://cdm-id-pwa.vercel.app').replace(/\/$/, '');
const ID_RE = /^[A-Za-z0-9_-]{1,100}$/;
const MAX_AGE_MS = 15 * 60 * 1000; // only fresh alerts are emailed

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

function emailHtml({ name, message, requestNo, status }) {
  return `
  <div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#1c2b22">
    <h2 style="color:#1F7A4D;margin-bottom:4px">Colegio de Montalban</h2>
    <p style="margin-top:0;color:#5b6b61">Student ID Issuance and Replacement System</p>
    <p>${name ? `Hello ${esc(name)},` : 'Hello,'}</p>
    <p>The Registrar updated your ID request.</p>
    <div style="background:#F1F8F4;border-left:4px solid #1F7A4D;padding:12px 14px;border-radius:6px;margin:16px 0">
      ${esc(message)}
    </div>
    <p style="font-size:14px;color:#5b6b61;margin:0">Request: <b>${esc(requestNo)}</b>${status ? `<br>Current status: <b>${esc(status)}</b>` : ''}</p>
    <p style="margin:24px 0">
      <a href="${esc(SITE)}" style="background:#1F7A4D;color:#fff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:bold">Open the app</a>
    </p>
    <p style="font-size:13px;color:#5b6b61">This is an automatic message. You can also see it under Alerts in the app.</p>
  </div>`;
}

// Marks the alert as "email being sent" in one transaction, so two calls at once cannot both send it.
async function claim(ref) {
  return db.runTransaction(async (t) => {
    const snap = await t.get(ref);
    if (!snap.exists) return { code: 404 };
    const data = snap.data();
    if (data.emailSentAt) return { code: 'done' };
    const created = data.createdAt && data.createdAt.toMillis ? data.createdAt.toMillis() : 0;
    if (!created || Date.now() - created > MAX_AGE_MS) return { code: 'old' };
    t.update(ref, { emailSentAt: FieldValue.serverTimestamp() });
    return { code: 'ok', data };
  });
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

  const notificationId = String(req.body?.notificationId || '');
  if (!ID_RE.test(notificationId)) return res.status(400).json({ error: 'notificationId is required.' });

  let ref;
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
    const me = await db.collection('users').doc(uid).get();
    if (!me.exists || me.data().role !== 'admin' || me.data().status !== 'Active') {
      return res.status(403).json({ error: 'Admin access required.' });
    }

    ref = db.collection('notifications').doc(notificationId);
    const c = await claim(ref);
    if (c.code === 404) return res.status(404).json({ error: 'Alert not found.' });
    if (c.code === 'old') return res.status(400).json({ error: 'This alert is too old to email.' });
    if (c.code === 'done') return res.status(200).json({ ok: true, skipped: 'already-sent' });
    claimed = true;

    const alert = c.data;
    const student = await getAuth().getUser(alert.uid);
    if (!student.email) return res.status(200).json({ ok: true, skipped: 'no-email' });

    // Extra details are nice to have. If they cannot be read, the email is still sent.
    let status = '';
    let name = '';
    try {
      const reqSnap = await db.collection('requests').doc(String(alert.requestNo)).get();
      if (reqSnap.exists) {
        status = reqSnap.data().status || '';
        const studentNo = reqSnap.data().studentNo;
        if (studentNo) {
          // fieldMask: download only the name, not the stored ID photo
          const [stu] = await db.getAll(db.collection('registrar_students').doc(String(studentNo)), { fieldMask: ['name'] });
          if (stu && stu.exists) name = stu.data().name || '';
        }
      }
    } catch (e) {
      console.warn('send-notification: extra details skipped:', e.message);
    }

    const info = { name, message: alert.message, requestNo: alert.requestNo, status };
    await mailer.sendMail({
      from: `"CdM Student ID" <${process.env.SMTP_USER}>`,
      to: student.email,
      subject: `Update on your ID request ${alert.requestNo}`,
      text: `${name ? `Hello ${name},` : 'Hello,'}\n\nThe Registrar updated your ID request.\n\n${alert.message}\n\n`
        + `Request: ${alert.requestNo}${status ? `\nCurrent status: ${status}` : ''}\n\nOpen the app: ${SITE}`,
      html: emailHtml(info),
    });
    sent = true;
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error('send-notification failed:', e.code || '', e.message);
    return res.status(502).json({ error: 'Could not send the email.' });
  } finally {
    // Anything that did not end in a sent email gives the alert back, so it can be tried again.
    if (claimed && !sent && ref) {
      try {
        await ref.update({ emailSentAt: FieldValue.delete() });
      } catch (e) {
        console.error('send-notification: could not release the alert:', e.message);
      }
    }
  }
};