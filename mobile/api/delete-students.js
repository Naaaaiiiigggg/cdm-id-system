// Vercel serverless function: POST /api/delete-students
// Header:  Authorization: Bearer <the Registrar's Firebase ID token>
// Body:
//   {
//     "studentNos": ["99-00001", "25-90001", ...],   // 1 to 200, no duplicates, format 00-00000
//     "dryRun": true | false                          // true = only show what would be deleted
//   }
//
// Deletes the Registrar record (with its photo), the saved signature and the student's ID requests,
// the same as the demo delete script (demo/delete_test_students.py). Safety rules:
//   - a student who has an account (registered_students exists) is never deleted; listed as skipped
//   - a student number that is not on the Registrar list is listed as missing
//   - one audit log entry per deleted student (delete_registrar_student), so the Activity log stays complete
const { initializeApp, getApps, cert } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');

const MAX_STUDENTS = 200;
const NO_RE = /^\d{2}-\d{5}$/;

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

// Looks at each student and sorts them into: to delete, skipped (has an account), missing (not on the list).
async function plan(nos) {
  const willDelete = [];
  const skipped = [];
  const missing = [];
  for (const no of nos) {
    const ref = db.collection('registrar_students').doc(no);
    const snap = await ref.get();
    if (!snap.exists) { missing.push(no); continue; }
    const registered = await db.collection('registered_students').doc(no).get();
    if (registered.exists) { skipped.push({ studentNo: no, reason: 'Has an account. Suspend it instead.' }); continue; }
    const sig = await db.collection('student_signatures').doc(no).get();
    const reqs = await db.collection('requests').where('studentNo', '==', no).get();
    willDelete.push({
      studentNo: no,
      name: snap.data().name || '',
      photo: !!snap.data().photo,
      signature: sig.exists,
      requests: reqs.docs.map((d) => d.id),
    });
  }
  return { willDelete, skipped, missing };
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

  try {
    init();
    const decoded = await getAuth().verifyIdToken(token);
    const me = await db.collection('users').doc(decoded.uid).get();
    if (!me.exists || me.data().role !== 'admin' || me.data().status !== 'Active') {
      return res.status(403).json({ error: 'Admin access required' });
    }

    const body = req.body || {};
    const nos = Array.isArray(body.studentNos) ? body.studentNos.map((n) => String(n).trim()) : [];
    if (nos.length < 1 || nos.length > MAX_STUDENTS) {
      return res.status(422).json({ error: `Choose between 1 and ${MAX_STUDENTS} students.` });
    }
    if (new Set(nos).size !== nos.length) {
      return res.status(422).json({ error: 'The same student number appears more than once in the list.' });
    }
    if (!nos.every((n) => NO_RE.test(n))) {
      return res.status(422).json({ error: 'One or more student numbers are not valid (use 00-00000).' });
    }

    const found = await plan(nos);
    if (body.dryRun) {
      return res.status(200).json({ dryRun: true, ...found });
    }

    const deleted = [];
    for (const s of found.willDelete) {
      const batch = db.batch();
      batch.delete(db.collection('registrar_students').doc(s.studentNo));
      if (s.signature) batch.delete(db.collection('student_signatures').doc(s.studentNo));
      s.requests.forEach((rid) => batch.delete(db.collection('requests').doc(rid)));
      batch.set(db.collection('audit_logs').doc(), {
        action: 'delete_registrar_student',
        target: s.studentNo,
        by: decoded.uid,
        byEmail: decoded.email || '',
        createdAt: FieldValue.serverTimestamp(),
        ...(s.name ? { detail: { name: s.name.slice(0, 120) } } : {}),
      });
      await batch.commit();
      deleted.push(s.studentNo);
    }
    return res.status(200).json({ dryRun: false, deleted, skipped: found.skipped, missing: found.missing });
  } catch (e) {
    console.error('delete-students failed:', e.code || '', e.message);
    const code = String(e.code || '');
    if (code.startsWith('auth/') && (code.includes('id-token') || code.includes('argument-error'))) {
      return res.status(401).json({ error: 'Your session expired. Please sign in again.' });
    }
    return res.status(500).json({ error: 'The students could not be deleted. Please try again.' });
  }
};
