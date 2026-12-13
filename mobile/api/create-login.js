// Vercel serverless function: POST /api/create-login
// Header:  Authorization: Bearer <the guest's Firebase ID token>
// Body:    { "password": "..." }
//
// Registration step 4. The guest has already verified ownership of the Registrar's email via the
// 6-digit PIN (verifications/{uid}.emailVerified == true). This function attaches that email and
// the student's chosen password to the account with emailVerified: true, then returns the email
// so the client signs in with email + password (giving a standard token with email_verified=true).
const { initializeApp, getApps, cert } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');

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

// Same rules as the app (utils/format.js PASSWORD_RULES).
function passwordProblem(p) {
  if (typeof p !== 'string' || p.length < 8) return 'Your password must be at least 8 characters.';
  if (!/[A-Z]/.test(p)) return 'Your password needs one uppercase letter.';
  if (!/[a-z]/.test(p)) return 'Your password needs one lowercase letter.';
  if (!/\d/.test(p)) return 'Your password needs one number.';
  return '';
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

  const password = req.body?.password;
  const pwProblem = passwordProblem(password);
  if (pwProblem) return res.status(422).json({ error: pwProblem });

  try {
    init();
    const uid = (await getAuth().verifyIdToken(token)).uid;

    // The student must have passed step 1 (verify-student.js) AND step 3 (verify-pin.js).
    const v = await db.collection('verifications').doc(uid).get();
    if (!v.exists) return res.status(403).json({ error: 'Start the registration again.' });
    if (v.data().emailVerified !== true) {
      return res.status(403).json({ error: 'Verify your email with the 6-digit code first.' });
    }
    const studentNo = v.data().studentNo;

    const taken = await db.collection('registered_students').doc(studentNo).get();
    if (taken.exists) return res.status(409).json({ error: 'This student number already has an account.' });

    const reg = await db.collection('registrar_students').doc(studentNo).get();
    const email = String(reg.exists ? reg.data().email || '' : '').trim().toLowerCase();
    if (!email) return res.status(400).json({ error: 'Your Registrar record has no email yet. Please see the Registrar.' });

    const user = await getAuth().getUser(uid);
    if (user.email && user.email !== email) {
      return res.status(409).json({ error: 'This account already has a different email. Start the registration again.' });
    }

    // A login with this email may be left over from an earlier attempt by the SAME student that was never
    // verified and never saved a profile (the student closed the page at the email step). Remove only that.
    // Anything else (verified, has a profile, or belongs to another student number) is refused.
    let existing = null;
    try {
      existing = await getAuth().getUserByEmail(email);
    } catch (e) {
      if (e.code !== 'auth/user-not-found') throw e;
    }
    if (existing && existing.uid !== uid) {
      const profile = await db.collection('users').doc(existing.uid).get();
      const oldVerif = await db.collection('verifications').doc(existing.uid).get();
      const sameStudent = oldVerif.exists && oldVerif.data().studentNo === studentNo;
      if (!profile.exists && sameStudent) {
        await getAuth().deleteUser(existing.uid);
        await db.collection('verifications').doc(existing.uid).delete();
      } else {
        return res.status(409).json({
          error: 'This email is already used by another account. Please see the Registrar.',
        });
      }
    }

    try {
      await getAuth().updateUser(uid, { email, password, emailVerified: true });
    } catch (e) {
      if (e.code === 'auth/email-already-exists') {
        return res.status(409).json({
          error: 'This email is already used by another account. Please see the Registrar.',
        });
      }
      throw e;
    }

    return res.status(200).json({ ok: true, email });
  } catch (e) {
    console.error('create-login failed:', e.code || '', e.message);
    const code = String(e.code || '');
    if (code.startsWith('auth/') && (code.includes('id-token') || code.includes('argument-error'))) {
      return res.status(401).json({ error: 'Your session expired. Start the registration again.' });
    }
    return res.status(500).json({ error: 'Could not create your account. Please try again.' });
  }
};
