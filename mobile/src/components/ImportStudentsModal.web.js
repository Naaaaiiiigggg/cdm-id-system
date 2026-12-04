import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import Btn from './Btn';
import { importStudents } from '../services/students';
import { MAX_ROWS, TEMPLATE_CSV, readStudents, toCsv } from '../utils/csvImport';
import { WEB_FONT } from '../utils/webInput';
import { useWide, usePopupZoom } from '../utils/wide';
import PopupZoom from './PopupZoom';
import { C, common } from '../theme';

// Browser only. Add many students to the Registrar list from a CSV file:
// choose a file -> review every row -> import the good ones.

const MAX_FILE = 2 * 1024 * 1024;
const SHOWN = 200;

const download = (name, text) => {
  const url = URL.createObjectURL(new Blob([`\uFEFF${text}`], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const LOOK = {
  new: { text: 'Will be added', color: C.g7 },
  exists: { text: 'Already on the list: skipped', color: C.mu },
  dup: { text: 'Repeated in this file: skipped', color: C.mu },
};

export default function ImportStudentsModal({ visible, existing, onClose, onDone }) {
  const wide = useWide();
  const { height: winH } = useWindowDimensions();
  const z = usePopupZoom(); // the pop-up is zoomed on an iPad Pro, so its heights are measured in the zoomed space
  const [step, setStep] = useState('pick'); // pick | review | importing | done
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState([]);
  const [err, setErr] = useState('');
  const [progress, setProgress] = useState([0, 0]);
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (visible) { setStep('pick'); setFileName(''); setRows([]); setErr(''); setResult(null); }
  }, [visible]);

  if (!visible) return <Modal visible={false} transparent />;

  const ready = rows.filter((r) => r.status === 'new');
  const skipped = rows.filter((r) => r.status === 'exists' || r.status === 'dup');
  const problems = rows.filter((r) => r.status === 'error');

  const onFile = async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    setErr('');
    if (!file) return;
    if (file.size > MAX_FILE) return setErr('That file is larger than 2 MB. Split it into smaller files.');
    if (!/\.(csv|txt)$/i.test(file.name)) return setErr('Choose a .csv file. In Excel: File, Save As, "CSV UTF-8 (Comma delimited)".');
    try {
      const out = readStudents(await file.text(), existing);
      if (out.error) return setErr(out.error);
      setFileName(file.name);
      setRows(out.rows);
      setStep('review');
    } catch (ex) {
      setErr('Could not read that file.');
    }
  };

  const run = async () => {
    setStep('importing');
    setProgress([0, ready.length]);
    try {
      const res = await importStudents(ready.map((r) => ({ studentNo: r.studentNo, data: r.data })), (a, b) => setProgress([a, b]));
      setResult(res);
    } catch (ex) {
      setResult({ added: 0, skipped: 0, failed: ready.map((r) => ({ studentNo: r.studentNo, error: (ex && ex.message) || 'Could not import.' })) });
    }
    setStep('done');
  };

  const downloadProblems = () => {
    download('students-with-problems.csv', toCsv([
      ['Row', 'Student number', 'Name', 'Problem'],
      ...problems.map((r) => [r.line, r.studentNo, r.name, r.problem]),
    ]));
  };

  const close = () => {
    if (step === 'importing') return;
    if (step === 'done' && result && result.added > 0) onDone(result);
    else onClose();
  };

  return (
    <Modal visible transparent animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={close}>
      <PopupZoom>
      <View style={[styles.backdrop, wide && { justifyContent: 'center' }]}>
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={close} />
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={[styles.kav, wide && { maxWidth: 640 }]}>
          <View style={[styles.sheet, { maxHeight: (winH * 0.94) / z }, wide && { borderRadius: 22 }]}>
            <View style={common.rowBetween}>
              <View style={{ flex: 1 }}>
                <Text style={styles.title}>Import students from CSV</Text>
                <Text style={common.mu}>Add many students to the Registrar list at once.</Text>
              </View>
              <TouchableOpacity onPress={close} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                <Feather name="x" size={22} color={C.ink} />
              </TouchableOpacity>
            </View>

            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 6 }}>
              {step === 'pick' ? (
                <View>
                  <View style={styles.box}>
                    <Text style={styles.sec0}>Your file needs these columns</Text>
                    <Text style={common.mu}>Student number, Name, Program, Year level, Birthdate, Contact number, Address, Guardian's name, Guardian's contact number. The first row holds the column names. Up to {MAX_ROWS} students per file.</Text>
                    <Text style={[common.mu, { marginTop: 8 }]}>Write each name as Last name, First name M.I., for example "Dela Cruz, Juan A.". The ID card then shows it as Juan A. Dela Cruz.</Text>
                    <Text style={[common.mu, { marginTop: 8 }]}>Birthdates are best written as YYYY-MM-DD. In Excel, save with File, Save As, "CSV UTF-8 (Comma delimited)".</Text>
                    <TouchableOpacity onPress={() => download('students-template.csv', TEMPLATE_CSV)}>
                      <Text style={styles.link}>Download a template file</Text>
                    </TouchableOpacity>
                  </View>

                  <label style={{ display: 'block', marginTop: 14, cursor: 'pointer' }}>
                    <input type="file" accept=".csv,text/csv,text/plain" onChange={onFile} style={{ display: 'none' }} />
                    <span style={{ display: 'block', textAlign: 'center', padding: 14, borderRadius: 12, background: C.g9, color: '#fff', fontFamily: WEB_FONT, fontSize: 14, fontWeight: 700 }}>
                      Choose a CSV file
                    </span>
                  </label>
                  {err ? <Text style={[common.err, { marginTop: 12 }]}>{err}</Text> : null}
                  <TouchableOpacity onPress={close}><Text style={styles.cancel}>Cancel</Text></TouchableOpacity>
                </View>
              ) : null}

              {step === 'review' ? (
                <View>
                  <Text style={[common.mu, { marginTop: 12 }]}>{fileName}</Text>
                  <View style={styles.counts}>
                    <View style={styles.count}><Text style={[styles.countN, { color: C.g7 }]}>{ready.length}</Text><Text style={common.mu}>ready to add</Text></View>
                    <View style={styles.count}><Text style={styles.countN}>{skipped.length}</Text><Text style={common.mu}>skipped</Text></View>
                    <View style={styles.count}><Text style={[styles.countN, { color: problems.length ? C.bad : C.ink }]}>{problems.length}</Text><Text style={common.mu}>with problems</Text></View>
                  </View>

                  <View style={styles.list}>
                    <ScrollView style={{ maxHeight: Math.max(160, (winH * 0.34) / z) }} nestedScrollEnabled>
                      {rows.slice(0, SHOWN).map((r, i) => (
                        <View key={r.line} style={[styles.row, i === 0 && { borderTopWidth: 0 }]}>
                          <Text style={styles.line}>{r.line}</Text>
                          <View style={{ flex: 1 }}>
                            <Text style={common.bold}>{r.name || '(no name)'}</Text>
                            <Text style={common.mu}>{r.studentNo || '(no student number)'}</Text>
                            <Text style={{ fontSize: 12, fontWeight: '700', marginTop: 2, color: r.status === 'error' ? C.bad : LOOK[r.status].color }}>
                              {r.status === 'error' ? r.problem : LOOK[r.status].text}
                            </Text>
                          </View>
                        </View>
                      ))}
                    </ScrollView>
                  </View>
                  {rows.length > SHOWN ? <Text style={[common.mu, { marginTop: 6 }]}>Showing the first {SHOWN} rows. All {rows.length} are checked.</Text> : null}

                  {problems.length ? (
                    <TouchableOpacity onPress={downloadProblems}><Text style={styles.link}>Download the rows with problems</Text></TouchableOpacity>
                  ) : null}
                  <Text style={[common.mu, { marginTop: 10 }]}>Rows with problems are left out. Fix them in your file and import the file again: students already on the list are skipped, never changed.</Text>

                  <Btn title={ready.length ? `Import ${ready.length} student${ready.length === 1 ? '' : 's'}` : 'Nothing to import'} onPress={run} disabled={!ready.length} style={!ready.length && { opacity: 0.45 }} />
                  <TouchableOpacity onPress={() => { setErr(''); setStep('pick'); }}><Text style={styles.cancel}>Choose a different file</Text></TouchableOpacity>
                </View>
              ) : null}

              {step === 'importing' ? (
                <View style={{ alignItems: 'center', paddingVertical: 34 }}>
                  <Text style={styles.sec0}>Importing…</Text>
                  <Text style={common.mu}>{progress[0]} of {progress[1]} saved. Please keep this window open.</Text>
                </View>
              ) : null}

              {step === 'done' && result ? (
                <View style={{ paddingTop: 14 }}>
                  <Text style={styles.sec0}>{result.added ? `Added ${result.added} student${result.added === 1 ? '' : 's'}.` : 'Nothing was added.'}</Text>
                  {result.added ? <Text style={common.mu}>These students have no ID photo yet. Open Accounts, choose the "No photo" filter, and add each photo before their ID can be printed.</Text> : null}
                  {result.skipped ? <Text style={common.mu}>{result.skipped} already on the list, so they were skipped.</Text> : null}
                  {problems.length ? <Text style={common.mu}>{problems.length} row{problems.length === 1 ? '' : 's'} with problems were left out.</Text> : null}
                  {result.failed.length ? (
                    <View style={{ marginTop: 10 }}>
                      <Text style={common.err}>{result.failed.length} could not be saved:</Text>
                      <Text style={common.mu}>{result.failed[0].error}</Text>
                      <Text style={common.mu}>{result.failed.slice(0, 8).map((f) => f.studentNo).join(', ')}{result.failed.length > 8 ? '…' : ''}</Text>
                    </View>
                  ) : null}
                  <Btn title="Done" onPress={close} />
                </View>
              ) : null}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </View>
      </PopupZoom>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end', alignItems: 'center' },
  kav: { width: '100%', maxWidth: 480 },
  sheet: { backgroundColor: C.bg, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 18, paddingBottom: 30 },
  title: { fontSize: 18, fontWeight: '800', color: C.ink },
  box: { backgroundColor: C.sf, borderWidth: 1, borderColor: C.ln, borderRadius: 14, padding: 14, marginTop: 14 },
  sec0: { fontSize: 14, fontWeight: '800', color: C.ink, marginBottom: 6 },
  link: { color: C.g7, fontWeight: '800', fontSize: 13, marginTop: 12 },
  cancel: { color: C.mu, fontWeight: '700', textAlign: 'center', marginTop: 14, marginBottom: 4 },
  counts: { flexDirection: 'row', gap: 10, marginTop: 10 },
  count: { flex: 1, backgroundColor: C.sf, borderWidth: 1, borderColor: C.ln, borderRadius: 12, padding: 10, alignItems: 'center' },
  countN: { fontSize: 22, fontWeight: '800', color: C.ink },
  list: { backgroundColor: C.sf, borderWidth: 1, borderColor: C.ln, borderRadius: 14, marginTop: 12, overflow: 'hidden' },
  row: { flexDirection: 'row', gap: 10, padding: 10, borderTopWidth: 1, borderTopColor: C.ln },
  line: { width: 28, color: C.mu, fontSize: 12 },
});
