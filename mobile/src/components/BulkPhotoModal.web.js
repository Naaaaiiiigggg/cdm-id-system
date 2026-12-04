import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import Btn from './Btn';
import PopupZoom from './PopupZoom';
import { findRegistrarStudents, savePhotos } from '../services/students';
import { friendly } from '../services/errors';
import { MAX_PHOTOS, fileProblem, studentNoFromFile, toPhotoUri } from '../utils/bulkPhotos';
import { WEB_FONT } from '../utils/webInput';
import { usePopupZoom } from '../utils/wide';
import { C, common } from '../theme';

// Browser only. Add the ID photos of many students at once. Each file is named with the student number
// (24-66298.jpg). Choose the files -> review each one -> save. A student who already has a photo gets a
// choice: replace it with the new one, or skip (the current photo is kept). Default is skip.

// One small picture: the current or the new photo, with a label under it.
function Thumb({ src, label }) {
  return (
    <View style={styles.thumbWrap}>
      {src
        ? <img src={src} alt="" style={{ width: 64, height: 80, borderRadius: 8, border: `1px solid ${C.ln}`, background: '#E8ECF0', objectFit: 'cover', display: 'block' }} />
        : <View style={[styles.thumb, styles.noThumb]}><Text style={styles.noThumbTx}>None</Text></View>}
      <Text style={styles.thumbLbl}>{label}</Text>
    </View>
  );
}

function Choice({ on, label, onPress }) {
  return (
    <TouchableOpacity style={[styles.choice, on && styles.choiceOn]} onPress={onPress} accessibilityRole="button">
      <Text style={[styles.choiceTx, on && { color: '#fff' }]}>{label}</Text>
    </TouchableOpacity>
  );
}

export default function BulkPhotoModal({ visible, onClose, onDone }) {
  const { height: winH } = useWindowDimensions();
  const z = usePopupZoom(); // the pop-up is zoomed on an iPad Pro, so its height is measured in the zoomed space
  const [step, setStep] = useState('pick'); // pick | preparing | review | saving | done
  const [items, setItems] = useState([]);   // one row per file
  const [prep, setPrep] = useState([0, 0]);
  const [progress, setProgress] = useState([0, 0]);
  const [result, setResult] = useState(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (visible) { setStep('pick'); setItems([]); setErr(''); setResult(null); }
  }, [visible]);

  if (!visible) return <Modal visible={false} transparent />;

  const busy = step === 'preparing' || step === 'saving';
  const close = () => { if (!busy) onClose(); };

  // Step 1: read the file names, check each file, look the students up, then prepare the matched photos.
  const onPick = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    setErr('');
    if (!files.length) return;
    if (files.length > MAX_PHOTOS) return setErr(`Choose up to ${MAX_PHOTOS} photos at a time.`);
    setStep('preparing');
    try {
      const seen = new Set();
      const rows = files.map((file, i) => {
        const studentNo = studentNoFromFile(file.name);
        let problem = fileProblem(file);
        if (!problem && !studentNo) problem = 'The file name must be the student number, like 24-66298.jpg.';
        if (!problem && seen.has(studentNo)) problem = 'Another file has this student number. Only one is used.';
        if (!problem) seen.add(studentNo);
        return { key: `${i}`, file, fileName: file.name, studentNo, problem, name: '', photo: '', existing: '', action: 'none' };
      });

      const numbers = rows.filter((r) => !r.problem).map((r) => r.studentNo);
      const found = numbers.length ? await findRegistrarStudents(numbers) : {};
      rows.forEach((r) => {
        if (!r.problem && !found[r.studentNo]) r.problem = 'Not on the Registrar list. Add the student first.';
        if (!r.problem) { r.name = found[r.studentNo].name; r.existing = found[r.studentNo].photo; }
      });

      const todo = rows.filter((r) => !r.problem);
      for (let i = 0; i < todo.length; i += 1) {
        setPrep([i, todo.length]);
        try {
          todo[i].photo = await toPhotoUri(todo[i].file);
          todo[i].action = todo[i].existing ? 'skip' : 'save';
        } catch (e2) {
          todo[i].problem = 'Could not read this image.';
        }
      }
      setItems(rows.map(({ file, ...rest }) => rest));
      setStep('review');
    } catch (e2) {
      setErr(friendly(e2));
      setStep('pick');
    }
  };

  const setAction = (key, action) => setItems((list) => list.map((it) => (it.key === key ? { ...it, action } : it)));
  const setAllExisting = (action) => setItems((list) => list.map((it) => (it.existing && !it.problem ? { ...it, action } : it)));

  const fresh = items.filter((it) => !it.problem && !it.existing);       // no photo yet: saved
  const withPhoto = items.filter((it) => !it.problem && it.existing);     // has a photo: replace or skip
  const notUsed = items.filter((it) => it.problem);
  const toSave = items.filter((it) => it.action === 'save' || it.action === 'replace');

  // Step 2: save the photos that were chosen.
  const save = async () => {
    setErr('');
    setStep('saving');
    setProgress([0, toSave.length]);
    try {
      const res = await savePhotos(toSave.map((it) => ({ studentNo: it.studentNo, photo: it.photo })), (d, t) => setProgress([d, t]));
      setResult(res);
      setStep('done');
    } catch (e) {
      setErr(friendly(e));
      setStep('review');
    }
  };

  const finish = () => { if (onDone) onDone(result || { saved: 0, failed: [] }); };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={close}>
      <PopupZoom>
        <View style={styles.backdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={close} />
          <View style={[styles.sheet, { maxHeight: (winH * 0.92) / z }]}>
            <View style={styles.head}>
              <View style={{ flex: 1 }}>
                <Text style={styles.title}>Upload student photos</Text>
                {step === 'review' ? <Text style={common.mu}>Check each one, then save.</Text> : null}
              </View>
              <TouchableOpacity onPress={close} disabled={busy} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <Feather name="x" size={22} color={C.ink} />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled">
              {step === 'pick' ? (
                <View>
                  <Text style={common.mu}>
                    Name each photo with the student number, for example 24-66298.jpg. Use JPG, PNG or WEBP, up to 5 MB each.
                    Each photo is cropped to the ID shape. You can adjust one later from the student's account.
                  </Text>
                  <label style={{ display: 'block', marginTop: 16, cursor: 'pointer' }}>
                    <input type="file" multiple accept="image/jpeg,image/png,image/webp" onChange={onPick} style={{ display: 'none' }} />
                    <span style={{ display: 'inline-block', padding: '12px 20px', borderRadius: 12, background: C.g9, color: '#fff', fontFamily: WEB_FONT, fontSize: 14, fontWeight: 700 }}>Choose photos</span>
                  </label>
                  {err ? <Text style={[common.err, { marginTop: 12 }]}>{err}</Text> : null}
                </View>
              ) : null}

              {step === 'preparing' ? (
                <View style={{ paddingVertical: 24 }}>
                  <Text style={common.mu}>Checking the files{prep[1] ? ` · preparing ${prep[0]} of ${prep[1]} photos` : ''}…</Text>
                </View>
              ) : null}

              {step === 'review' ? (
                <View>
                  <Text style={styles.summary}>
                    {toSave.length} photo{toSave.length === 1 ? '' : 's'} will be saved. {notUsed.length} file{notUsed.length === 1 ? ' is' : 's are'} not used.
                  </Text>

                  {fresh.length ? (
                    <View style={styles.section}>
                      <Text style={styles.secTitle}>No photo yet · will be saved</Text>
                      {fresh.map((it) => (
                        <View key={it.key} style={styles.row}>
                          <Thumb src={it.photo} label="New" />
                          <View style={{ flex: 1 }}>
                            <Text style={common.bold}>{it.name || it.studentNo}</Text>
                            <Text style={common.mu}>{it.studentNo}</Text>
                          </View>
                        </View>
                      ))}
                    </View>
                  ) : null}

                  {withPhoto.length ? (
                    <View style={styles.section}>
                      <Text style={styles.secTitle}>Already has a photo · choose</Text>
                      <View style={styles.bulkRow}>
                        <Btn title="Skip all" kind="ghost" onPress={() => setAllExisting('skip')} />
                        <Btn title="Replace all" kind="ghost" onPress={() => setAllExisting('replace')} />
                      </View>
                      {withPhoto.map((it) => (
                        <View key={it.key} style={styles.compare}>
                          <View style={styles.row}>
                            <Thumb src={it.existing} label="Current" />
                            <Thumb src={it.photo} label="New" />
                            <View style={{ flex: 1 }}>
                              <Text style={common.bold}>{it.name || it.studentNo}</Text>
                              <Text style={common.mu}>{it.studentNo}</Text>
                            </View>
                          </View>
                          <View style={styles.choices}>
                            <Choice on={it.action === 'skip'} label="Skip" onPress={() => setAction(it.key, 'skip')} />
                            <Choice on={it.action === 'replace'} label="Replace" onPress={() => setAction(it.key, 'replace')} />
                          </View>
                        </View>
                      ))}
                    </View>
                  ) : null}

                  {notUsed.length ? (
                    <View style={styles.section}>
                      <Text style={styles.secTitle}>Not used</Text>
                      {notUsed.map((it) => (
                        <View key={it.key} style={styles.problem}>
                          <Text style={common.bold}>{it.fileName}</Text>
                          <Text style={common.mu}>{it.problem}</Text>
                        </View>
                      ))}
                    </View>
                  ) : null}

                  {err ? <Text style={[common.err, { marginTop: 12 }]}>{err}</Text> : null}
                  <View style={{ marginTop: 16, gap: 10 }}>
                    <Btn title={toSave.length ? `Save ${toSave.length} photo${toSave.length === 1 ? '' : 's'}` : 'Nothing to save'} onPress={save} disabled={!toSave.length} style={!toSave.length && { opacity: 0.45 }} />
                    <TouchableOpacity onPress={() => { setItems([]); setErr(''); setStep('pick'); }}><Text style={styles.linkTx}>Choose different files</Text></TouchableOpacity>
                  </View>
                </View>
              ) : null}

              {step === 'saving' ? (
                <View style={{ paddingVertical: 24 }}>
                  <Text style={common.mu}>Saving… {progress[0]} of {progress[1]}</Text>
                </View>
              ) : null}

              {step === 'done' && result ? (
                <View>
                  <Text style={styles.summary}>Saved {result.saved} photo{result.saved === 1 ? '' : 's'}.</Text>
                  {result.failed.length ? (
                    <View style={styles.section}>
                      <Text style={styles.secTitle}>Could not save</Text>
                      {result.failed.map((f) => (
                        <View key={f.studentNo} style={styles.problem}>
                          <Text style={common.bold}>{f.studentNo}</Text>
                          <Text style={common.mu}>{f.error}</Text>
                        </View>
                      ))}
                    </View>
                  ) : null}
                  <Text style={[common.mu, { marginTop: 12 }]}>Students still without a photo are listed under the "No photo" filter. Their ID cannot be printed until they have one.</Text>
                  <View style={{ marginTop: 16 }}>
                    <Btn title="Done" onPress={finish} />
                  </View>
                </View>
              ) : null}
            </ScrollView>
          </View>
        </View>
      </PopupZoom>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(14,59,42,0.45)', alignItems: 'center', justifyContent: 'center', padding: 16 },
  sheet: { width: '100%', maxWidth: 640, backgroundColor: C.bg, borderRadius: 20, padding: 18, flexShrink: 1 },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 12 },
  title: { fontSize: 18, fontWeight: '800', color: C.ink },
  summary: { fontSize: 14, fontWeight: '700', color: C.ink, marginBottom: 4 },
  section: { marginTop: 16 },
  secTitle: { fontSize: 13, fontWeight: '800', color: C.g7, marginBottom: 8 },
  bulkRow: { flexDirection: 'row', gap: 10, marginBottom: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: C.ln },
  compare: { paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: C.ln },
  choices: { flexDirection: 'row', gap: 8, marginTop: 6 },
  choice: { borderWidth: 1, borderColor: C.g9, borderRadius: 10, paddingVertical: 6, paddingHorizontal: 14 },
  choiceOn: { backgroundColor: C.g9 },
  choiceTx: { color: C.g9, fontWeight: '700', fontSize: 13 },
  problem: { paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: C.ln },
  linkTx: { color: C.mu, fontWeight: '700', textAlign: 'center', fontSize: 13 },
  thumbWrap: { width: 64, alignItems: 'center' },
  thumb: { width: 64, height: 80, borderRadius: 8, borderWidth: 1, borderColor: C.ln, backgroundColor: '#E8ECF0' },
  noThumb: { alignItems: 'center', justifyContent: 'center' },
  noThumbTx: { fontSize: 11, color: '#7B8A82' },
  thumbLbl: { fontFamily: WEB_FONT, fontSize: 11, color: C.mu, marginTop: 4 },
});
