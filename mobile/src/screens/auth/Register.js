import { useEffect, useRef, useState } from 'react';
import Feather from '@expo/vector-icons/Feather';
import { Text, TouchableOpacity, View } from 'react-native';
import Field from '../../components/Field';
import AuthShell from '../../components/AuthShell';
import DateField from '../../components/DateField';
import Btn from '../../components/Btn';
import Card from '../../components/Card';
import KV from '../../components/KV';
import { completeRegistration, createLogin, sendVerification, verifyPin, verifyStudent } from '../../services/auth';
import { friendly } from '../../services/errors';
import { programName, instituteName } from '../../data/programs';
import { PASSWORD_RULES, STUDENT_NO_RE, formatStudentNo, isStrongPassword, longDate } from '../../utils/format';
import { C, common } from '../../theme';

// Steps: 1 student number + birthdate, 2 "Is this you?", 3 verify email (6-digit PIN), 4 create password
export default function Register({ onDone, onBack }) {
  const [step, setStep] = useState(1);
  const [num, setNum] = useState('');
  const [bd, setBd] = useState('');
  const [rec, setRec] = useState(null);
  const [pin, setPin] = useState('');
  const [p1, setP1] = useState('');
  const [p2, setP2] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');   // step 3: "code sent"
  const [cool, setCool] = useState(0);    // step 3: seconds until Resend is allowed again
  const loginCreated = useRef(false);
  // The account is created with the email the Registrar recorded. The student cannot change it here.
  const accountEmail = rec ? rec.emailMasked : '';

  // Resend countdown
  useEffect(() => {
    if (cool <= 0) return undefined;
    const t = setTimeout(() => setCool((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cool]);

  const verify = async () => {
    if (!STUDENT_NO_RE.test(num)) return setErr('Student number must look like 00-00000.');
    if (!bd) return setErr('Select your birthdate.');
    setBusy(true);
    setErr('');
    try {
      setRec({ ...(await verifyStudent({ studentNo: num, birthdate: bd })), birthdate: bd });
      loginCreated.current = false;
      setPin('');
      setNote('');
      setCool(0);
      setStep(2);
    } catch (e) {
      setErr(friendly(e));
    }
    setBusy(false);
  };

  // Step 2 -> Step 3: email the 6-digit PIN when the student confirms "Yes, this is me"
  const startEmailCheck = async () => {
    if (!accountEmail) return setErr('Start the registration again.');
    setBusy(true);
    setErr('');
    setNote('');
    try {
      const res = await sendVerification();
      if (res?.verified) {
        setStep(4);
      } else {
        setNote(`We sent a 6-digit code to ${accountEmail}.`);
        setCool(60);
        setStep(3);
      }
    } catch (e) {
      if (e?.code === 'auth/too-many-requests') {
        setNote('Use the 6-digit code we already sent you, or wait for the timer to resend.');
        setStep(3);
      } else {
        setErr(friendly(e));
      }
    }
    setBusy(false);
  };

  // Step 3: resend the 6-digit PIN
  const resendPin = async () => {
    setErr('');
    setNote('');
    try {
      const res = await sendVerification();
      if (res?.verified) {
        setStep(4);
      } else {
        setNote('A new 6-digit code was sent. It can take a minute to arrive.');
        setCool(60);
      }
    } catch (e) {
      setErr(friendly(e));
    }
  };

  // Step 3: check the 6-digit PIN before letting the student choose a password
  const checkPin = async () => {
    const code = pin.replace(/\D/g, '');
    if (code.length !== 6) return setErr('Enter the 6-digit code sent to your email.');
    setBusy(true);
    setErr('');
    try {
      await verifyPin(code);
      setNote('');
      setStep(4);
    } catch (e) {
      setErr(friendly(e));
    }
    setBusy(false);
  };

  // Step 4: attach the email + password to Firebase Auth (now that email is verified) and save profile
  const create = async () => {
    if (!accountEmail) return setErr('Start the registration again.');
    if (!isStrongPassword(p1)) return setErr('Your password does not meet all the requirements below.');
    if (p1 !== p2) return setErr('Passwords do not match.');
    setBusy(true);
    setErr('');
    try {
      if (!loginCreated.current) {
        await createLogin({ password: p1 });
        loginCreated.current = true;
      }
      await completeRegistration({ studentNo: num });
      onDone();
    } catch (e) {
      setErr(friendly(e));
      if (e?.code === 'app/registration-rejected') {
        loginCreated.current = false;
        setStep(1);
      }
      setBusy(false);
    }
  };

  const Back = ({ onPress, title }) => (
    <View style={common.hd}>
      <TouchableOpacity style={common.bk} onPress={onPress}><Text style={common.bkTx}>‹</Text></TouchableOpacity>
      <Text style={common.h2}>{title}</Text>
    </View>
  );

  if (step === 1) {
    return (
      <AuthShell>
        <Back onPress={onBack} title="Create account" />
        <Text style={common.mu}>Enter your student number and birthdate. We check them against the Registrar list.</Text>
        <Field label="Student number" placeholder="e.g. 00-00000" value={num} onChangeText={(t) => setNum(formatStudentNo(t))} />
        <DateField label="Birthdate" placeholder="Select your birthdate" value={bd} onChange={setBd} />
        <Text style={common.err}>{err}</Text>
        <Btn title={busy ? 'Checking…' : 'Verify with Registrar'} onPress={busy ? () => {} : verify} />
      </AuthShell>
    );
  }

  if (step === 2) {
    return (
      <AuthShell>
        <Back onPress={() => { setErr(''); setStep(1); }} title="Is this you?" />
        <Card>
          <KV k="Name" v={rec.name} />
          <KV k="Student no." v={num} />
          <KV k="Program" v={programName(rec.program)} />
          <KV k="Institute" v={instituteName(rec.program)} />
          <KV k="Year level" v={rec.yearLevel} />
          <KV k="Birthdate" v={longDate(rec.birthdate)} />
          <KV k="Email" v={rec.emailMasked} />
        </Card>
        <Text style={[common.mu, { marginTop: 10 }]}>These details come from the Registrar and cannot be edited here. A 6-digit verification code will be sent to the email shown above.</Text>
        {err ? <Text style={common.err}>{err}</Text> : null}
        <Btn title={busy ? 'Sending code…' : 'Yes, this is me'} onPress={busy ? () => {} : startEmailCheck} />
        <Btn title="No, go back" kind="ghost" onPress={busy ? () => {} : () => { setErr(''); setStep(1); }} />
      </AuthShell>
    );
  }

  if (step === 3) {
    return (
      <AuthShell>
        <Back onPress={() => { setErr(''); setStep(2); }} title="Verify your email" />
        <Text style={common.mu}>Enter the 6-digit code sent to {accountEmail}.</Text>
        <Field
          label="Verification code"
          placeholder="000000"
          keyboardType="number-pad"
          maxLength={6}
          value={pin}
          onChangeText={(t) => setPin(t.replace(/\D/g, '').slice(0, 6))}
          style={{ letterSpacing: 6, fontSize: 18, fontWeight: '700', textAlign: 'center' }}
        />
        <View style={common.note}>
          <Text style={common.noteTx}>Can't find it? Check your spam folder. The code expires in 10 minutes.</Text>
        </View>
        {note ? <Text style={{ fontSize: 12, color: '#1F7A4D', marginTop: 4 }}>{note}</Text> : null}
        <Text style={common.err}>{err}</Text>
        <Btn title={busy ? 'Verifying…' : 'Verify code'} onPress={busy ? () => {} : checkPin} />
        <Btn title={cool > 0 ? `Resend code (${cool}s)` : 'Resend code'} kind="ghost" onPress={cool > 0 ? () => {} : resendPin} />
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <Back onPress={() => { setErr(''); setStep(2); }} title="Your login" />
      <Text style={common.mu}>Email verified! Choose a password for {accountEmail}. Password reset links are sent to it too.</Text>
      <Field label="Create password" secureTextEntry value={p1} onChangeText={setP1} />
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
      <Field label="Confirm password" secureTextEntry value={p2} onChangeText={setP2} />
      {p2.length > 0 && p1 !== p2 ? <Text style={{ fontSize: 12, color: C.bad, marginTop: 6 }}>Passwords do not match yet.</Text> : null}
      <Text style={common.err}>{err}</Text>
      <Btn title={busy ? 'Creating account…' : 'Create account'} onPress={busy ? () => {} : create} />
    </AuthShell>
  );
}
