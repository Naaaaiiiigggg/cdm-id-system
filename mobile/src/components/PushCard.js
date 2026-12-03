import { useCallback, useEffect, useState } from 'react';
import { Switch, Text, View } from 'react-native';
import Card from './Card';
import { disablePush, enablePush, pushStatus } from '../services/push';
import { C, common } from '../theme';

// Notifications switch for the student's Alerts screen. It controls this device only.
// Shows nothing where push can't work (phone build, or the key is not set up), so it never gets in the way.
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

  const on = status === 'on';
  const canToggle = status === 'on' || status === 'off';

  return (
    <Card>
      <View style={common.rowBetween}>
        <Text style={common.bold}>Notifications</Text>
        {canToggle ? (
          <Switch
            value={on}
            onValueChange={(v) => (v ? turnOn() : turnOff())}
            disabled={busy}
            trackColor={{ false: C.ln, true: C.g7 }}
            thumbColor="#fff"
            accessibilityLabel="Notifications on this device"
          />
        ) : null}
      </View>
      {status === 'needs-install' && (
        <Text style={[common.mu, { marginTop: 4 }]}>On iPhone, tap Share, then "Add to Home Screen", and open the app from there to turn on notifications.</Text>
      )}
      {status === 'blocked' && (
        <Text style={[common.mu, { marginTop: 4 }]}>Notifications are blocked for this site. Allow them in your browser's site settings, then come back to turn them on.</Text>
      )}
      {status === 'off' && (
        <Text style={[common.mu, { marginTop: 4 }]}>
          {busy ? 'Turning on…' : 'Get a notification on this device when the Registrar updates your ID request.'}
        </Text>
      )}
      {on && (
        <Text style={[common.mu, { marginTop: 4 }]}>
          {busy ? 'Turning off…' : 'On for this device. Switch off to stop alerts on this device only.'}
        </Text>
      )}
      {err ? <Text style={common.err}>{err}</Text> : null}
    </Card>
  );
}
