import { Platform } from "react-native";
import WebFrame from "./src/components/WebFrame";
import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { StatusBar } from "expo-status-bar";
import {
  ActivityIndicator,
  StatusBar as RNStatusBar,
  StyleSheet,
  View,
} from "react-native";
import { onAuthStateChanged } from "firebase/auth";
import { doc, onSnapshot } from "firebase/firestore";

import { C } from "./src/theme";
import { auth, db } from "./src/services/firebase";
import {
  buildSession,
  cancelRegistration,
  finishRegistration,
  isRegistering,
  signInWithGoogle,
  signOutUser,
} from "./src/services/auth";
import { studentNotice } from "./src/utils/suspension";
import { watchUnreadAlerts } from "./src/services/requests";
import { WideContext, useShort, useWideMode } from "./src/utils/wide";
import TabBar, { ADMIN_TABS, STUDENT_TABS } from "./src/components/TabBar";
import DialogHost from "./src/components/DialogHost";
import InstallHint from "./src/components/InstallHint";

import Splash from "./src/screens/auth/Splash";
import Login from "./src/screens/auth/Login";
import Register from "./src/screens/auth/Register";
import ForgotPassword from "./src/screens/auth/ForgotPassword";
import ResetPassword from "./src/screens/auth/ResetPassword";
import VerifyEmail from "./src/screens/auth/VerifyEmail";

// Student and admin screens load only after sign-in, so the login page downloads less code.
const StudentHome = lazy(() => import("./src/screens/student/StudentHome"));
const StudentRequest = lazy(() => import("./src/screens/student/StudentRequest"));
const StudentAlerts = lazy(() => import("./src/screens/student/StudentAlerts"));
const StudentSettings = lazy(() => import("./src/screens/student/StudentSettings"));

const AdminDashboard = lazy(() => import("./src/screens/admin/AdminDashboard"));
const AdminRequests = lazy(() => import("./src/screens/admin/AdminRequests"));
const AdminAccounts = lazy(() => import("./src/screens/admin/AdminAccounts"));
const AdminActivity = lazy(() => import("./src/screens/admin/AdminActivity"));
const AdminProfile = lazy(() => import("./src/screens/admin/AdminProfile"));

// The reset link in the email opens the app as  /?mode=resetPassword&oobCode=...  (web only).
function readResetCode() {
  if (Platform.OS !== "web" || typeof window === "undefined") return null;
  const q = new URLSearchParams(window.location.search);
  return q.get("mode") === "resetPassword" ? q.get("oobCode") : null;
}

// The verification link in the registration email opens the app as  /?mode=verifyEmail&oobCode=...  (web only).
function readVerifyCode() {
  if (Platform.OS !== "web" || typeof window === "undefined") return null;
  const q = new URLSearchParams(window.location.search);
  return q.get("mode") === "verifyEmail" ? q.get("oobCode") : null;
}

export default function App() {
  const [booting, setBooting] = useState(true);
  const [session, setSession] = useState(null); // null or { uid, role, name, ... }
  const [screen, setScreen] = useState("splash"); // splash | login | register | forgot
  const [tab, setTab] = useState("home");
  const [reqStatus, setReqStatus] = useState("All"); // status the Requests tab opens with (set by the Dashboard counters)
  const [notice, setNotice] = useState(""); // shown on the sign-in screen (for example: you were suspended)
  const [unread, setUnread] = useState(0); // number of unread alerts (students only)
  const [resetCode, setResetCode] = useState(readResetCode); // set while the "new password" page is open
  const [verifyCode, setVerifyCode] = useState(readVerifyCode); // set while the "verifying your email" page is open

  // Opening a reset link signs out whoever is signed in on this device, then shows the new-password page.
  useEffect(() => {
    if (resetCode) signOutUser();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const open = useCallback((s) => {
    setSession(s);
    if (s) {
      setTab(s.role === "admin" ? "dash" : "home");
      setNotice("");
    }
  }, []);
  const { wide, authWide } = useWideMode(session); // wide: signed in on a wide window; authWide: not signed in, wide window
  const short = useShort(); // a phone on its side: the side menu gets a compact form

  // Firebase tells us whenever someone signs in or out (and restores the last session).
  useEffect(() => {
    const stop = onAuthStateChanged(auth, async (user) => {
      if (isRegistering()) {
        setBooting(false);
        return;
      }
      if (!user) {
        setSession(null);
        setBooting(false);
        return;
      }
      try {
        open(await buildSession(user));
      } catch (e) {
        await signOutUser();
        setSession(null);
      }
      setBooting(false);
    });
    return stop;
  }, [open]);

  // While someone is signed in, watch their account. If the Registrar suspends it,
  // sign them out right away (without this they would stay in until they reload the page).
  useEffect(() => {
    if (!session?.uid) return undefined;
    const stop = onSnapshot(
      doc(db, "users", session.uid),
      (snap) => {
        const p = snap.data();
        if (p && p.status !== "Active") {
          setNotice(studentNotice(p));
          setSession(null);
          setScreen("login");
          signOutUser();
        }
      },
      () => {},
    );
    return stop;
  }, [session?.uid]);

  // Students: keep the unread-alerts count live (it updates when the Registrar moves a request).
  useEffect(() => {
    if (session?.role !== "student") {
      setUnread(0);
      return undefined;
    }
    return watchUnreadAlerts(session.uid, setUnread);
  }, [session?.uid, session?.role]);

  // Called when a new student taps Continue on the "Is this you?" screen.
  const afterRegister = async () => {
    finishRegistration();
    if (auth.currentUser) open(await buildSession(auth.currentUser));
  };

  const doneReset = () => {
    if (typeof window !== "undefined") window.history.replaceState({}, "", window.location.pathname);
    setResetCode(null);
    setScreen("login");
  };

  // Normal tab change: the Requests tab opens unfiltered. A Dashboard counter opens it already filtered.
  const goTab = (t) => { setReqStatus("All"); setTab(t); };
  const openRequests = (status) => { setReqStatus(status); setTab("list"); };

  const doneVerify = () => {
    if (typeof window !== "undefined") window.history.replaceState({}, "", window.location.pathname);
    setVerifyCode(null);
    setScreen("login");
  };

  const logout = async () => {
    await signOutUser();
    setScreen("login");
  };

  if (booting) {
    return (
      <WebFrame wide={authWide}>
        <View
          style={[
            styles.root,
            { backgroundColor: C.g9, justifyContent: "center" },
          ]}
        >
          <StatusBar style="light" />
          <ActivityIndicator color={C.gold} size="large" />
        </View>
      </WebFrame>
    );
  }

  let body;
  let tabs = null;

  // On a wide window the sign-in screen already shows the brand panel, so skip the splash.
  const view = authWide && screen === "splash" ? "login" : screen;

  if (resetCode) {
    body = <ResetPassword code={resetCode} onDone={doneReset} />;
  } else if (verifyCode) {
    body = <VerifyEmail code={verifyCode} onDone={doneVerify} />;
  } else if (!session) {
    if (view === "splash") body = <Splash onNext={() => setScreen("login")} />;
    else if (view === "register")
      body = (
        <Register
          onDone={afterRegister}
          onBack={async () => {
            await cancelRegistration();
            setScreen("login");
          }}
        />
      );
    else if (view === "forgot")
      body = <ForgotPassword onBack={() => setScreen("login")} />;
    else
      body = (
        <Login
          notice={notice}
          onRegister={() => setScreen("register")}
          onForgot={() => setScreen("forgot")}
          onGoogle={signInWithGoogle}
          onSignedIn={open}
        />
      );
  } else if (session.role === "admin") {
    tabs = ADMIN_TABS;
    body = {
      dash: <AdminDashboard onOpenRequests={openRequests} />,
      list: <AdminRequests initialStatus={reqStatus} />,
      accts: <AdminAccounts />,
      log: <AdminActivity />,
      aprof: <AdminProfile me={session} onLogout={logout} />,
    }[tab];
  } else {
    tabs = STUDENT_TABS;
    body = {
      home: <StudentHome me={session} go={setTab} />,
      req: <StudentRequest me={session} go={setTab} />,
      notif: <StudentAlerts me={session} />,
      prof: <StudentSettings me={session} onLogout={logout} />,
    }[tab];
  }

  const onSplash = view === "splash" && !session && !resetCode && !verifyCode;
  return (
    <WebFrame wide={wide || authWide}>
      <WideContext.Provider value={wide}>
        <View
          style={[
            styles.root,
            onSplash && { backgroundColor: C.g9 },
            wide && { flexDirection: "row" },
          ]}
        >
          <StatusBar style={onSplash ? "light" : "dark"} />
          {!wide && !authWide && !onSplash && <InstallHint />}
          {tabs && wide && (
            <TabBar
              side
              compact={short}
              tabs={tabs}
              tab={tab}
              setTab={goTab}
              badges={{ notif: tab === "notif" ? 0 : unread }}
              subtitle={session.role === "admin" ? "Registrar" : "Student"}
            />
          )}
          {wide ? (
            <View style={styles.main} role="main">
              <View
                style={[
                  styles.content,
                  session.role !== "admin" && { maxWidth: 860 },
                ]}
              >
                <Suspense fallback={<ActivityIndicator color={C.g7} style={{ marginTop: 40 }} />}>{body}</Suspense>
              </View>
            </View>
          ) : (
            <View style={{ flex: 1 }} role="main">
              <Suspense fallback={<ActivityIndicator color={C.g7} style={{ marginTop: 40 }} />}>{body}</Suspense>
            </View>
          )}
          {tabs && !wide && (
            <TabBar
              tabs={tabs}
              tab={tab}
              setTab={goTab}
              badges={{ notif: tab === "notif" ? 0 : unread }}
            />
          )}
          <DialogHost />
        </View>
      </WideContext.Provider>
    </WebFrame>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: C.bg,
    paddingTop: Platform.OS === "web" ? 0 : RNStatusBar.currentHeight || 44,
  },
  main: { flex: 1, alignItems: "center" },
  content: { flex: 1, width: "100%", maxWidth: 1100 },
});
