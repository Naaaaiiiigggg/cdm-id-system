import { useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import Logo from "../../components/Logo";
import AuthShell from "../../components/AuthShell";
import Field from "../../components/Field";
import Btn from "../../components/Btn";
import { ForgotPasswordForm } from "./ForgotPassword";
import { signIn } from "../../services/auth";
import { friendly } from "../../services/errors";
import { useWideWindow } from "../../utils/wide";
import { C, common } from "../../theme";

// `notice` is a message to show right away, for example why the student was just signed out (suspended).
// `onGoogle` is the "Continue with Google" handler. It returns the session, like signIn does.
// "Forgot password" opens inside this card (view "forgot"); "Create an account" still goes to its own page.
export default function Login({ onRegister, onSignedIn, onGoogle, notice }) {
  const [view, setView] = useState("signin"); // signin | forgot
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [err, setErr] = useState(notice || "");
  const [busy, setBusy] = useState(false);
  const wide = useWideWindow();

  const submit = async () => {
    if (!email.trim() || !pw) return setErr("Enter your email and password.");
    setBusy(true);
    setErr("");
    try {
      const s = await signIn(email, pw); // App.js notices the sign-in and opens the right screens
      if (onSignedIn) onSignedIn(s); // also covers a registration that was just finished by signing in
    } catch (e) {
      setErr(friendly(e));
      setBusy(false);
    }
  };

  const google = async () => {
    if (!onGoogle) return setErr("Sign in with Google is not available yet. Please use your email and password.");
    setBusy(true);
    setErr("");
    try {
      const s = await onGoogle();
      if (onSignedIn) onSignedIn(s);
    } catch (e) {
      setErr(friendly(e));
      setBusy(false);
    }
  };

  const form = (
    <>
      {wide && (
        <View style={{ alignItems: "center" }}>
          <Logo size={76} />
        </View>
      )}
      <Text style={wide ? common.h2c : styles.title}>{wide ? "Sign in" : "Welcome back"}</Text>
      {!wide && <Text style={styles.sub}>Sign in to request IDs and track your requests.</Text>}

      <TouchableOpacity style={styles.google} onPress={busy ? undefined : google} activeOpacity={0.8}>
        <Svg width={20} height={20} viewBox="0 0 48 48" accessibilityLabel="Google logo">
          <Path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
          <Path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
          <Path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
          <Path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
        </Svg>
        <Text style={styles.googleTx}>Continue with Google</Text>
      </TouchableOpacity>

      <View style={styles.divider}>
        <View style={styles.line} />
        <Text style={styles.divTx}>or sign in with email</Text>
        <View style={styles.line} />
      </View>

      <Field
        label="Email"
        placeholder="username@domain.com"
        keyboardType="email-address"
        value={email}
        onChangeText={setEmail}
      />
      <Field
        label="Password"
        placeholder="Enter your password"
        secureTextEntry
        value={pw}
        onChangeText={setPw}
      />
      <TouchableOpacity onPress={() => setView("forgot")} style={styles.forgotWrap}>
        <Text style={styles.forgot}>Forgot password?</Text>
      </TouchableOpacity>

      <Text style={common.err}>{err}</Text>
      <Btn
        title={busy ? "Signing in…" : "SIGN IN"}
        onPress={busy ? () => {} : submit}
        style={styles.signBtn}
      />

      <View style={styles.footRow}>
        <Text style={styles.footTx}>New student?</Text>
        <TouchableOpacity onPress={onRegister}>
          <Text style={styles.footLink}>Create an account</Text>
        </TouchableOpacity>
      </View>
    </>
  );

  const content = view === "forgot" ? <ForgotPasswordForm onBack={() => setView("signin")} /> : form;

  return <AuthShell brand>{wide ? <View>{content}</View> : content}</AuthShell>;
}

const styles = StyleSheet.create({
  title: { fontSize: 22, fontWeight: "800", color: C.ink },
  sub: { color: C.mu, fontSize: 13, marginTop: 6 },
  google: {
    marginTop: 20, minHeight: 50, borderRadius: 14, borderWidth: 1, borderColor: C.ln,
    backgroundColor: "#fff", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10,
  },
  googleTx: { color: C.ink, fontWeight: "700", fontSize: 14 },
  divider: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 18 },
  line: { flex: 1, height: 1, backgroundColor: C.ln },
  divTx: { color: C.mu, fontSize: 12 },
  forgotWrap: { alignSelf: "flex-end", marginTop: 8 },
  forgot: { color: C.g7, fontWeight: "700", fontSize: 13 },
  signBtn: { minHeight: 52, justifyContent: "center", borderRadius: 14, marginTop: 20 },
  footRow: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 4, marginTop: 18 },
  footTx: { color: C.mu, fontSize: 13 },
  footLink: { color: C.g7, fontWeight: "700", fontSize: 13 },
});
