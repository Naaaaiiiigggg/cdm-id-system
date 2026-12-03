import { useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import Field from '../../components/Field';
import AuthShell from '../../components/AuthShell';
import Btn from '../../components/Btn';
import { sendReset } from '../../services/auth';
import { friendly } from '../../services/errors';
import { EMAIL_RE, PASSWORD_RULES } from '../../utils/format';
import { C, common } from '../../theme';

// The forgot-password form on its own, without a page wrapper.
// The sign-in card shows it inside its sheet; `onBack` returns to sign-in.
export function ForgotPasswordForm({ onBack }) {
  const [email, setEmail] = useState('');
  const [err, setErr] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  const send = async () => {
    if (!EMAIL_RE.test(email.trim())) return setErr('Enter a valid email address.');
    setBusy(true);
    setErr('');
    try {
      await sendReset(email);
      setSent(true);
    } catch (e) {
      setErr(friendly(e));
    }
    setBusy(false);
  };

  return (
    <>
      <View style={common.hd}>
        <TouchableOpacity style={common.bk} onPress={onBack}><Text style={common.bkTx}>‹</Text></TouchableOpacity>
        <Text style={common.h2}>Forgot password</Text>
      </View>
      <Text style={common.mu}>Enter the personal email you registered with. We will send you a link to set a new password.</Text>
      <View style={[common.note, { gap: 3 }]}>
        <Text style={[common.noteTx, { fontWeight: '700' }]}>When you open the link, your new password needs:</Text>
        {PASSWORD_RULES.map((r) => <Text key={r.key} style={common.noteTx}>• {r.label}</Text>)}
      </View>
      <Field label="Personal email" placeholder="username@domain.com" keyboardType="email-address" value={email} onChangeText={setEmail} />
      <Text style={common.err}>{err}</Text>
      {sent ? (
        <View style={common.note}>
          <Text style={[common.noteTx, { color: C.g7 }]}>If an account exists for this email, a reset link has been sent. Check your inbox and spam folder.</Text>
        </View>
      ) : null}
      <Btn title={busy ? 'Sending…' : 'Send reset link'} onPress={busy ? () => {} : send} />
    </>
  );
}

// The full-page version, still used by App.js for the "forgot" route.
export default function ForgotPassword({ onBack }) {
  return (
    <AuthShell>
      <ForgotPasswordForm onBack={onBack} />
    </AuthShell>
  );
}
