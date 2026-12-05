import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import Card from '../../components/Card';
import KV from '../../components/KV';
import Btn from '../../components/Btn';
import Field from '../../components/Field';
import Logo from '../../components/Logo';
import PushCard from '../../components/PushCard';
import { changePassword, hasGoogleLinked, hasPassword, linkGoogleAccount, sendReset } from '../../services/auth';
import { friendly } from '../../services/errors';
import { programName, instituteName } from '../../data/programs';
import { PASSWORD_RULES, isStrongPassword } from '../../utils/format';
import { useWide } from '../../utils/wide';
import { C, common } from '../../theme';

// The student's Settings tab (it replaces Profile). Students only.
// A short menu: Profile, Notifications, Security and Sign out. Each item opens its own page with a back arrow.
export default function StudentSettings({ me, onLogout }) {
  const wide = useWide();
  const [view, setView] = useState('menu'); // menu | profile | alerts | security
  const [linked, setLinked] = useState(hasGoogleLinked());
  const canChange = hasPassword();
  const [open, setOpen] = useState(false); // the change-password form
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState('');

  const ready = cur.length > 0 && isStrongPassword(next) && next === again;

  const go = (v) => { setView(v); setErr(''); setDone(''); setOpen(false); };
  const resetForm = () => { setCur(''); setNext(''); setAgain(''); };

  const submitPassword = async () => {
    if (!ready || busy) return;
    setBusy(true); setErr(''); setDone('');
    try {
      await changePassword(cur, next);
      resetForm();
      setOpen(false);
      setDone('Your password has been changed.');
    } catch (e) {
      const code = e && e.code;
      setErr(code === 'auth/invalid-credential' || code === 'auth/wrong-password' ? 'The current password is not right.'
        : code === 'auth/requires-recent-login' ? 'Please sign out and sign in again, then change your password.'
        : friendly(e));
    }
    setBusy(false);
  };

  const emailPasswordLink = async () => {
    setBusy(true); setErr(''); setDone('');
    try {
      await sendReset(me.email);
      setDone(`We sent a link to ${me.email}. Open it to create a password.`);
    } catch (e) {
      setErr(friendly(e));
    }
    setBusy(false);
  };

  const link = async () => {
    setBusy(true); setErr(''); setDone('');
    try {
      await linkGoogleAccount();
      setLinked(true);
      setDone('Google is linked. You can now sign in with Google.');
    } catch (e) {
      setErr(friendly(e));
    }
    setBusy(false);
  };

  // One line of the menu: icon, title, a short note, and an arrow.
  const Row = ({ icon, title, sub, onPress, last }) => (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, !last && styles.rowLine, pressed && styles.rowPressed]} accessibilityRole="button">
      <View style={styles.rowIcon}><Feather name={icon} size={18} color={C.g9} /></View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.rowTitle}>{title}</Text>
        {sub ? <Text style={styles.rowSub} numberOfLines={1}>{sub}</Text> : null}
      </View>
      <Feather name="chevron-right" size={18} color={C.mu} />
    </Pressable>
  );

  // Header for a sub-page: a back arrow and the page title.
  const SubHead = ({ title }) => (
    <View style={styles.subHead}>
      <TouchableOpacity onPress={() => go('menu')} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button">
        <Feather name="chevron-left" size={24} color={C.g9} />
      </TouchableOpacity>
      <Text style={styles.subTitle}>{title}</Text>
    </View>
  );

  const Messages = () => (
    <View>
      {err ? <Text style={[common.err, { marginTop: 8 }]}>{err}</Text> : null}
      {done ? <Text style={[common.mu, { color: C.g7, marginTop: 8 }]}>{done}</Text> : null}
    </View>
  );

  let body = null;

  if (view === 'menu') {
    body = (
      <View>
        <View style={styles.group}>
          <Row icon="user" title="Profile" sub={me.name} onPress={() => go('profile')} />
          <Row icon="bell" title="Notifications" sub="Alerts on this device" onPress={() => go('alerts')} />
          <Row icon="lock" title="Security" sub="Password and Google sign-in" onPress={() => go('security')} last />
        </View>
        <View style={[styles.group, { marginTop: 16 }]}>
          <Pressable onPress={onLogout} style={({ pressed }) => [styles.row, pressed && styles.rowPressed]} accessibilityRole="button">
            <View style={styles.rowIcon}><Feather name="log-out" size={18} color={C.bad} /></View>
            <Text style={[styles.rowTitle, { color: C.bad, flex: 1 }]}>Sign out</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  if (view === 'profile') {
    body = (
      <View>
        <SubHead title="Profile" />
        <Card>
          <KV k="Name" v={me.name} />
          <KV k="Student no." v={me.studentNo} />
          <KV k="Program" v={programName(me.program)} />
          <KV k="Institute" v={instituteName(me.program)} />
          <KV k="Year level" v={me.yearLevel} />
          <KV k="Email" v={me.email} />
        </Card>
        <View style={common.note}>
          <Text style={common.noteTx}>Wrong name or details? Please proceed to Registrar for updating.</Text>
        </View>
      </View>
    );
  }

  if (view === 'alerts') {
    body = (
      <View>
        <SubHead title="Notifications" />
        <PushCard uid={me.uid} />
      </View>
    );
  }

  if (view === 'security') {
    body = (
      <View>
        <SubHead title="Security" />

        {canChange ? (
          open ? (
            <Card>
              <Field label="Current password" secureTextEntry value={cur} onChangeText={setCur} />
              <Field label="New password" secureTextEntry value={next} onChangeText={setNext} />
              <Field label="Confirm new password" secureTextEntry value={again} onChangeText={setAgain} />
              <View style={styles.rules}>
                {PASSWORD_RULES.map((r) => (
                  <Text key={r.key} style={[common.mu, r.test(next) && { color: C.g7 }]}>{r.test(next) ? '✓ ' : '• '}{r.label}</Text>
                ))}
              </View>
              {again && again !== next ? <Text style={common.err}>Passwords do not match yet.</Text> : null}
              <View style={{ marginTop: 12 }}>
                <Btn title={busy ? 'Saving…' : 'Save new password'} onPress={submitPassword} style={ready ? undefined : { opacity: 0.45 }} />
              </View>
              <Btn title="Cancel" kind="ghost" onPress={() => { resetForm(); setOpen(false); setErr(''); }} />
            </Card>
          ) : (
            <View style={styles.group}>
              <Row icon="key" title="Change password" onPress={() => { setOpen(true); setErr(''); setDone(''); }} last />
            </View>
          )
        ) : (
          <Card>
            <Text style={common.mu}>Your account signs in with Google only. Create a password to also sign in with your email.</Text>
            <Btn title={busy ? 'Sending…' : 'Create a password'} kind="ghost" onPress={busy ? () => {} : emailPasswordLink} />
          </Card>
        )}

        <View style={[common.note, { marginTop: 14 }]}>
          <Text style={[common.noteTx, { fontWeight: '700' }]}>Google sign-in</Text>
          <Text style={common.noteTx}>
            {linked ? 'Your Google account is linked.' : 'Link the Google account that uses the same email as your registration, then you can sign in with Google.'}
          </Text>
        </View>
        {!linked ? <Btn title={busy ? 'Linking…' : 'Link Google account'} kind="ghost" onPress={busy ? () => {} : link} /> : null}

        <Messages />
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={[common.pad, wide && { padding: 28, paddingTop: 48, paddingBottom: 40 }]}>
      <View style={wide ? styles.column : null}>
        {view === 'menu' ? (
          <View style={styles.head}>
            {wide ? <Logo size={72} /> : null}
            <Text style={[common.h2, wide && { fontSize: 24, textAlign: 'center' }]}>Settings</Text>
          </View>
        ) : null}
        {body}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  column: { maxWidth: 480, width: '100%', alignSelf: 'center' },
  head: { alignItems: 'center', marginBottom: 8 },
  group: { backgroundColor: C.sf, borderRadius: 16, borderWidth: 1, borderColor: C.ln, overflow: 'hidden', marginTop: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 16 },
  rowLine: { borderBottomWidth: 1, borderBottomColor: C.ln },
  rowPressed: { backgroundColor: C.bg },
  rowIcon: { width: 34, height: 34, borderRadius: 10, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center' },
  rowTitle: { fontSize: 15, fontWeight: '700', color: C.ink },
  rowSub: { fontSize: 12, color: C.mu, marginTop: 2 },
  subHead: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 14 },
  subTitle: { fontSize: 20, fontWeight: '800', color: C.ink },
  rules: { marginTop: 10, gap: 3 },
});
