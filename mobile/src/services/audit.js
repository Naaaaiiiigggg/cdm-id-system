import { collection, getDocs, limit, orderBy, query, startAfter } from 'firebase/firestore';
import { db } from './firebase';
import { listAccounts } from './students';

export const LOG_BATCH = 100;

// The newest log entries first. Pass the cursor of the previous call to get the next older ones.
// The log keeps growing, so we load it in batches instead of all at once.
export async function getLogs(after = null) {
  const parts = [collection(db, 'audit_logs'), orderBy('createdAt', 'desc')];
  if (after) parts.push(startAfter(after));
  parts.push(limit(LOG_BATCH));
  const snap = await getDocs(query(...parts));
  return {
    logs: snap.docs.map((d) => ({ id: d.id, ...d.data() })),
    cursor: snap.docs.length ? snap.docs[snap.docs.length - 1] : null,
    more: snap.docs.length === LOG_BATCH,
  };
}

// Everything the Activity screen needs: the newest entries, plus the requests and students they point to
// (so the screen can show names and open the request or the account when an entry is tapped).
export async function getActivity() {
  const [first, reqSnap, accounts] = await Promise.all([
    getLogs(),
    getDocs(collection(db, 'requests')),
    listAccounts(),
  ]);
  return { ...first, requests: reqSnap.docs.map((d) => ({ id: d.id, ...d.data() })), accounts };
}
