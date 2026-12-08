import { useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import Page from '../../components/Page';
import Card from '../../components/Card';
import Pill from '../../components/Pill';
import AccountModal from '../../components/AccountModal';
import AddStudentModal from '../../components/AddStudentModal';
import ImportStudentsModal from '../../components/ImportStudentsModal';
import BulkPhotoModal from '../../components/BulkPhotoModal';
import Pager from '../../components/Pager';
import useLoad from '../../utils/useLoad';
import { confirmDialog } from '../../utils/dialog';
import usePaged from '../../utils/usePaged';
import { batchDeleteStudents, listAccounts } from '../../services/students';
import { useWide } from '../../utils/wide';
import { fmtLong } from '../../utils/suspension';
import { C, common } from '../../theme';

const FILTERS = ['All', 'Active', 'Suspended', 'Not registered', 'No photo'];
const PAGE_SIZE = 10;
const matchesFilter = (a, f) => f === 'All' || (f === 'No photo' ? !a.photo : a.status === f);

// "Permanent" / "Until December 1, 2026" under a suspended student's status
const suspendedNote = (a) => {
  const s = a.suspension;
  if (!s) return '';
  return s.permanent ? 'Permanent' : s.until ? `Until ${fmtLong(s.until)}` : '';
};

export default function AdminAccounts() {
  const wide = useWide();
  const load = useLoad(listAccounts, []);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('All');
  const [sel, setSel] = useState(null);
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [uploadingPhotos, setUploadingPhotos] = useState(false);
  const [flash, setFlash] = useState('');
  const [picked, setPicked] = useState(() => new Set()); // student numbers ticked for batch delete
  const [deleting, setDeleting] = useState(false);

  const all = load.data || [];
  const count = (f) => all.filter((a) => matchesFilter(a, f)).length;
  const needle = q.trim().toLowerCase();
  const list = all.filter((a) => {
    if (!matchesFilter(a, filter)) return false;
    if (!needle) return true;
    return [a.name, a.studentNo, a.email, a.program].some((v) => (v || '').toLowerCase().includes(needle));
  });
  const paged = usePaged(list, PAGE_SIZE, `${filter}|${needle}`);
  // Only students with no account yet can be deleted here; the server skips the others anyway.
  const deletable = (a) => a.status === 'Not registered';
  const togglePick = (no) => setPicked((prev) => {
    const next = new Set(prev);
    if (next.has(no)) next.delete(no); else next.add(no);
    return next;
  });
  const shownDeletable = list.filter(deletable).map((a) => a.studentNo);
  const allShownPicked = shownDeletable.length > 0 && shownDeletable.every((no) => picked.has(no));
  const toggleAllShown = () => setPicked(allShownPicked ? new Set() : new Set(shownDeletable));

  // Preview first (nothing is deleted), ask the Registrar to confirm, then delete.
  const removeSelected = async () => {
    const nos = [...picked];
    if (nos.length === 0) return;
    setFlash('');
    setDeleting(true);
    try {
      const preview = await batchDeleteStudents(nos, { dryRun: true });
      if (preview.willDelete.length === 0) {
        setFlash('Nothing to delete. Students with an account cannot be deleted; suspend the account instead.');
        return;
      }
      const extra = [];
      if (preview.skipped.length) extra.push(`${preview.skipped.length} skipped (they have an account).`);
      if (preview.missing.length) extra.push(`${preview.missing.length} not on the list anymore.`);
      const ok = await confirmDialog({
        title: `Delete ${preview.willDelete.length} student${preview.willDelete.length === 1 ? '' : 's'}?`,
        message: ['Their Registrar record and photo, saved signature and ID requests will be removed. This cannot be undone.', ...extra].join('\n\n'),
        confirmText: 'Delete',
        destructive: true,
      });
      if (!ok) return;
      const res = await batchDeleteStudents(preview.willDelete.map((s) => s.studentNo));
      setPicked(new Set());
      const skipped = res.skipped.length ? ` ${res.skipped.length} skipped (they have an account).` : '';
      setFlash(`Deleted ${res.deleted.length} student${res.deleted.length === 1 ? '' : 's'}.${skipped}`);
      load.reload();
    } catch (e) {
      setFlash(e.message);
    } finally {
      setDeleting(false);
    }
  };

  // keep the pop-up showing the freshest copy of the selected student
  const current = sel ? all.find((a) => a.studentNo === sel.studentNo) || sel : null;

  return (
    <Page title="Accounts" load={load} scrollKey={paged.page}>
      <View style={styles.topRow}>
        <TextInput
          style={[styles.search, { flexGrow: 1, flexBasis: wide ? 0 : '100%', marginTop: 0 }, wide && { maxWidth: 520 }]} placeholder="Search name, student no. or email"
          placeholderTextColor="#9AA89F" value={q} onChangeText={setQ}
        />
        <TouchableOpacity style={[styles.addBtn, !wide && styles.grow]} onPress={() => { setFlash(''); setAdding(true); }}>
          <Feather name="user-plus" size={16} color="#fff" />
          <Text style={styles.addTx}>{wide ? 'Add student' : 'Add'}</Text>
        </TouchableOpacity>
        {Platform.OS === 'web' ? (
          <TouchableOpacity style={[styles.importBtn, !wide && styles.grow]} onPress={() => { setFlash(''); setImporting(true); }}>
            <Feather name="upload" size={16} color={C.g7} />
            <Text style={styles.importTx}>{wide ? 'Import CSV' : 'Import'}</Text>
          </TouchableOpacity>
        ) : null}
        {Platform.OS === 'web' ? (
          <TouchableOpacity style={[styles.importBtn, !wide && styles.grow]} onPress={() => { setFlash(''); setUploadingPhotos(true); }}>
            <Feather name="image" size={16} color={C.g7} />
            <Text style={styles.importTx}>{wide ? 'Upload photos' : 'Photos'}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      {flash ? <Text style={styles.flash}>{flash}</Text> : null}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 10 }} contentContainerStyle={{ gap: 8 }}>
        {FILTERS.map((f) => (
          <TouchableOpacity key={f} style={[styles.chip, filter === f && styles.chipOn]} onPress={() => setFilter(f)}>
            <Text style={[styles.chipTx, filter === f && { color: '#fff' }]}>{f} ({count(f)})</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      <Text style={[common.mu, { marginTop: 12 }]}>{list.length} student{list.length === 1 ? '' : 's'} · tap one to see their account</Text>
      {Platform.OS === 'web' && picked.size > 0 ? (
        <View style={[styles.bulkBar, !wide && styles.bulkBarNarrow]}>
          <TouchableOpacity style={styles.bulkPick} onPress={toggleAllShown}>
            <Feather name={allShownPicked ? 'check-square' : 'square'} size={15} color={C.g7} />
            <Text style={styles.bulkTx}>{allShownPicked ? 'Clear' : 'Select all'}</Text>
          </TouchableOpacity>
          <Text style={[common.mu, styles.count]}>{picked.size} selected</Text>
          <TouchableOpacity
            style={[styles.delBtn, !wide && styles.delBtnNarrow, deleting && { opacity: 0.5 }]}
            disabled={deleting}
            onPress={removeSelected}
          >
            <Feather name="trash-2" size={15} color="#fff" />
            <Text style={styles.addTx}>{deleting ? 'Deleting…' : 'Delete'}</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {list.length === 0 ? (
        <Card><Text style={common.mu}>{all.length === 0 ? 'No students on the Registrar list yet.' : 'No students match.'}</Text></Card>
      ) : (
        <Card style={{ paddingVertical: 4, paddingHorizontal: 0 }}>
          {wide ? (
            <View style={[common.listRow, styles.head]}>
              {Platform.OS === 'web' ? <View style={{ width: 28 }} /> : null}
              <Text style={[styles.hd, { flex: 3 }]}>NAME</Text>
              <Text style={[styles.hd, { flex: 1.3 }]}>STUDENT NO.</Text>
              <Text style={[styles.hd, { flex: 1.5 }]}>PROGRAM</Text>
              <Text style={[styles.hd, { flex: 2 }]}>STATUS</Text>
              <View style={{ width: 18 }} />
            </View>
          ) : null}
          {paged.rows.map((a, i) => (
            <Pressable
              key={a.studentNo}
              onPress={() => setSel(a)}
              style={({ pressed, hovered }) => [
                common.listRow,
                { paddingHorizontal: 14 },
                i === paged.rows.length - 1 && { borderBottomWidth: 0 },
                (pressed || hovered) && { backgroundColor: C.g1 },
              ]}
            >
              {Platform.OS === 'web' ? (
                deletable(a) ? (
                  <Pressable onPress={() => togglePick(a.studentNo)} hitSlop={6} style={{ paddingRight: 10 }}>
                    <Feather name={picked.has(a.studentNo) ? 'check-square' : 'square'} size={18} color={picked.has(a.studentNo) ? C.g9 : C.mu} />
                  </Pressable>
                ) : <View style={{ width: 28 }} />
              ) : null}
              {wide ? (
                <>
                  <View style={{ flex: 3 }}>
                    <Text style={common.bold}>{a.name}</Text>
                    {a.email ? <Text style={common.mu}>{a.email}</Text> : null}
                  </View>
                  <Text style={[common.mu, { flex: 1.3 }]}>{a.studentNo}</Text>
                  <Text style={[common.mu, { flex: 1.5 }]}>{a.program}{a.yearLevel ? ` · ${a.yearLevel}` : ''}</Text>
                  <View style={{ flex: 2, gap: 3 }}>
                    <Pill s={a.status} />
                    {suspendedNote(a) ? <Text style={common.mu}>{suspendedNote(a)}</Text> : null}
                  </View>
                </>
              ) : (
                <>
                  <View style={{ flex: 1, gap: 3 }}>
                    <Text style={common.bold}>{a.name}</Text>
                    <Text style={common.mu}>{a.studentNo} · {a.program}</Text>
                    {suspendedNote(a) ? <Text style={common.mu}>{suspendedNote(a)}</Text> : null}
                  </View>
                  <Pill s={a.status} />
                </>
              )}
              <Feather name="chevron-right" size={18} color={C.mu} />
            </Pressable>
          ))}
        </Card>
      )}
      <Pager {...paged} onChange={paged.setPage} />

      <AccountModal
        account={current}
        onClose={() => setSel(null)}
        onChanged={() => { setSel(null); load.reload(); }}
        onReload={load.reload}
      />
      <ImportStudentsModal
        visible={importing}
        existing={new Set(all.map((a) => a.studentNo))}
        onClose={() => setImporting(false)}
        onDone={(res) => { setImporting(false); setFlash(`Imported ${res.added} student${res.added === 1 ? '' : 's'}. They can register now. Add their photos with Upload photos, or the "No photo" filter.`); load.reload(); }}
      />
      <BulkPhotoModal
        visible={uploadingPhotos}
        onClose={() => setUploadingPhotos(false)}
        onDone={(res) => {
          setUploadingPhotos(false);
          const failed = res.failed.length ? ` ${res.failed.length} could not be saved.` : '';
          setFlash(`Saved ${res.saved} photo${res.saved === 1 ? '' : 's'}.${failed} Students still without a photo are under the "No photo" filter.`);
          load.reload();
        }}
      />
      <AddStudentModal
        visible={adding}
        onClose={() => setAdding(false)}
        onSaved={(st) => { setAdding(false); setFlash(`Added ${st.name} (${st.studentNo}). They can register now.`); load.reload(); }}
      />
    </Page>
  );
}

const styles = StyleSheet.create({
  topRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, marginTop: 12 },
  grow: { flexGrow: 1, justifyContent: 'center' }, // on a phone, the buttons share the second row
  addBtn: { flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: C.g9, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 14 },
  importBtn: { flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: C.sf, borderWidth: 1, borderColor: C.ln, borderRadius: 12, paddingVertical: 11, paddingHorizontal: 14 },
  importTx: { color: C.g7, fontWeight: '800', fontSize: 13 },
  addTx: { color: '#fff', fontWeight: '800', fontSize: 13 },
  flash: { color: C.g7, fontSize: 12, fontWeight: '700', marginTop: 10 },
  search: { backgroundColor: C.sf, borderWidth: 1, borderColor: C.ln, borderRadius: 12, paddingVertical: 11, paddingHorizontal: 13, fontSize: 14, color: C.ink, marginTop: 12 },
  chip: { borderWidth: 1, borderColor: C.ln, backgroundColor: C.sf, borderRadius: 20, paddingVertical: 7, paddingHorizontal: 13 },
  chipOn: { backgroundColor: C.g9, borderColor: C.g9 },
  chipTx: { fontSize: 12, fontWeight: '700', color: C.ink },
  head: { paddingHorizontal: 14, paddingVertical: 9, backgroundColor: C.g1 },
  hd: { fontSize: 11, fontWeight: '800', color: C.mu, letterSpacing: 0.8 },
  bulkBar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, marginTop: 10 },
  bulkBarNarrow: { flexWrap: 'nowrap' },
  count: { flexShrink: 1 },
  bulkTx: { color: C.g7, fontWeight: '800', fontSize: 12 },
  delBtnNarrow: { paddingVertical: 9, paddingHorizontal: 12 },
  bulkPick: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: C.ln, backgroundColor: C.sf, borderRadius: 12, paddingVertical: 8, paddingHorizontal: 10 },
  delBtn: { flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: C.red || '#B3261E', borderRadius: 12, paddingVertical: 10, paddingHorizontal: 14 },
});