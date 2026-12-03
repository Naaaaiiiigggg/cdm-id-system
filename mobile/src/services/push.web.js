// Push notifications (Firebase Cloud Messaging) for the web app.
// The student turns them on from the Alerts screen. We save this device's token in Firestore (push_tokens),
// and the Registrar's app asks api/send-push.js to push it when an alert is created. public/sw.js shows it.
import { deleteDoc, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { deleteToken, getMessaging, getToken, isSupported } from 'firebase/messaging';
import { app, auth, db } from './firebase';

// The public "Web Push certificate" key from Firebase Console > Project settings > Cloud Messaging. Not a secret.
const VAPID_KEY = process.env.EXPO_PUBLIC_FIREBASE_VAPID_KEY || '';
const KEY = 'cdm_push_device'; // { uid, token } of this browser

const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { return null; } };
const write = (v) => { try { v ? localStorage.setItem(KEY, JSON.stringify(v)) : localStorage.removeItem(KEY); } catch (e) { /* storage blocked */ } };

const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isInstalled = () => !!navigator.standalone || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);

// 'unsupported' | 'needs-install' (iPhone, not added to Home Screen) | 'no-key' | 'blocked' | 'off' | 'on'
export async function pushStatus(uid) {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !('Notification' in window) || !('PushManager' in window)) {
    return isIOS() && !isInstalled() ? 'needs-install' : 'unsupported';
  }
  if (!(await isSupported().catch(() => false))) return 'unsupported';
  if (!VAPID_KEY) return 'no-key';
  if (Notification.permission === 'denied') return 'blocked';
  const saved = read();
  return Notification.permission === 'granted' && saved && saved.uid === uid ? 'on' : 'off';
}

// Asks for permission (must be called from a tap), gets this device's token and saves it. Returns the new status.
export async function enablePush(uid) {
  const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
  if (permission === 'denied') return 'blocked';
  if (permission !== 'granted') return 'off';
  const registration = await navigator.serviceWorker.ready;
  const token = await getToken(getMessaging(app), { vapidKey: VAPID_KEY, serviceWorkerRegistration: registration });
  if (!token) throw new Error('No push token was returned.');
  await setDoc(doc(db, 'push_tokens', token), { uid, createdAt: serverTimestamp() });
  write({ uid, token });
  if (typeof __DEV__ !== 'undefined' && __DEV__) console.log('FCM token (for Firebase Console > Send test message):', token);
  return 'on';
}

// Stops pushes to this device: removes the saved token and the browser's subscription.
export async function disablePush() {
  const saved = read();
  write(null);
  if (saved && saved.token) await deleteDoc(doc(db, 'push_tokens', saved.token)).catch(() => {});
  await deleteToken(getMessaging(app)).catch(() => {});
}

// Signing out: the next person on this device must not get the previous student's alerts.
// Runs BEFORE signOut (it needs the sign-in to delete the saved token).
export async function forgetPushDevice() {
  if (!read() || !auth.currentUser) return;
  await disablePush().catch(() => {});
}
