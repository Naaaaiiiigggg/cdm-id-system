import { useEffect, useState } from 'react';
import Feather from '@expo/vector-icons/Feather';
import { Text, View } from 'react-native';
import Field from '../../components/Field';
import AuthShell from '../../components/AuthShell';
import Btn from '../../components/Btn';
import { checkResetCode, finishReset } from '../../services/auth';
import { friendly } from '../../services/errors';
import { PASSWORD_RULES, isStrongPassword } from '../../utils/format';
import { C, common } from '../../theme';

// The page the reset link in the email opens (?mode=resetPassword&oobCode=...).
// Same password rules and live checklist as the registration screen.
export default function ResetPassword({ code, onDone }) {
  const [state, setState] = useState('checking'); // checking | ready | bad | done
  const [email, setEmail] = useState('');         // the account this link belongs to
  const [p1, setP1] = useState('');
  const [p2, setP2] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  // Is the link still valid? (expired or already used links are refused here)
  useEffect(() => {
    let alive = true;
    checkResetCode(code)
      .then((em) => { if (alive) { setEmail(em); setState('ready'); } })
      .catch((e) => { if (alive) { setErr(friendly(e)); setState('bad'); } });
    return () => { alive = false; };
  }, [code]);

  const save = async () => {
    if (!isStrongPassword(p1)) return setErr('Your password does not meet all the requirements below.');
    if (p1 !== p2) return setErr('Passwords do not match.');
    setBusy(true);
    setErr('');
    try {
      await finishReset(code, p1);
      setState('done');
    } catch (e) {
      setErr(friendly(e));
      if (String(e?.code).includes('action-code')) setState('bad'); // the link stopped working meanwhile
    }
    setBusy(false);
  };

  return (
    <AuthShell>
      <View style={common.hd}>
        <Text style={common.h2}>{state === 'done' ? 'Password changed' : 'Set a new password'}</Text>
      </View>

      {state === 'checking' ? <Text style={common.mu}>Checking your link…</Text> : null}

      {state === 'bad' ? (
        <>
          <View style={common.note}><Text style={[common.noteTx, { color: C.bad }]}>{err}</Text></View>
          <Btn title="Back to sign in" onPress={onDone} />
        </>
      ) : null}

      {state === 'ready' ? (
        <>
          <Text style={common.mu}>Choose a new password for {email}.</Text>
          <Field label="New password" secureTextEntry value={p1} onChangeText={setP1} />
          <View style={{ marginTop: 10, gap: 4 }}>
            {PASSWORD_RULES.map((r) => {
              const ok = r.test(p1);
              return (
                <View key={r.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Feather name={ok ? 'check-circle' : 'circle'} size={14} color={ok ? '#1F7A4D' : '#9AA89F'} />
                  <Text style={{ fontSize: 12, color: ok ? '#1F7A4D' : C.mu }}>{r.label}</Text>
                </View>
              );
            })}
          </View>
          <Field label="Confirm new password" secureTextEntry value={p2} onChangeText={setP2} />
          {p2.length > 0 && p1 !== p2 ? <Text style={{ fontSize: 12, color: C.bad, marginTop: 6 }}>Passwords do not match yet.</Text> : null}
          <Text style={common.err}>{err}</Text>
          <Btn title={busy ? 'Saving…' : 'Save new password'} onPress={busy ? () => {} : save} />
        </>
      ) : null}

      {state === 'done' ? (
        <>
          <View style={common.note}><Text style={[common.noteTx, { color: C.g7 }]}>Your password was changed. You can now sign in with the new password.</Text></View>
          <Btn title="Go to sign in" onPress={onDone} />
        </>
      ) : null}
    </AuthShell>
  );
}
