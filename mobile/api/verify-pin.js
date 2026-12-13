// Vercel serverless function: POST /api/verify-pin
// Header:  Authorization: Bearer <the guest's Firebase ID token>
// Body:    { "pin": "123456" }
//
// Verifies the 6-digit email PIN stored in verify_pins/{uid} (max 5 attempts, 10-minute expiry).
// On match, marks verifications/{uid}.emailVerified = true so create-login.js can then create the
// student's login credentials.
const crypto = require('crypto');
const { initializeApp, getApps, cert } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');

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

const MAX_ATTEMPTS = 5;

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const header = String(req.headers?.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return res.status(401).json({ error: 'Start the registration again.' });

  const pin = String(req.body?.pin || '').trim();
  if (!/^\d{6}$/.test(pin)) {
    return res.status(400).json({ error: 'Enter the 6-digit code sent to your email.' });
  }

  try {
    init();
    const uid = (await getAuth().verifyIdToken(token)).uid;
    const verifRef = db.collection('verifications').doc(uid);
    const pinRef = db.collection('verify_pins').doc(uid);

    const out = await db.runTransaction(async (t) => {
      const verifSnap = await t.get(verifRef);
      if (!verifSnap.exists) return { status: 403, error: 'Start the registration again.' };
      if (verifSnap.data().emailVerified === true) {
        t.delete(pinRef);
        return { status: 200, ok: true };
      }

      const pinSnap = await t.get(pinRef);
      if (!pinSnap.exists) {
        return { status: 400, error: 'No active verification code. Tap Resend code to get a new one.' };
      }

      const { pinHash, salt, expiresAt, attempts = 0 } = pinSnap.data();
      if (Date.now() > expiresAt) {
        t.delete(pinRef);
        return { status: 400, error: 'This code has expired. Tap Resend code to get a new one.' };
      }
      if (attempts >= MAX_ATTEMPTS) {
        t.delete(pinRef);
        return { status: 429, error: 'Too many wrong attempts. Tap Resend code to get a new one.' };
      }

      const candidate = crypto.createHash('sha256').update(`${salt}:${pin}`).digest('hex');
      const a = Buffer.from(candidate, 'hex');
      const b = Buffer.from(String(pinHash || ''), 'hex');
      const match = a.length === b.length && crypto.timingSafeEqual(a, b);

      if (!match) {
        const next = attempts + 1;
        if (next >= MAX_ATTEMPTS) {
          t.delete(pinRef);
          return { status: 429, error: 'Too many wrong attempts. Tap Resend code to get a new one.' };
        }
        t.update(pinRef, { attempts: next });
        const left = MAX_ATTEMPTS - next;
        return { status: 400, error: `Incorrect code. ${left} ${left === 1 ? 'try' : 'tries'} left.` };
      }

      t.delete(pinRef);
      t.update(verifRef, { emailVerified: true, verifiedAt: FieldValue.serverTimestamp() });
      return { status: 200, ok: true };
    });

    if (out.status !== 200) return res.status(out.status).json({ error: out.error });
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error('verify-pin failed:', e.code || '', e.message);
    const code = String(e.code || '');
    if (code.startsWith('auth/') && (code.includes('id-token') || code.includes('argument-error'))) {
      return res.status(401).json({ error: 'Your session expired. Start the registration again.' });
    }
    return res.status(500).json({ error: 'Could not verify the code. Please try again.' });
  }
};
