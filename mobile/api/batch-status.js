// Vercel serverless function: POST /api/batch-status
// Header:  Authorization: Bearer <the Registrar's Firebase ID token>
// Body:
//   {
//     "requestNos": ["REQ-20261206-A1B2", ...],        // 1 to 200, no duplicates
//     "status": "Under Review" | "Approved" | "For Printing" | "Ready for Pickup" | "Claimed" | "Rejected",
//     "notes": { "REQ-20261206-A1B2": "reason" },      // Rejected only: one reason per request (required)
//     "pickup": { "date": "YYYY-MM-DD", "from": "09:00", "to": "11:00", "bring": "Claim slip" }
//                                                      // Ready for Pickup only: ONE schedule for the whole batch
//   }
//
// Each request is checked on its own, from its current status in the database, with the same rules as
// the single update (mobile/src/services/requests.js updateRequest and mobile/src/data/stageRules.js).
// A request that fails a check is skipped with a reason, and the rest of the batch still goes through.
const { initializeApp, getApps, cert } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');

// Keep identical to mobile/src/data/stageRules.js and firestore.rules (validMove).
const ALLOWED = {
  Submitted: ['Under Review', 'Rejected'],
  'Under Review': ['Approved', 'Rejected'],
  Approved: ['For Printing'],
  'For Printing': ['Ready for Pickup'],
  'Ready for Pickup': ['Claimed'],
  Claimed: [],
  Rejected: ['Under Review'],
};
// Stage order used for the stage dates (same as theme.js STATUSES; Rejected is handled separately).
const STAGES = ['Submitted', 'Under Review', 'Approved', 'For Printing', 'Ready for Pickup', 'Claimed'];
const TARGETS = ['Under Review', 'Approved', 'For Printing', 'Ready for Pickup', 'Claimed', 'Rejected'];
const PRINT_STAGES = ['For Printing', 'Ready for Pickup', 'Claimed']; // need the photo and the signature

const MAX_REQUESTS = 200;
const CHUNK = 100;       // 3 writes per request (request, alert, audit): 300 per commit, under Firestore's 500
const CONCURRENCY = 10;  // alerts sent at a time
const REQ_RE = /^REQ-\d{8}-[A-Z0-9]{4}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{2}:\d{2}$/;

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

const todayManila = () => new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
const isRealDate = (d) => new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;
const dateText = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', {
  weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC',
});

// The same wording as the single update, so students see the same alert either way.
function pickupSentence(p) {
  const time = p.from && p.to ? `, ${p.from} to ${p.to}` : p.from ? `, from ${p.from}` : '';
  return ` Pick it up on ${dateText(p.date)}${time}.${p.bring ? ` Bring: ${p.bring}.` : ''}`;
}
function alertText(no, status, note, pickup) {
  let m;
  if (status === 'Rejected') m = `Your ID request ${no} was rejected.`;
  else {
    m = `Your ID request ${no} is now: ${status}.`;
    if (pickup && status === 'Ready for Pickup') m += pickupSentence(pickup);
  }
  if (note) m += ` Note: ${note}`;
  return m.slice(0, 600);
}

// The stage dates, as the single update keeps them.
function nextStageDates(prev = {}, status) {
  const i = STAGES.indexOf(status);
  const out = {};
  Object.entries(prev).forEach(([k, v]) => {
    if (status === 'Rejected') out[k] = v;
    else if (k !== 'Rejected' && STAGES.indexOf(k) <= i) out[k] = v;
  });
  out[status] = FieldValue.serverTimestamp();
  return out;
}

// Runs fn over items, `n` at a time.
async function pool(items, n, fn) {
  let i = 0;
  const workers = Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) {
      const item = items[i++];
      await fn(item);
    }
  });
  await Promise.all(workers);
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

    // ---- 1. Check the request as a whole (these mistakes stop the batch before anything changes)
    const body = req.body || {};
    const status = String(body.status || '');
    const list = Array.isArray(body.requestNos) ? body.requestNos.map((n) => String(n).trim()) : [];
    if (list.length < 1 || list.length > MAX_REQUESTS) {
      return res.status(422).json({ error: `Choose between 1 and ${MAX_REQUESTS} requests.` });
    }
    if (new Set(list).size !== list.length) {
      return res.status(422).json({ error: 'The same request appears more than once in the list.' });
    }
    if (list.some((n) => !REQ_RE.test(n))) {
      return res.status(422).json({ error: 'One or more request numbers are not valid.' });
    }
    if (!TARGETS.includes(status)) {
      return res.status(422).json({ error: 'Choose the stage to move the requests to.' });
    }

    let pickup = null;
    if (status === 'Ready for Pickup') {
      const p = body.pickup || {};
      const date = String(p.date || '');
      const from = String(p.from || '');
      const to = String(p.to || '');
      const bring = String(p.bring || '').trim();
      if (!DATE_RE.test(date) || !isRealDate(date)) return res.status(422).json({ error: 'Choose a real pickup date.' });
      if (date < todayManila()) return res.status(422).json({ error: 'The pickup date cannot be in the past.' });
      if ((from && !TIME_RE.test(from)) || (to && !TIME_RE.test(to))) {
        return res.status(422).json({ error: 'Pickup times must look like 09:00.' });
      }
      if (from && to && from >= to) return res.status(422).json({ error: 'The pickup end time must be after the start time.' });
      if (bring.length > 100) return res.status(422).json({ error: 'What to bring must be 100 characters or less.' });
      pickup = { date, from, to, bring };
    }

    // ---- 2. Check each request on its own
    const notes = body.notes && typeof body.notes === 'object' ? body.notes : {};
    const results = new Map(); // requestNo -> { result: 'updated' | 'skipped' | 'failed', reason }
    const skip = (no, reason) => results.set(no, { result: 'skipped', reason });

    const snaps = await db.getAll(...list.map((no) => db.collection('requests').doc(no)));
    const candidates = [];
    const studentNos = new Set();
    snaps.forEach((snap, i) => {
      const no = list[i];
      if (!snap.exists) return skip(no, 'Request not found.');
      candidates.push({ no, ref: snap.ref, data: snap.data() });
      if (snap.data().studentNo) studentNos.add(snap.data().studentNo);
    });

    // Photo and signature, needed from For Printing on (same check as firestore.rules printReady).
    const ready = new Map();
    if (PRINT_STAGES.includes(status) && studentNos.size) {
      const sns = [...studentNos];
      const [regs, sigs] = await Promise.all([
        db.getAll(...sns.map((s) => db.collection('registrar_students').doc(s))),
        db.getAll(...sns.map((s) => db.collection('student_signatures').doc(s))),
      ]);
      sns.forEach((s, i) => ready.set(s, !!regs[i].exists && !!regs[i].data().photo && sigs[i].exists));
    }

    const toWrite = [];
    for (const c of candidates) {
      const cur = c.data.status;
      const note = status === 'Rejected' ? String(notes[c.no] || '').trim() : '';
      if (cur === status) skip(c.no, `Already ${status}.`);
      else if (cur === 'Claimed') skip(c.no, 'This request is Claimed and cannot be changed.');
      else if (!(ALLOWED[cur] || []).includes(status)) skip(c.no, `Can't move from ${cur} to ${status}.`);
      else if (status === 'Rejected' && !note) skip(c.no, 'Write a reason for rejecting.');
      else if (status === 'Rejected' && note.length > 200) skip(c.no, 'Keep the reason to 200 characters or less.');
      else if (PRINT_STAGES.includes(status) && !ready.get(c.data.studentNo)) {
        skip(c.no, "The Registrar photo or the student's signature is missing.");
      } else toWrite.push({ ...c, note });
    }

    // ---- 3. Save in chunks. Each chunk is one commit, so a failed chunk changes nothing in it.
    const alertIds = [];
    let updated = 0;
    for (let i = 0; i < toWrite.length; i += CHUNK) {
      const part = toWrite.slice(i, i + CHUNK);
      const batch = db.batch();
      const created = [];
      for (const c of part) {
        const alertRef = db.collection('notifications').doc();
        const changes = {
          status,
          adminNote: c.note,
          updatedAt: FieldValue.serverTimestamp(),
          stageDates: nextStageDates(c.data.stageDates, status),
        };
        if (pickup && status === 'Ready for Pickup') {
          changes.pickupDate = pickup.date;
          changes.pickupFrom = pickup.from;
          changes.pickupTo = pickup.to;
          changes.pickupBring = pickup.bring;
        }
        batch.update(c.ref, changes);
        batch.set(alertRef, {
          uid: c.data.uid, requestNo: c.no, message: alertText(c.no, status, c.note, pickup), createdAt: FieldValue.serverTimestamp(),
        });
        batch.set(db.collection('audit_logs').doc(), {
          action: `set_status:${status}`, target: c.no, by: decoded.uid, byEmail: decoded.email || null,
          createdAt: FieldValue.serverTimestamp(), detail: { from: c.data.status, to: status },
        });
        created.push({ no: c.no, alertId: alertRef.id });
      }
      try {
        await batch.commit();
        created.forEach((x) => { results.set(x.no, { result: 'updated' }); alertIds.push(x.alertId); updated += 1; });
      } catch (e) {
        console.error('batch-status commit failed:', e.code || '', e.message);
        part.forEach((c) => results.set(c.no, { result: 'failed', reason: 'Could not save. Please try again.' }));
      }
    }

    // One audit entry for the whole batch.
    const counts = { requested: list.length, updated, skipped: 0, failed: 0 };
    results.forEach((r) => { if (r.result === 'skipped') counts.skipped += 1; if (r.result === 'failed') counts.failed += 1; });
    await db.collection('audit_logs').add({
      action: `batch_set_status:${status}`, target: `${list.length} requests`, by: decoded.uid,
      byEmail: decoded.email || null, createdAt: FieldValue.serverTimestamp(), detail: counts,
    });

    // ---- 4. Email and push for each new alert, with the same functions the single update uses.
    // They run here, before the response, because a serverless function stops once it responds.
    const base = `https://${req.headers.host}`;
    const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
    let mailSent = 0;
    let mailFailed = 0;
    await pool(alertIds, CONCURRENCY, async (alertId) => {
      const payload = JSON.stringify({ notificationId: alertId });
      try {
        const r = await fetch(`${base}/api/send-notification`, { method: 'POST', headers, body: payload });
        if (r.ok) mailSent += 1; else mailFailed += 1;
      } catch (e) {
        mailFailed += 1;
      }
      // Push is best effort, like the single update: its result is not counted.
      await fetch(`${base}/api/send-push`, { method: 'POST', headers, body: payload }).catch(() => {});
    });

    return res.status(200).json({
      summary: counts,
      results: list.map((no) => ({ requestNo: no, ...(results.get(no) || { result: 'skipped', reason: 'Not checked.' }) })),
      notifications: { emailSent: mailSent, emailFailed: mailFailed },
    });
  } catch (e) {
    console.error('batch-status failed:', e.code || '', e.message);
    const code = String(e.code || '');
    if (code.startsWith('auth/') && (code.includes('id-token') || code.includes('argument-error'))) {
      return res.status(401).json({ error: 'Your session expired. Please sign in again.' });
    }
    return res.status(500).json({ error: 'The batch could not be completed. Please try again.' });
  }
};
