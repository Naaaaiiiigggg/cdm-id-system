import {
  EmailAuthProvider, GoogleAuthProvider, applyActionCode, confirmPasswordReset, deleteUser, linkWithCredential,
  linkWithPopup, reauthenticateWithCredential, signInAnonymously, signInWithCustomToken, signInWithEmailAndPassword, signInWithPopup, signOut,
  unlink, updatePassword, verifyPasswordResetCode,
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
    let s = await buildSession(cred.user);
    if (!s) s = await resumeRegistration(cred.user); // registered earlier but never finished verifying the email
    if (!s) throw new Error('This account is not set up yet. Please contact the Registrar.');
    return s;
  } catch (e) {
    await signOut(auth);
    throw e;
  }
}

/* Google sign-in (web / PWA). Uses Firebase's popup, so no Google SDK or native build is needed.
   Only an account that is already linked to a student profile can sign in this way. A Google account
   without a profile is signed out again, so this never starts a registration. */
const NOT_LINKED = 'This Google account is not linked to a student account yet. Sign in with your email and password first, then link Google in your profile.';

function googleProvider() {
  const p = new GoogleAuthProvider();
  p.setCustomParameters({ prompt: 'select_account' });
  return p;
}

// Turns Firebase's popup errors into messages a student can act on.
function googleError(e) {
  const msgs = {
    'auth/popup-closed-by-user': 'The Google sign-in window was closed. Please try again.',
    'auth/cancelled-popup-request': 'Please try again.',
    'auth/popup-blocked': 'Your browser blocked the Google sign-in window. Allow pop-ups for this site and try again.',
    'auth/account-exists-with-different-credential': NOT_LINKED,
    'auth/credential-already-in-use': 'This Google account is already linked to another account.',
    'auth/network-request-failed': 'No connection. Check your internet and try again.',
  };
  const err = new Error(msgs[e?.code] || 'Google sign-in did not work. Please try again.');
  err.code = e?.code || 'app/google-failed';
  return err;
}

export async function signInWithGoogle() {
  let cred;
  try {
    cred = await signInWithPopup(auth, googleProvider());
  } catch (e) {
    throw googleError(e);
  }
  try {
    const s = await buildSession(cred.user);
    if (!s) {
      const err = new Error(NOT_LINKED);
      err.code = 'app/google-not-linked';
      throw err;
    }
    return s;
  } catch (e) {
    // Sign out only. The account is not deleted here, so a half-finished registration is never lost.
    await signOut(auth).catch(() => {});
    throw e;
  }
}

// A signed-in student links their Google account. The Google email must be the same as the account's email.
export async function linkGoogleAccount() {
  const user = auth.currentUser;
  if (!user || user.isAnonymous) throw new Error('Your session expired. Please sign in again.');
  let cred;
  try {
    cred = await linkWithPopup(user, googleProvider());
  } catch (e) {
    throw googleError(e);
  }
  const g = cred.user.providerData.find((p) => p.providerId === 'google.com');
  if (!g || (g.email || '').toLowerCase() !== (user.email || '').toLowerCase()) {
    await unlink(cred.user, 'google.com').catch(() => {});
    const err = new Error('Use the Google account with the same email you registered with.');
    err.code = 'app/google-email-mismatch';
    throw err;
  }
}

export const hasGoogleLinked = () => !!auth.currentUser?.providerData.some((p) => p.providerId === 'google.com');

// True when this account has an email password (a Google-only account does not).
export const hasPassword = () => !!auth.currentUser?.providerData.some((p) => p.providerId === 'password');

// Changes the password. Firebase needs a recent sign-in, so the current password is checked first.
export async function changePassword(current, next) {
  const user = auth.currentUser;
  if (!user || !user.email) {
    const err = new Error('Please sign in again first.');
    err.code = 'auth/no-user';
    throw err;
  }
  await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, current));
  await updatePassword(user, next);
}

// Before signing out, stop pushes to this device so the next person using it does not get this student's alerts.
export const signOutUser = async () => {
  // Loaded only when needed, so the push (messaging) code stays out of the login page's download.
  await import('./push').then((m) => m.forgetPushDevice()).catch(() => {});
  return signOut(auth);
};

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
   2. createLogin: the guest is upgraded to a real account with the personal email.
      The email is NOT trusted yet.
   3. sendVerification: our serverless function (api/send-verification.js) emails a link.
      The student opens it and VerifyEmail.js confirms the email with Firebase.
   4. checkVerified + completeRegistration: once Firebase says the email is verified, the student's
      profile is saved. firestore.rules also require email_verified, so this cannot be skipped. */
const VERIFY_STUDENT_API = 'https://cdm-id-pwa.vercel.app/api/verify-student';

// The server (api/verify-student.js) checks the Registrar record and the attempt limits. It returns only
// name, program, year level and the Registrar's email for this student. The browser cannot read the list itself.
export async function verifyStudent({ studentNo, birthdate }) {
  registering = true;
  if (auth.currentUser && !auth.currentUser.isAnonymous) await signOut(auth);
  if (!auth.currentUser) await signInAnonymously(auth);
  const token = await auth.currentUser.getIdToken();
  let r;
  try {
    r = await fetch(VERIFY_STUDENT_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ studentNo, birthdate }),
    });
  } catch (e) {
    throw new Error('No connection. Check your internet and try again.');
  }
  const body = await r.json().catch(() => ({}));
  if (!r.ok) {
    const err = new Error(body.error || 'Could not check your details. Please try again.');
    err.code = 'app/not-verified';
    throw err;
  }
  return body;
}

// Links the guest to an email + password. The profile is saved later, after the email is verified.
// The server gives this guest account the Registrar's email (never shown to the student) and the password,
// then returns a custom token. The app signs in with it, so the account keeps the same uid.
const CREATE_LOGIN_API = 'https://cdm-id-pwa.vercel.app/api/create-login';

export async function createLogin({ password }) {
  const user = auth.currentUser;
  if (!user) throw new Error('Your session expired. Please start again.');
  const token = await user.getIdToken();
  let r;
  try {
    r = await fetch(CREATE_LOGIN_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ password }),
    });
  } catch (e) {
    throw new Error('No connection. Check your internet and try again.');
  }
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || 'Could not create your account. Please try again.');
  await signInWithCustomToken(auth, body.token);
}

const VERIFY_API = 'https://cdm-id-pwa.vercel.app/api/send-verification';

// Asks our function to email the verification link to the signed-in account's own email.
// (The function reads the email from the account, never from this request.)
export async function sendVerification() {
  const user = auth.currentUser;
  if (!user) throw new Error('Your session expired. Please start again.');
  const token = await user.getIdToken();
  const origin = typeof window !== 'undefined' && window.location ? window.location.origin : '';
  let r;
  try {
    r = await fetch(VERIFY_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ origin }),
    });
  } catch (e) {
    const err = new Error('No connection. Check your internet and try again.');
    err.code = 'auth/network-request-failed';
    throw err;
  }
  if (r.status === 429) {
    const err = new Error('Please wait a minute before asking for another email.');
    err.code = 'auth/too-many-requests';
    throw err;
  }
  if (!r.ok) throw new Error('We could not send the verification email right now. Please try again.');
}

// Has the student opened the link yet? Refreshes the account and the login token.
export async function checkVerified() {
  const user = auth.currentUser;
  if (!user) throw new Error('Your session expired. Please start again.');
  await user.reload();
  if (!user.emailVerified) return false;
  await user.getIdToken(true); // so the security rules see email_verified = true
  return true;
}

// Saves the student's profile. Only works once the email is verified (firestore.rules check it too).
async function saveProfile(user, studentNo) {
  const write = () => {
    const batch = writeBatch(db);
    batch.set(doc(db, 'users', user.uid), {
      role: 'student', status: 'Active', studentNo, email: user.email, createdAt: serverTimestamp(),
    });
    batch.set(doc(db, 'registered_students', studentNo), { uid: user.uid, createdAt: serverTimestamp() });
    return batch.commit();
  };
  try {
    await write();
  } catch (e) {
    if (e?.code !== 'permission-denied') throw e; // for example no connection: the student can just try again
    try {
      await user.getIdToken(true); // the login token may not have caught up yet: one more try
      await write();
    } catch (e2) {
      if (e2?.code !== 'permission-denied') throw e2;
      registering = false;
      await deleteUser(user).catch(() => {});
      const err = new Error('Registration could not be completed. This student number may already have an account. Please start again.');
      err.code = 'app/registration-rejected';
      throw err;
    }
  }
}

export async function completeRegistration({ studentNo }) {
  const user = auth.currentUser;
  if (!user) throw new Error('Your session expired. Please start again.');
  await saveProfile(user, studentNo);
}

// The student registered earlier, verified the email, but never finished (closed the tab, for example).
// Signing in finishes it. Returns null when this account is not a half-finished registration.
async function resumeRegistration(user) {
  let v;
  try { v = await getDoc(doc(db, 'verifications', user.uid)); } catch (e) { return null; }
  if (!v.exists()) return null;
  await user.reload();
  if (!user.emailVerified) {
    let sent = false;
    try { await sendVerification(); sent = true; } catch (e) { /* the message below still tells them what to do */ }
    const err = new Error(
      `Your email is not verified yet. ${sent ? 'We sent a new verification link to' : 'Open the verification link we emailed to'} ${user.email}, then sign in again.`,
    );
    err.code = 'app/email-not-verified';
    throw err;
  }
  await user.getIdToken(true);
  await saveProfile(user, v.data().studentNo);
  return buildSession(user);
}

// The verification page (VerifyEmail.js) uses this. A link works only once, so the result is remembered
// (otherwise a development double-run of the page would use the link up and show a false error).
const confirmed = {};
export function confirmEmail(code) {
  if (!confirmed[code]) confirmed[code] = applyActionCode(auth, code);
  return confirmed[code];
}

// Student leaves the registration screens. A guest or a not-yet-verified account is removed;
// a verified account without a profile just signs out (signing in later finishes the registration).
export async function cancelRegistration() {
  registering = false;
  const u = auth.currentUser;
  if (!u) return;
  if (u.isAnonymous || !u.emailVerified) await deleteUser(u).catch(() => signOut(auth));
  else await signOut(auth).catch(() => {});
}
