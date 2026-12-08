import {
  Timestamp, collection, deleteField, doc, documentId, getDoc, getDocs, query, serverTimestamp, updateDoc, where, writeBatch,
} from 'firebase/firestore';
import { auth, db } from './firebase';
import { CLEARED, suspensionEnded, suspensionInfo } from '../utils/suspension';

// One Registrar record (read-only). Allowed only for the owner or an admin.
export async function getRegistrarRecord(studentNo) {
  const snap = await getDoc(doc(db, 'registrar_students', studentNo));
  return snap.exists() ? snap.data() : null;
}

// { '00-00000': { name, program, yearLevel }, ... } (admin only)
export async function getStudentMap() {
  const snap = await getDocs(collection(db, 'registrar_students'));
  const map = {};
  snap.forEach((d) => { map[d.id] = d.data(); });
  return map;
}

// Every Registrar student with their account status (admin only).
// Accounts whose suspension end date has passed are switched back to Active here.
export async function listAccounts() {
  const [regSnap, userSnap] = await Promise.all([
    getDocs(collection(db, 'registrar_students')),
    getDocs(query(collection(db, 'users'), where('role', '==', 'student'))),
  ]);
  const users = {};
  userSnap.forEach((d) => { users[d.data().studentNo] = { uid: d.id, ...d.data() }; });

  // auto-reactivation: the end date has passed
  const ended = Object.values(users).filter((u) => u.status === 'Suspended' && suspensionEnded(u));
  await Promise.all(ended.map(async (u) => {
    try {
      await updateDoc(doc(db, 'users', u.uid), { status: 'Active', ...CLEARED });
      Object.assign(u, { status: 'Active', ...CLEARED });
    } catch (e) { /* leave it suspended; the next visit tries again */ }
  }));

  const list = [];
  regSnap.forEach((d) => {
    const r = d.data();
    const u = users[d.id];
    const status = u ? u.status : 'Not registered';
    list.push({
      studentNo: d.id, name: r.name, program: r.program, yearLevel: r.yearLevel, contact: r.contact || '', personalEmail: r.email || '',
      photo: r.photo || '', birthdate: r.birthdate || '', address: r.address || '', guardian: r.guardian || '', guardianContact: r.guardianContact || '',
      uid: u ? u.uid : null, email: u ? u.email : '', status,
      suspension: u && status === 'Suspended' ? suspensionInfo(u) : null,
    });
  });
  return list.sort((a, b) => a.name.localeCompare(b.name));
}

// Admin: suspend an account.  { reason, message, until: Date | null, permanent: boolean }
// One batch: updates the account and writes an audit log entry.
export async function suspendAccount(account, { reason, message, until, permanent }) {
  const admin = auth.currentUser;
  const batch = writeBatch(db);
  batch.update(doc(db, 'users', account.uid), {
    status: 'Suspended',
    suspendedAt: serverTimestamp(),
    suspendedUntil: permanent ? null : Timestamp.fromDate(until),
    suspendPermanent: !!permanent,
    suspendReason: reason,
    suspendMessage: message,
  });
  batch.set(doc(collection(db, 'audit_logs')), {
    action: permanent ? 'suspend:permanent' : 'suspend:temporary', target: account.studentNo,
    by: admin.uid, byEmail: admin.email, createdAt: serverTimestamp(),
    // the Activity log shows the reason and, for a temporary suspension, the end date
    detail: { reason: String(reason).slice(0, 100), permanent: !!permanent, ...(permanent ? {} : { until: Timestamp.fromDate(until) }) },
  });
  await batch.commit();
}

// Admin: switch an account back on and clear the suspension details.
export async function reactivateAccount(account) {
  const admin = auth.currentUser;
  const batch = writeBatch(db);
  batch.update(doc(db, 'users', account.uid), { status: 'Active', ...CLEARED });
  batch.set(doc(collection(db, 'audit_logs')), {
    action: 'reactivate', target: account.studentNo,
    by: admin.uid, byEmail: admin.email, createdAt: serverTimestamp(),
  });
  await batch.commit();
}

// ---------------- Registrar list: add, edit, delete (admin only) ----------------
// These write to registrar_students. firestore.rules check the same rules again on the server.

// detail (optional): extra facts for the Activity log. For the Registrar list we keep the student's name,
// so the log still says who it was after the record is deleted.
const writeLog = (batch, action, target, detail) => {
  const admin = auth.currentUser;
  batch.set(doc(collection(db, 'audit_logs')), {
    action, target, by: admin.uid, byEmail: admin.email, createdAt: serverTimestamp(),
    ...(detail ? { detail } : {}),
  });
};
const nameDetail = (name) => (name ? { name: String(name).slice(0, 120) } : undefined);

const noPermission = (e, text) => (e && e.code === 'permission-denied' ? new Error(text) : e);

// data: { name, program, yearLevel, birthdate, contact, address, guardian, guardianContact } (see cleanStudent)
// photo (required): a JPEG data URI made by PhotoUploader. It is saved together with the student, in one step.
export async function addStudent(studentNo, data, photo) {
  if (!photo) throw new Error("Add the student's photo first. It is needed to print the ID.");
  const ref = doc(db, 'registrar_students', studentNo);
  if ((await getDoc(ref)).exists()) throw new Error(`${studentNo} is already on the Registrar list.`);
  const batch = writeBatch(db);
  batch.set(ref, { ...data, photo, photoUpdatedAt: serverTimestamp() });
  writeLog(batch, 'create_registrar_student', studentNo, nameDetail(data.name));
  writeLog(batch, 'upload_photo', studentNo, nameDetail(data.name));
  try {
    await batch.commit();
  } catch (e) {
    throw noPermission(e, 'Not allowed. Check that the latest Firestore rules are published.');
  }
}

export async function updateStudent(studentNo, data) {
  const batch = writeBatch(db);
  batch.update(doc(db, 'registrar_students', studentNo), data);
  writeLog(batch, 'update_registrar_student', studentNo, nameDetail(data.name));
  try {
    await batch.commit();
  } catch (e) {
    throw noPermission(e, 'Not allowed. Check that the latest Firestore rules are published.');
  }
}

// Only works for a student who has no account yet (the rules refuse it otherwise).
export async function deleteStudent(studentNo) {
  const ref = doc(db, 'registrar_students', studentNo);
  let name = '';
  try { name = (await getDoc(ref)).data()?.name || ''; } catch (e) { /* the log still works without the name */ }
  const batch = writeBatch(db);
  batch.delete(ref);
  writeLog(batch, 'delete_registrar_student', studentNo, nameDetail(name));
  try {
    await batch.commit();
  } catch (e) {
    throw noPermission(e, 'Could not delete. If this student already has an account, suspend the account instead. Otherwise check that the latest Firestore rules are published.');
  }
}

// ---------------- Student photo (admin only) ----------------
// The photo is a small JPEG data URI stored on the student's Registrar record, like the backend does.

export async function saveStudentPhoto(studentNo, dataUri) {
  const batch = writeBatch(db);
  batch.update(doc(db, 'registrar_students', studentNo), { photo: dataUri, photoUpdatedAt: serverTimestamp() });
  writeLog(batch, 'upload_photo', studentNo);
  try {
    await batch.commit();
  } catch (e) {
    throw noPermission(e, 'Not allowed. Check that the latest Firestore rules are published.');
  }
}

export async function removeStudentPhoto(studentNo) {
  const batch = writeBatch(db);
  batch.update(doc(db, 'registrar_students', studentNo), { photo: deleteField(), photoUpdatedAt: deleteField() });
  writeLog(batch, 'delete_photo', studentNo);
  try {
    await batch.commit();
  } catch (e) {
    throw noPermission(e, 'Not allowed. Check that the latest Firestore rules are published.');
  }
}

// ---------------- Import many students at once (admin only) ----------------
// rows: [{ studentNo, data }]  (see readStudents in utils/csvImport.js). The students are added WITHOUT a photo:
// the Registrar adds each photo afterwards (Accounts > "No photo"). An ID cannot be printed until the photo exists.
// Numbers that are already on the list are skipped, never overwritten. Written in batches of 100 students.
// Returns { added, skipped, failed: [{ studentNo, error }] }.
export async function importStudents(rows, onProgress) {
  const numbers = rows.map((r) => r.studentNo);
  const existing = new Set();
  for (let i = 0; i < numbers.length; i += 30) {
    const snap = await getDocs(query(collection(db, 'registrar_students'), where(documentId(), 'in', numbers.slice(i, i + 30))));
    snap.forEach((d) => existing.add(d.id));
  }
  const todo = rows.filter((r) => !existing.has(r.studentNo));
  let added = 0;
  const failed = [];
  for (let i = 0; i < todo.length; i += 100) {
    const part = todo.slice(i, i + 100);
    const batch = writeBatch(db);
    part.forEach((r) => {
      batch.set(doc(db, 'registrar_students', r.studentNo), r.data);
      writeLog(batch, 'create_registrar_student', r.studentNo, nameDetail(r.data.name));
    });
    try {
      await batch.commit();
      added += part.length;
    } catch (e) {
      const why = e && e.code === 'permission-denied' ? 'Not allowed. Check that the latest Firestore rules are published.' : (e && e.message) || 'Could not save.';
      part.forEach((r) => failed.push({ studentNo: r.studentNo, error: why }));
    }
    if (onProgress) onProgress(Math.min(i + 100, todo.length), todo.length);
  }
  return { added, skipped: rows.length - todo.length, failed };
}

// ---------------- Upload many photos at once (admin only) ----------------
// Looks up the Registrar records for these student numbers. Only the ones that exist are returned: { [studentNo]: { name, photo } }.
export async function findRegistrarStudents(studentNos) {
  const found = {};
  for (let i = 0; i < studentNos.length; i += 30) {
    const snap = await getDocs(query(collection(db, 'registrar_students'), where(documentId(), 'in', studentNos.slice(i, i + 30))));
    snap.forEach((d) => { found[d.id] = { name: d.data().name || '', photo: d.data().photo || '' }; });
  }
  return found;
}

// items: [{ studentNo, photo }] (a JPEG data URI each). Written in batches, kept under the request size limit.
// Returns { saved, failed: [{ studentNo, error }] }.
export async function savePhotos(items, onProgress) {
  let saved = 0;
  const failed = [];
  let i = 0;
  while (i < items.length) {
    // at most 100 students per batch, and about 5 MB of photos per batch
    const part = [];
    let chars = 0;
    while (i < items.length && part.length < 100 && chars + items[i].photo.length <= 5000000) {
      part.push(items[i]);
      chars += items[i].photo.length;
      i += 1;
    }
    if (part.length === 0) part.push(items[i++]); // one photo on its own (already checked to be under the limit)
    const batch = writeBatch(db);
    part.forEach((it) => {
      batch.update(doc(db, 'registrar_students', it.studentNo), { photo: it.photo, photoUpdatedAt: serverTimestamp() });
      writeLog(batch, 'upload_photo', it.studentNo);
    });
    try {
      await batch.commit();
      saved += part.length;
    } catch (e) {
      const why = e && e.code === 'permission-denied' ? 'Not allowed. Check that the latest Firestore rules are published.' : (e && e.message) || 'Could not save.';
      part.forEach((it) => failed.push({ studentNo: it.studentNo, error: why }));
    }
    if (onProgress) onProgress(Math.min(i, items.length), items.length);
  }
  return { saved, failed };
}

// ---------------- Delete many students at once (admin only) ----------------
// Calls api/delete-students.js, because deleting an ID request and a saved signature needs the server.
// dryRun: true returns { willDelete, skipped, missing } without deleting anything.
// Otherwise returns { deleted, skipped, missing }.
const DELETE_API = `${(process.env.EXPO_PUBLIC_API_BASE || 'https://cdm-id-pwa.vercel.app').replace(/[/]+$/, '')}/api/delete-students`;
export async function batchDeleteStudents(studentNos, { dryRun = false } = {}) {
  const user = auth.currentUser;
  if (!user) throw new Error('Your session expired. Please sign in again.');
  const token = await user.getIdToken();
  let r;
  try {
    r = await fetch(DELETE_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ studentNos, dryRun }),
    });
  } catch (e) {
    throw new Error('No connection. Check your internet and try again.');
  }
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || 'The students could not be deleted. Please try again.');
  return body;
}
