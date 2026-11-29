import { useState } from "react";
import { ScrollView, Text, TouchableOpacity, View } from "react-native";
import Logo from "../../components/Logo";
import AuthShell from "../../components/AuthShell";
import Field from "../../components/Field";
import Btn from "../../components/Btn";
import { signIn } from "../../services/auth";
import { friendly } from "../../services/errors";
import { common } from "../../theme";

// `notice` is a message to show right away, for example why the student was just signed out (suspended).
export default function Login({ onRegister, onForgot, onSignedIn, notice }) {
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [err, setErr] = useState(notice || "");
  const [busy, setBusy] = useState(false);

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

  return (
    <AuthShell>
      <View style={{ alignItems: "center" }}>
        <Logo size={76} />
      </View>
      <Text style={common.h2c}>Sign in</Text>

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
      <Text style={common.err}>{err}</Text>
      <Btn
        title={busy ? "Signing in…" : "SIGN IN"}
        onPress={busy ? () => {} : submit}
      />
      <TouchableOpacity onPress={onForgot}>
        <Text style={common.link}>Forgot password?</Text>
      </TouchableOpacity>
      <TouchableOpacity onPress={onRegister}>
        <Text style={common.link}>Create an account</Text>
      </TouchableOpacity>
    </AuthShell>
  );
}
