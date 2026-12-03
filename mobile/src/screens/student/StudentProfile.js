import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import Card from '../../components/Card';
import KV from '../../components/KV';
import Btn from '../../components/Btn';
import Logo from '../../components/Logo';
import { hasGoogleLinked, linkGoogleAccount } from '../../services/auth';
import { friendly } from '../../services/errors';
import { programName, instituteName } from '../../data/programs';
import { useWide } from '../../utils/wide';
import { C, common } from '../../theme';

export default function StudentProfile({ me, onLogout }) {
  const wide = useWide();
  const [linked, setLinked] = useState(hasGoogleLinked());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState('');

  const link = async () => {
    setBusy(true);
    setErr('');
    setDone('');
    try {
      await linkGoogleAccount();
      setLinked(true);
      setDone('Google is linked. You can now sign in with Google.');
    } catch (e) {
      setErr(friendly(e));
    }
    setBusy(false);
  };
  return (
    <ScrollView contentContainerStyle={[common.pad, wide && { padding: 28, paddingTop: 48, paddingBottom: 40 }]}>
      <View style={wide ? { maxWidth: 480, width: '100%', alignSelf: 'center', alignItems: 'center' } : null}>
        {wide ? <Logo size={72} /> : null}
        <Text style={[common.h2, wide && { fontSize: 24, textAlign: 'center' }]}>Profile</Text>
      </View>
      <View style={wide ? { maxWidth: 480, width: '100%', alignSelf: 'center' } : null}>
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
        <View style={common.note}>
          <Text style={[common.noteTx, { fontWeight: '700' }]}>Google sign-in</Text>
          <Text style={common.noteTx}>
            {linked ? 'Your Google account is linked.' : 'Link the Google account that uses the same email as your registration, then you can sign in with Google.'}
          </Text>
        </View>
        {!linked ? <Btn title={busy ? 'Linking…' : 'Link Google account'} kind="ghost" onPress={busy ? () => {} : link} /> : null}
        <Text style={common.err}>{err}</Text>
        {done ? <Text style={[common.mu, { color: C.g7, marginTop: 6 }]}>{done}</Text> : null}
        <Btn title="Sign out" kind="ghost" onPress={onLogout} />
      </View>
    </ScrollView>
  );
}
