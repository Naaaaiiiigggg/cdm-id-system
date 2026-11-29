import {
  EmailAuthProvider, confirmPasswordReset, deleteUser, linkWithCredential,
  signInAnonymously, signInWithEmailAndPassword, signOut, verifyPasswordResetCode,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import { auth, db } from './firebase';
import { CLEARED, studentNotice, suspensionEnded } from '../utils/suspension';

// While a student is registering, the app must not jump into the main screens
// until the "Is this you?" confirmation has been shown.
let registering = false;
export const isRegistering = () => registering;
export const finishRegistration = () => { registering = false; };

// Loads the signed-in person's profile from Firestore.
// Returns null when the account has no profile yet.
export async function buildSession(user) {
  const snap = await getDoc(doc(db, 'users', user.uid));
  if (!snap.exists()) return null;
  let p = snap.data();
  if (p.status === 'Suspended' && suspensionEnded(p)) {
    // The suspension period is over: the student's own sign-in switches the account back on
    // (firestore.rules allow this only when the end date has passed).
    try {
      await updateDoc(doc(db, 'users', user.uid), { status: 'Active', ...CLEARED });
      p = { ...p, status: 'Active' };
    } catch (e) {
      // Another sign-in check may have just done it: read the account again.
      p = (await getDoc(doc(db, 'users', user.uid))).data();
    }
  }
  if (p.status !== 'Active') {
    const e = new Error(studentNotice(p));
    e.code = 'app/suspended';
    throw e;
  }
  const session = {
    uid: user.uid, email: user.email, role: p.role,
    studentNo: p.studentNo || null, staffId: p.staffId || null, name: p.name || '',
  };
  if (p.role === 'student') {
    const r = await getDoc(doc(db, 'registrar_students', p.studentNo));
    if (r.exists()) {
      const d = r.data();
      session.name = d.name;
      session.program = d.program;
      session.yearLevel = d.yearLevel;
    }
  }
  return session;
}

export async function signIn(email, password) {
  const cred = await signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
  try {
    const s = await buildSession(cred.user);
    if (!s) throw new Error('This account is not set up yet. Please contact the Registrar.');
    return s;
  } catch (e) {
    await signOut(auth);
    throw e;
  }
}

export const signOutUser = () => signOut(auth);

// Firebase's own reset email can't point to our page (custom action URL is blocked on this project),
// so our serverless function (api/send-reset.js) creates the reset code and emails the link itself.
// The link opens ResetPassword.js, which still uses Firebase to verify the code and save the password.
const RESET_API = 'https://cdm-id-pwa.vercel.app/api/send-reset';
export async function sendReset(email) {
  let r;
  try {
    r = await fetch(RESET_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email.trim().toLowerCase() }),
    });
  } catch (e) {
    const err = new Error('No connection. Check your internet and try again.');
    err.code = 'auth/network-request-failed';
    throw err;
  }
  if (r.status === 429) {
    const err = new Error('Too many attempts. Please wait a few minutes and try again.');
    err.code = 'auth/too-many-requests';
    throw err;
  }
  if (!r.ok) throw new Error('We could not send the reset email right now. Please try again.');
}

// The reset link in the email opens our own page (ResetPassword.js) with a one-time code.
// checkResetCode: is the code still valid? Resolves with the account's email.
// finishReset: saves the new password (the code can be used only once).
export const checkResetCode = (code) => verifyPasswordResetCode(auth, code);
export const finishReset = (code, password) => confirmPasswordReset(auth, code, password);

/* Registration
   1. verifyStudent: temporary guest login; Firestore rules confirm student number +
      birthdate against the Registrar record (the list itself is never exposed).
      Then that one record is read for "Is this you?".
   2. createLogin: the guest is upgraded to a real account with the personal email. */
export async function verifyStudent({ studentNo, birthdate }) {
  registering = true;
  if (auth.currentUser && !auth.currentUser.isAnonymous) await signOut(auth);
  if (!auth.currentUser) await signInAnonymously(auth);
  try {
    await setDoc(doc(db, 'verifications', auth.currentUser.uid), {
      studentNo, birthdate, createdAt: serverTimestamp(),
    });
  } catch (e) {
    const err = new Error('We could not match this student number and birthdate with the Registrar list, or this number already has an account.');
    err.code = 'app/not-verified';
    throw err;
  }
  const snap = await getDoc(doc(db, 'registrar_students', studentNo));
  if (!snap.exists()) throw new Error('Student record not found. Please see the Registrar.');
  return snap.data();
}

export async function createLogin({ studentNo, email, password }) {
  const user = auth.currentUser;
  if (!user) throw new Error('Your session expired. Please start again.');
  await linkWithCredential(user, EmailAuthProvider.credential(email, password));
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'users', user.uid), {
      role: 'student', status: 'Active', studentNo, email, createdAt: serverTimestamp(),
    });
    batch.set(doc(db, 'registered_students', studentNo), { uid: user.uid, createdAt: serverTimestamp() });
    await batch.commit();
  } catch (e) {
    registering = false;
    await deleteUser(auth.currentUser).catch(() => {});
    const err = new Error('Registration could not be completed. This student number may already have an account. Please start again.');
    err.code = 'app/registration-rejected';
    throw err;
  }
}

// Student leaves the registration screens: remove the temporary guest login.
export async function cancelRegistration() {
  registering = false;
  const u = auth.currentUser;
  if (u && u.isAnonymous) await deleteUser(u).catch(() => signOut(auth));
}
