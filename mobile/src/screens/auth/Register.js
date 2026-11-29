import { useEffect, useRef, useState } from 'react';
import Feather from '@expo/vector-icons/Feather';
import { ScrollView, Text, TouchableOpacity, View } from 'react-native';
import Field from '../../components/Field';
import AuthShell from '../../components/AuthShell';
import DateField from '../../components/DateField';
import Btn from '../../components/Btn';
import Card from '../../components/Card';
import KV from '../../components/KV';
import { checkVerified, completeRegistration, createLogin, sendVerification, verifyStudent } from '../../services/auth';
import { friendly } from '../../services/errors';
import { programName, instituteName } from '../../data/programs';
import { EMAIL_RE, PASSWORD_RULES, STUDENT_NO_RE, formatStudentNo, isStrongPassword, longDate, maskPhone } from '../../utils/format';
import { C, common } from '../../theme';

// Steps: 1 student number + birthdate, 2 "Is this you?", 3 personal email + password, 4 verify the email
export default function Register({ onDone, onBack }) {
  const [step, setStep] = useState(1);
  const [num, setNum] = useState('');
  const [bd, setBd] = useState('');
  const [rec, setRec] = useState(null);
  const [em, setEm] = useState('');
  const [em2, setEm2] = useState('');
  const [p1, setP1] = useState('');
  const [p2, setP2] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');   // step 4: "link sent"
  const [cool, setCool] = useState(0);    // step 4: seconds until Resend is allowed again
  const checking = useRef(false);
  const accountEmail = em.trim().toLowerCase();

  // Resend countdown
  useEffect(() => {
    if (cool <= 0) return undefined;
    const t = setTimeout(() => setCool((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cool]);

  const verify = async () => {
    if (!STUDENT_NO_RE.test(num)) return setErr('Student number must look like 24-66298.');
    if (!bd) return setErr('Select your birthdate.');
    setBusy(true);
    setErr('');
    try {
      setRec(await verifyStudent({ studentNo: num, birthdate: bd }));
      setStep(2);
    } catch (e) {
      setErr(friendly(e));
    }
    setBusy(false);
  };

  const create = async () => {
    const email = em.trim().toLowerCase();
    if (!EMAIL_RE.test(email)) return setErr('Enter a valid personal email address.');
    if (email !== em2.trim().toLowerCase()) return setErr('The two emails do not match.');
    if (!isStrongPassword(p1)) return setErr('Your password does not meet all the requirements below.');
    if (p1 !== p2) return setErr('Passwords do not match.');
    setBusy(true);
    setErr('');
    try {
      await createLogin({ email, password: p1 });
      setBusy(false);
      setStep(4);
      sendMail();
    } catch (e) {
      setErr(friendly(e));
      setBusy(false);
    }
  };

  // Step 4: email the verification link (also used by Resend)
  const sendMail = async () => {
    setErr('');
    setNote('');
    try {
      await sendVerification();
      setNote('Verification link sent. It can take a minute to arrive.');
      setCool(60);
    } catch (e) {
      setErr(friendly(e));
    }
  };

  // Step 4: has the link been opened? quiet = the automatic check every few seconds
  const confirm = async (quiet) => {
    if (checking.current) return;
    checking.current = true;
    if (!quiet) { setBusy(true); setErr(''); }
    try {
      if (await checkVerified()) {
        await completeRegistration({ studentNo: num });
        onDone();
        return; // this screen is closing
      }
      if (!quiet) setErr('Your email is not verified yet. Open the link we sent you, then tap this button again.');
    } catch (e) {
      if (!quiet || e?.code === 'app/registration-rejected') setErr(friendly(e));
      if (e?.code === 'app/registration-rejected') setStep(1);
    }
    checking.current = false;
    if (!quiet) setBusy(false);
  };

  // Step 4: check by itself every 5 seconds, so the student does not have to tap the button
  useEffect(() => {
    if (step !== 4) return undefined;
    const t = setInterval(() => confirm(true), 5000);
    return () => clearInterval(t);
  }, [step]); // eslint-disable-line react-hooks/exhaustive-deps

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
        <Field label="Student number" placeholder="e.g. 24-66298" value={num} onChangeText={(t) => setNum(formatStudentNo(t))} />
        <DateField label="Birthdate" placeholder="Select your birthdate" value={bd} onChange={setBd} />
        <Text style={common.err}>{err}</Text>
        <Btn title={busy ? 'Checking…' : 'Verify with Registrar'} onPress={busy ? () => {} : verify} />
      </AuthShell>
    );
  }

  if (step === 2) {
    return (
      <AuthShell>
        <Back onPress={() => setStep(1)} title="Is this you?" />
        <Card>
          <KV k="Name" v={rec.name} />
          <KV k="Student no." v={num} />
          <KV k="Program" v={programName(rec.program)} />
          <KV k="Institute" v={instituteName(rec.program)} />
          <KV k="Year level" v={rec.yearLevel} />
          <KV k="Birthdate" v={longDate(rec.birthdate)} />
          <KV k="Contact" v={maskPhone(rec.contact)} />
          <KV k="Address" v={rec.address || '—'} />
          <KV k="Guardian" v={rec.guardian || '—'} />
          <KV k="Guardian no." v={maskPhone(rec.guardianContact)} />
        </Card>
        <Text style={[common.mu, { marginTop: 10 }]}>These details come from the Registrar and cannot be edited here.</Text>
        <Btn title="Yes, this is me" onPress={() => { setErr(''); setStep(3); }} />
        <Btn title="No, go back" kind="ghost" onPress={() => setStep(1)} />
      </AuthShell>
    );
  }

  if (step === 4) {
    return (
      <AuthShell>
        <View style={common.hd}><Text style={common.h2}>Verify your email</Text></View>
        <Text style={common.mu}>We sent a verification link to {accountEmail}. Open it, then come back to this screen.</Text>
        <View style={common.note}>
          <Text style={common.noteTx}>Can't find it? Check your spam folder. This screen continues by itself once your email is verified, or tap the button below.</Text>
        </View>
        {note ? <Text style={{ fontSize: 12, color: '#1F7A4D', marginTop: 8 }}>{note}</Text> : null}
        <Text style={common.err}>{err}</Text>
        <Btn title={busy ? 'Checking…' : "I've verified my email"} onPress={busy ? () => {} : () => confirm(false)} />
        <Btn title={cool > 0 ? `Resend email (${cool}s)` : 'Resend email'} kind="ghost" onPress={cool > 0 ? () => {} : sendMail} />
        <Btn title="Wrong email? Start over" kind="ghost" onPress={onBack} />
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <Back onPress={() => { setErr(''); setStep(2); }} title="Your login" />
      <Text style={common.mu}>You will sign in with this email, and we will send password reset links to it.</Text>
      <Field label="Personal email" placeholder="e.g. yourname@gmail.com" keyboardType="email-address" value={em} onChangeText={setEm} />
      <Field label="Confirm email" placeholder="Type it again" keyboardType="email-address" value={em2} onChangeText={setEm2} />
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
