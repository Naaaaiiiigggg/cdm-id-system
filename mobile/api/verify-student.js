// Vercel serverless function: POST /api/verify-student
// Header:  Authorization: Bearer <the guest's Firebase ID token>
// Body:    { "studentNo": "00-00000", "birthdate": "2000-01-31" }
//
// Registration step 1. The browser can no longer read the Registrar list itself. This function
// checks the student number and birthdate, and only on a match returns the record the student
// needs to confirm ("Is this you?") plus the email on the Registrar record. That email is the only
// address the account can be created with, so a stranger who knows the details still cannot
// finish registration without access to that inbox.
//
// The email is returned MASKED (g******012@gmail.com). The full address stays on the server and is used
// by api/create-login.js, so the guest never sees it.
// Brute-force limits (counted in Firestore, so they hold across serverless instances):
//   - 5 attempts per student number per 15 minutes
//   - 20 attempts per guest account per hour
const { initializeApp, getApps, cert } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');

const STUDENT_NO_RE = /^\d{2}-\d{5}$/;
const BIRTHDATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const NO_MATCH = 'We could not match this student number and birthdate with the Registrar list, or this number already has an account.';
const LIMITED = 'Too many attempts. Please wait a while and try again, or see the Registrar.';

function maskEmail(email) {
  const [local, domain] = email.split('@');
  if (local.length <= 2) return local[0] + '*'.repeat(local.length - 1) + '@' + domain;
  return local[0] + '*'.repeat(Math.max(local.length - 4, 1)) + local.slice(-3) + '@' + domain;
}

let db;
function init() {
  if (!process.env.FIREBASE_SERVICE_ACCOUNT) throw new Error('Missing environment variable: FIREBASE_SERVICE_ACCOUNT');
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
}

// Counts this attempt and returns false when the limit is already used up for the window.
async function allow(key, max, windowMs) {
  const ref = db.collection('verify_attempts').doc(key);
  return db.runTransaction(async (t) => {
    const snap = await t.get(ref);
    const d = snap.exists ? snap.data() : {};
    const now = Date.now();
    const inWindow = d.windowStart && now - d.windowStart < windowMs;
    const count = inWindow ? d.count : 0;
    if (count >= max) return false;
    t.set(ref, { count: count + 1, windowStart: inWindow ? d.windowStart : now });
    return true;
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
  if (!token) return res.status(401).json({ error: 'Start the registration again.' });

  const studentNo = String(req.body?.studentNo || '').trim();
  const birthdate = String(req.body?.birthdate || '').trim();
  if (!STUDENT_NO_RE.test(studentNo) || !BIRTHDATE_RE.test(birthdate)) {
    return res.status(400).json({ error: NO_MATCH });
  }

  try {
    init();
    const decoded = await getAuth().verifyIdToken(token);
    const uid = decoded.uid;

    const okStudent = await allow(`s_${studentNo}`, 5, 15 * 60_000);
    const okGuest = await allow(`u_${uid}`, 20, 60 * 60_000);
    if (!okStudent || !okGuest) return res.status(429).json({ error: LIMITED });

    // Already registered: same generic answer as a wrong birthdate, so this cannot be used to find accounts.
    const reg = await db.collection('registered_students').doc(studentNo).get();
    if (reg.exists) return res.status(400).json({ error: NO_MATCH });

    const snap = await db.collection('registrar_students').doc(studentNo).get();
    if (!snap.exists || snap.data().birthdate !== birthdate) {
      return res.status(400).json({ error: NO_MATCH });
    }
    const rec = snap.data();
    const email = String(rec.email || '').trim().toLowerCase();
    if (!email) return res.status(400).json({ error: 'Your Registrar record has no email yet. Please see the Registrar.' });

    // The rules check this record when the account is created (users create rule).
    await db.collection('verifications').doc(uid).set({
      studentNo, birthdate, emailVerified: false, createdAt: FieldValue.serverTimestamp(),
    });
    await db.collection('verify_pins').doc(uid).delete().catch(() => {});

    return res.status(200).json({
      studentNo,
      name: rec.name,
      program: rec.program,
      yearLevel: rec.yearLevel,
      emailMasked: maskEmail(email),
    });
  } catch (e) {
    console.error('verify-student failed:', e.code || '', e.message);
    const code = String(e.code || '');
    if (code.startsWith('auth/') && (code.includes('id-token') || code.includes('argument-error'))) {
      return res.status(401).json({ error: 'Your session expired. Start the registration again.' });
    }
    return res.status(500).json({ error: 'Could not check your details. Please try again.' });
  }
};
