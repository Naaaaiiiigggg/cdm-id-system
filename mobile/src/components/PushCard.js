import { useCallback, useEffect, useState } from 'react';
import { Text } from 'react-native';
import Card from './Card';
import Btn from './Btn';
import { disablePush, enablePush, pushStatus } from '../services/push';
import { common } from '../theme';

// "Turn on notifications" for the student's Alerts screen. Shows nothing where push can't work
// (phone build, or the key is not set up), so it never gets in the way.
export default function PushCard({ uid }) {
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const refresh = useCallback(async () => {
    const s = await pushStatus(uid).catch(() => 'unsupported');
    setStatus(s);
    // Permission was already given on this browser (for example after signing in again): connect quietly, no prompt.
    if (s === 'off' && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      enablePush(uid).then(setStatus).catch(() => {});
    }
  }, [uid]);
  useEffect(() => { refresh(); }, [refresh]);

  const turnOn = async () => {
    setBusy(true); setErr('');
    try { setStatus(await enablePush(uid)); } catch (e) { setErr('Could not turn on notifications. Try again.'); }
    setBusy(false);
  };
  const turnOff = async () => {
    setBusy(true); setErr('');
    try { await disablePush(); setStatus('off'); } catch (e) { setErr('Could not turn off notifications.'); }
    setBusy(false);
  };

  if (!status || status === 'unsupported' || status === 'no-key') return null;
  return (
    <Card>
      <Text style={common.bold}>Notifications</Text>
      {status === 'needs-install' && (
        <Text style={[common.mu, { marginTop: 4 }]}>On iPhone, tap Share, then "Add to Home Screen", and open the app from there to turn on notifications.</Text>
      )}
      {status === 'blocked' && (
        <Text style={[common.mu, { marginTop: 4 }]}>Notifications are blocked for this site. Allow them in your browser's site settings to get updates about your ID request.</Text>
      )}
      {status === 'off' && (
        <>
          <Text style={[common.mu, { marginTop: 4 }]}>Get a notification on this device when the Registrar updates your ID request.</Text>
          <Btn title={busy ? 'Turning on…' : 'Turn on notifications'} onPress={turnOn} disabled={busy} style={busy && { opacity: 0.45 }} />
        </>
      )}
      {status === 'on' && (
        <>
          <Text style={[common.mu, { marginTop: 4 }]}>Notifications are on for this device.</Text>
          <Btn kind="ghost" title={busy ? 'Turning off…' : 'Turn off'} onPress={turnOff} disabled={busy} style={busy && { opacity: 0.45 }} />
        </>
      )}
      {err ? <Text style={common.err}>{err}</Text> : null}
    </Card>
  );
}
