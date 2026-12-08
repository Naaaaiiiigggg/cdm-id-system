import { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import Page from '../../components/Page';
import ReqList from '../../components/ReqList';
import Pager from '../../components/Pager';
import ManageRequestModal from '../../components/ManageRequestModal';
import BatchModal from '../../components/BatchModal';
import Btn from '../../components/Btn';
import useLoad from '../../utils/useLoad';
import usePaged from '../../utils/usePaged';
import { useWide } from '../../utils/wide';
import { getAdminData } from '../../services/requests';
import { C, STATUSES, common } from '../../theme';
import { isFinal } from '../../data/stageRules';

const TYPES = ['All types', 'New ID', 'Replacement'];
const STATUS_FILTERS = ['All', ...STATUSES, 'Rejected'];
const PAGE_SIZE = 10;

// initialStatus: set when the admin tapped a counter on the Dashboard
export default function AdminRequests({ initialStatus = 'All' }) {
  const load = useLoad(getAdminData, []);
  const wide = useWide();
  const [type, setType] = useState('All types');
  const [status, setStatus] = useState(STATUS_FILTERS.includes(initialStatus) ? initialStatus : 'All');
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(null);
  const [picked, setPicked] = useState(() => new Set()); // request numbers chosen for a batch update
  const [batchOpen, setBatchOpen] = useState(false);

  const students = load.data?.students || {};
  const needle = q.trim().toLowerCase();
  const list = (load.data?.requests || []).filter((r) => {
    if (type !== 'All types' && r.type !== type) return false;
    if (status !== 'All' && r.status !== status) return false;
    if (!needle) return true;
    return [students[r.studentNo]?.name, r.studentNo, r.requestNo].some((v) => (v || '').toLowerCase().includes(needle));
  });
  const paged = usePaged(list, PAGE_SIZE, `${type}|${status}|${needle}`);
  // keep the pop-up showing the freshest copy of the selected request
  const current = sel ? (load.data?.requests || []).find((r) => r.id === sel.id) || sel : null;
  // A final request (Claimed) cannot be changed, so it cannot be selected for a batch.
  const togglePick = (r) => !isFinal(r.status) && setPicked((p) => {
    const next = new Set(p);
    if (next.has(r.requestNo)) next.delete(r.requestNo); else next.add(r.requestNo);
    return next;
  });
  const pickedRows = (load.data?.requests || []).filter((r) => picked.has(r.requestNo) && !isFinal(r.status));

  return (
    <Page title="Requests" load={load} scrollKey={paged.page}>
      <TextInput style={[styles.search, wide && { maxWidth: 520 }]} placeholder="Search name, student no. or request no." placeholderTextColor="#9AA89F" value={q} onChangeText={setQ} />

      <View style={[styles.seg, wide && { width: 420, maxWidth: '100%' }]}>
        {TYPES.map((t) => (
          <TouchableOpacity key={t} style={[styles.segBtn, type === t && styles.segOn]} onPress={() => setType(t)}>
            <Text style={[styles.segTx, type === t && { color: C.ink }]}>{t}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 10 }} contentContainerStyle={{ gap: 8 }}>
        {STATUS_FILTERS.map((s) => (
          <TouchableOpacity key={s} style={[styles.chip, status === s && styles.chipOn]} onPress={() => setStatus(s)}>
            <Text style={[styles.chipTx, status === s && { color: '#fff' }]}>{s}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      <Text style={[common.mu, { marginTop: 12 }]}>{list.length} request{list.length === 1 ? '' : 's'} · tap one to manage it</Text>
      {picked.size > 0 ? (
        <View style={styles.bar}>
          <Text style={common.bold}>{picked.size} selected</Text>
          <View style={styles.barBtns}>
            <TouchableOpacity onPress={() => setPicked(new Set(paged.rows.filter((r) => !isFinal(r.status)).map((r) => r.requestNo)))}>
              <Text style={styles.link}>Select this page</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setPicked(new Set())}>
              <Text style={styles.link}>Clear</Text>
            </TouchableOpacity>
            <Btn title="Update selected" onPress={() => setBatchOpen(true)} style={{ paddingVertical: 9 }} />
          </View>
        </View>
      ) : null}
      <ReqList list={paged.rows} students={students} onPress={setSel} selected={picked} onToggle={togglePick} />
      <Pager {...paged} onChange={paged.setPage} />

      {batchOpen ? (
        <BatchModal
          requests={pickedRows}
          students={students}
          onClose={() => setBatchOpen(false)}
          onDone={() => { setBatchOpen(false); setPicked(new Set()); load.reload(); }}
        />
      ) : null}

      <ManageRequestModal
        request={current}
        student={current ? students[current.studentNo] : {}}
        onClose={() => setSel(null)}
        onSaved={() => { setSel(null); load.reload(); }}
      />
    </Page>
  );
}

const styles = StyleSheet.create({
  search: { backgroundColor: C.sf, borderWidth: 1, borderColor: C.ln, borderRadius: 12, paddingVertical: 11, paddingHorizontal: 13, fontSize: 14, color: C.ink, marginTop: 12 },
  seg: { flexDirection: 'row', backgroundColor: C.g1, borderRadius: 12, padding: 4, marginTop: 12 },
  segBtn: { flex: 1, paddingVertical: 9, borderRadius: 9, alignItems: 'center' },
  segOn: { backgroundColor: '#fff' },
  segTx: { fontWeight: '700', color: C.mu, fontSize: 13 },
  chip: { borderWidth: 1, borderColor: C.ln, backgroundColor: C.sf, borderRadius: 20, paddingVertical: 7, paddingHorizontal: 13 },
  chipOn: { backgroundColor: C.g9, borderColor: C.g9 },
  chipTx: { fontSize: 12, fontWeight: '700', color: C.ink },
  bar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10, backgroundColor: C.sf, borderWidth: 1, borderColor: C.gold, borderRadius: 12, padding: 12, marginTop: 10 },
  barBtns: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 },
  link: { fontSize: 13, fontWeight: '700', color: C.g7 },
});
