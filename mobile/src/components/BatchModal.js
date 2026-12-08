import { useState } from 'react';
import { Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Btn from './Btn';
import Field from './Field';
import DateField from './DateField';
import TimeField from './TimeField';
import { batchUpdateStatus } from '../services/requests';
import { friendly } from '../services/errors';
import { confirmDialog } from '../utils/dialog';
import { todayStr } from '../utils/format';
import { C, common } from '../theme';

// Same list as api/batch-status.js. Each stage is a separate batch.
const TARGETS = ['Under Review', 'Approved', 'For Printing', 'Ready for Pickup', 'Claimed', 'Rejected'];
const MAX = 200;

// Move the selected requests to one stage. Shows the result for each request when it finishes.
export default function BatchModal({ requests, students, onClose, onDone }) {
  const [target, setTarget] = useState('');
  const [pDate, setPDate] = useState('');
  const [pFrom, setPFrom] = useState('');
  const [pTo, setPTo] = useState('');
  const [pBring, setPBring] = useState('');
  const [notes, setNotes] = useState({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [result, setResult] = useState(null);
  const n = requests.length;
  // Same limits as the single-request pickup date: from today, up to one year ahead.
  const today = new Date();
  const lastDay = new Date(today);
  lastDay.setFullYear(lastDay.getFullYear() + 1);
  const nameOf = (r) => students[r.studentNo]?.name || r.studentNo;

  const submit = async () => {
    if (n === 0) return setErr('Select at least one request.');
    if (n > MAX) return setErr(`Choose at most ${MAX} requests at a time.`);
    if (!target) return setErr('Choose the stage to move them to.');

    let pickup = null;
    if (target === 'Ready for Pickup') {
      if (!pDate) return setErr('Pick the pickup date. The students need it to know when to come.');
      if (pDate < todayStr()) return setErr('The pickup date cannot be in the past.');
      if (pFrom && pTo && pFrom >= pTo) return setErr('The end time must be after the start time.');
      pickup = { date: pDate, from: pFrom, to: pTo, bring: pBring.trim() };
    }

    const cleanNotes = {};
    if (target === 'Rejected') {
      const missing = requests.filter((r) => !(notes[r.requestNo] || '').trim());
      if (missing.length) return setErr(`Write a reason for each rejected request (${missing.length} still empty).`);
      requests.forEach((r) => { cleanNotes[r.requestNo] = notes[r.requestNo].trim(); });
    }

    const ok = await confirmDialog({
      title: `Move ${n} request${n === 1 ? '' : 's'} to ${target}?`,
      message: "Requests that can't move to this stage are skipped, and the reason is shown after.",
      confirmText: 'Update',
      destructive: target === 'Rejected',
    });
    if (!ok) return;

    setBusy(true);
    setErr('');
    try {
      setResult(await batchUpdateStatus({ requestNos: requests.map((r) => r.requestNo), status: target, notes: cleanNotes, pickup }));
    } catch (e) {
      setErr(friendly(e));
    }
    setBusy(false);
  };

  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <ScrollView contentContainerStyle={{ gap: 12 }}>
            {result ? (
              <>
                <Text style={styles.title}>Batch finished</Text>
                <Text style={common.bold}>
                  {result.summary.updated} updated · {result.summary.skipped} skipped · {result.summary.failed} failed
                </Text>
                <Text style={common.mu}>
                  Emails sent: {result.notifications.emailSent}
                  {result.notifications.emailFailed ? ` · not sent: ${result.notifications.emailFailed}` : ''}
                </Text>
                {result.results.filter((r) => r.result !== 'updated').map((r) => (
                  <View key={r.requestNo} style={styles.row}>
                    <Text style={common.bold}>{r.requestNo}</Text>
                    <Text style={[common.mu, { color: C.bad }]}>{r.reason}</Text>
                  </View>
                ))}
                <Btn title="Done" onPress={() => onDone?.(result)} />
              </>
            ) : (
              <>
                <Text style={styles.title}>Update {n} request{n === 1 ? '' : 's'}</Text>
                <Text style={common.mu}>Choose the stage. Every selected request moves to it, if its current stage allows.</Text>

                <View style={styles.chips}>
                  {TARGETS.map((t) => (
                    <TouchableOpacity key={t} style={[styles.chip, target === t && styles.chipOn]} onPress={() => { setTarget(t); setErr(''); }}>
                      <Text style={[styles.chipTx, target === t && { color: '#fff' }]}>{t}</Text>
                    </TouchableOpacity>
                  ))}
                </View>

                {target === 'Ready for Pickup' ? (
                  <View style={styles.block}>
                    <Text style={styles.sub}>One pickup schedule for all {n} requests</Text>
                    <DateField label="Pickup date (required)" placeholder="Select the pickup date" value={pDate} onChange={setPDate} minimumDate={today} maximumDate={lastDay} initialDate={today} />
                    <TimeField label="From" value={pFrom} onChange={setPFrom} />
                    <TimeField label="To" value={pTo} onChange={setPTo} />
                    <Field label="What to bring (optional)" placeholder="e.g. Valid ID" value={pBring} onChangeText={setPBring} maxLength={100} autoCapitalize="sentences" />
                  </View>
                ) : null}

                {target === 'Rejected' ? (
                  <View style={styles.block}>
                    <Text style={styles.sub}>A reason for each request</Text>
                    {requests.map((r) => (
                      <Field
                        key={r.requestNo}
                        label={`${nameOf(r)} · ${r.requestNo}`}
                        placeholder="Reason the student will see"
                        value={notes[r.requestNo] || ''}
                        onChangeText={(t) => setNotes((p) => ({ ...p, [r.requestNo]: t }))}
                        maxLength={200}
                      />
                    ))}
                  </View>
                ) : null}

                <Text style={common.err}>{err}</Text>
                <Btn title={busy ? 'Updating…' : `Update ${n} request${n === 1 ? '' : 's'}`} onPress={busy ? () => {} : submit} disabled={busy} />
                <Btn title="Cancel" kind="ghost" onPress={onClose} />
              </>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'center', padding: 16 },
  card: { backgroundColor: C.sf, borderRadius: 16, padding: 18, maxHeight: '90%', width: '100%', maxWidth: 560, alignSelf: 'center' },
  title: { fontSize: 18, fontWeight: '800', color: C.ink },
  sub: { fontSize: 13, fontWeight: '800', color: C.ink },
  block: { gap: 10, borderWidth: 1, borderColor: C.gold, borderRadius: 14, padding: 12 },
  row: { gap: 2, borderTopWidth: 1, borderTopColor: C.ln, paddingTop: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderColor: C.ln, backgroundColor: C.sf, borderRadius: 20, paddingVertical: 7, paddingHorizontal: 13 },
  chipOn: { backgroundColor: C.g9, borderColor: C.g9 },
  chipTx: { fontSize: 12, fontWeight: '700', color: C.ink },
});
