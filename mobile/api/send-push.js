// Sends a push notification (Firebase Cloud Messaging) to the student's saved devices for one alert.
// Called by the Registrar's app right after it saves the alert, next to api/send-notification.js (the email).
// Push is a bonus on top of the email and the in-app alert, so a failure here never affects them.
const { initializeApp, getApps, cert } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { getMessaging } = require("firebase-admin/messaging");

const ID_RE = /^[A-Za-z0-9_-]{1,100}$/;
const MAX_AGE_MS = 15 * 60 * 1000; // only fresh alerts are pushed
// FCM answers with these when a saved device token is no longer valid (app removed, permission revoked, ...)
const DEAD = [
  "messaging/registration-token-not-registered",
  "messaging/invalid-registration-token",
  "messaging/invalid-argument",
];

// The notification title says what happened, so it does not just repeat the app name (the phone adds that itself).
const TITLES = {
  Submitted: "ID request received",
  "Under Review": "Your ID request is under review",
  Approved: "Your ID request is approved",
  "For Printing": "Your ID is being printed",
  "Ready for Pickup": "Your ID is ready for pickup",
  Claimed: "ID claimed",
  Rejected: "Your ID request was rejected",
};

let db;
function init() {
  if (!process.env.FIREBASE_SERVICE_ACCOUNT)
    throw new Error("Missing environment variable: FIREBASE_SERVICE_ACCOUNT");
  if (!getApps().length) {
    let key;
    try {
      key = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
    } catch (e) {
      throw new Error(
        "FIREBASE_SERVICE_ACCOUNT is not valid JSON (paste the whole key file contents)",
      );
    }
    initializeApp({ credential: cert(key) });
  }
  if (!db) db = getFirestore();
}

// Marks the alert as "push being sent" in one transaction, so two calls at once cannot both send it.
async function claim(ref) {
  return db.runTransaction(async (t) => {
    const snap = await t.get(ref);
    if (!snap.exists) return { code: 404 };
    const data = snap.data();
    if (data.pushSentAt) return { code: "done" };
    const created =
      data.createdAt && data.createdAt.toMillis ? data.createdAt.toMillis() : 0;
    if (!created || Date.now() - created > MAX_AGE_MS) return { code: "old" };
    t.update(ref, { pushSentAt: FieldValue.serverTimestamp() });
    return { code: "ok", data };
  });
}

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST")
    return res.status(405).json({ error: "Method not allowed" });

  const header = String(req.headers?.authorization || "");
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) return res.status(401).json({ error: "Sign in first." });

  const notificationId = String(req.body?.notificationId || "");
  if (!ID_RE.test(notificationId))
    return res.status(400).json({ error: "notificationId is required." });

  let ref;
  let claimed = false;
  let delivered = false;
  try {
    init();

    let uid;
    try {
      uid = (await getAuth().verifyIdToken(token)).uid;
    } catch (e) {
      return res
        .status(401)
        .json({ error: "Your session expired. Please sign in again." });
    }
    const me = await db.collection("users").doc(uid).get();
    if (
      !me.exists ||
      me.data().role !== "admin" ||
      me.data().status !== "Active"
    ) {
      return res.status(403).json({ error: "Admin access required." });
    }

    ref = db.collection("notifications").doc(notificationId);
    const c = await claim(ref);
    if (c.code === 404)
      return res.status(404).json({ error: "Alert not found." });
    if (c.code === "old")
      return res.status(400).json({ error: "This alert is too old to push." });
    if (c.code === "done")
      return res.status(200).json({ ok: true, skipped: "already-sent" });
    claimed = true;

    const alert = c.data;

    // Title from the request's stage (only when the stage changed; a note or pickup edit gets a general title).
    let title = "Update on your ID request";
    try {
      const msg = String(alert.message || "");
      if (/ is now: | was rejected\./.test(msg)) {
        const r = await db
          .collection("requests")
          .doc(String(alert.requestNo))
          .get();
        if (r.exists && TITLES[r.data().status])
          title = TITLES[r.data().status];
      }
    } catch (e) {
      /* the general title is fine */
    }

    const devices = await db
      .collection("push_tokens")
      .where("uid", "==", alert.uid)
      .get();
    if (devices.empty) {
      delivered = true; // nothing to retry: the student has not turned notifications on
      return res.status(200).json({ ok: true, skipped: "no-devices" });
    }
    const tokens = devices.docs.map((d) => d.id);

    // Data-only message: our service worker (public/sw.js) shows it, so it looks the same on every browser.
    const result = await getMessaging().sendEachForMulticast({
      tokens,
      data: {
        title,
        body: String(
          alert.message || "The Registrar updated your ID request.",
        ).slice(0, 180),
        requestNo: String(alert.requestNo || ""),
        url: "/",
      },
      webpush: { headers: { Urgency: "high", TTL: "86400" } },
    });

    // Forget devices that can no longer receive anything.
    const dead = [];
    result.responses.forEach((r, i) => {
      if (r.success) delivered = true;
      else if (r.error && DEAD.includes(r.error.code)) dead.push(tokens[i]);
      else if (r.error) console.warn("send-push: device failed:", r.error.code);
    });
    if (dead.length) {
      await Promise.all(
        dead.map((t) =>
          db
            .collection("push_tokens")
            .doc(t)
            .delete()
            .catch(() => {}),
        ),
      );
      if (dead.length === tokens.length) delivered = true; // all dead and removed: nothing more to try
    }
    return res.status(200).json({
      ok: true,
      sent: result.successCount,
      failed: result.failureCount,
    });
  } catch (e) {
    console.error("send-push failed:", e.code || "", e.message);
    return res
      .status(502)
      .json({ error: "Could not send the push notification." });
  } finally {
    // A push that reached nobody because of a temporary problem gives the alert back, so it can be tried again.
    if (claimed && !delivered && ref) {
      try {
        await ref.update({ pushSentAt: FieldValue.delete() });
      } catch (e) {
        console.error("send-push: could not release the alert:", e.message);
      }
    }
  }
};
