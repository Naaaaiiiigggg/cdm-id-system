import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import AuthShell from '../../components/AuthShell';
import Btn from '../../components/Btn';
import { confirmEmail } from '../../services/auth';
import { friendly } from '../../services/errors';
import { C, common } from '../../theme';

// The page the verification link in the registration email opens (?mode=verifyEmail&oobCode=...).
// It only confirms the email with Firebase. The student then goes back to the registration screen
// (which notices by itself), or signs in here if that screen was closed.
export default function VerifyEmail({ code, onDone }) {
  const [state, setState] = useState('checking'); // checking | done | bad
  const [err, setErr] = useState('');

  useEffect(() => {
    let alive = true;
    confirmEmail(code)
      .then(() => { if (alive) setState('done'); })
      .catch((e) => {
        if (!alive) return;
        const c = String(e?.code || '');
        if (c.includes('expired-action-code')) {
          setErr('This verification link has expired. Sign in with your email and password and we will send you a new one.');
        } else if (c.includes('invalid-action-code')) {
          setErr('This verification link is not valid or was already used. If you already verified, go back to the registration screen, or sign in.');
        } else {
          setErr(friendly(e));
        }
        setState('bad');
      });
    return () => { alive = false; };
  }, [code]);

  return (
    <AuthShell>
      <View style={common.hd}>
        <Text style={common.h2}>{state === 'done' ? 'Email verified' : 'Verify your email'}</Text>
      </View>

      {state === 'checking' ? <Text style={common.mu}>Checking your link…</Text> : null}

      {state === 'bad' ? (
        <>
          <View style={common.note}><Text style={[common.noteTx, { color: C.bad }]}>{err}</Text></View>
          <Btn title="Go to sign in" onPress={onDone} />
        </>
      ) : null}

      {state === 'done' ? (
        <>
          <View style={common.note}>
            <Text style={[common.noteTx, { color: C.g7 }]}>
              Your email is verified. Go back to the registration screen: it continues by itself, or tap "I've verified my email".
              If you closed that screen, just sign in with your email and password to finish creating your account.
            </Text>
          </View>
          <Btn title="Go to sign in" onPress={onDone} />
        </>
      ) : null}
    </AuthShell>
  );
}
