import { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import Page from '../../components/Page';
import Card from '../../components/Card';
import ReqList from '../../components/ReqList';
import Pager from '../../components/Pager';
import ManageRequestModal from '../../components/ManageRequestModal';
import useLoad from '../../utils/useLoad';
import usePaged from '../../utils/usePaged';
import { useWide } from '../../utils/wide';
import { getAdminData } from '../../services/requests';
import { C, PILL, common } from '../../theme';

// The four counters: [status, icon]
const KPI = [['Submitted', 'send'], ['Under Review', 'search'], ['For Printing', 'printer'], ['Ready for Pickup', 'package']];

// onOpenRequests(status): App.js switches to the Requests tab with that status already selected
export default function AdminDashboard({ onOpenRequests }) {
  const load = useLoad(getAdminData, []);
  const wide = useWide();
  const [sel, setSel] = useState(null);
  const reqs = load.data?.requests || [];
  const count = (s) => reqs.filter((r) => r.status === s).length;
  const attention = reqs.filter((r) => r.status === 'Submitted' || r.status === 'Under Review');
  const paged = usePaged(attention, 5);

  return (
    <Page title="Dashboard" load={load} scrollKey={paged.page}>
      {/* Phone: two counters per row. Wide window or a phone on its side: all four in one row, same size. */}
      <View style={[styles.grid, wide && { flexWrap: 'nowrap' }]}>
        {KPI.map(([s, icon]) => (
          // Each counter opens the Requests tab showing only that status
          <Pressable
            key={s}
            onPress={() => onOpenRequests && onOpenRequests(s)}
            accessibilityRole="button"
            accessibilityLabel={`${count(s)} ${s}. Show these requests`}
            style={[styles.kpiWrap, wide && { flexBasis: 0, minWidth: 0 }, Platform.OS === 'web' && { cursor: 'pointer' }]}
          >
            {({ pressed, hovered }) => (
              <Card style={[styles.kpi, (pressed || hovered) && styles.kpiOn]}>
                <View style={styles.kpiRow}>
                  <View style={[styles.kpiIcon, { backgroundColor: PILL[s][0] }]}>
                    <Feather name={icon} size={17} color={PILL[s][1]} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.num}>{count(s)}</Text>
                    <Text style={[common.mu, { fontSize: 12 }]} numberOfLines={2}>{s}</Text>
                  </View>
                  <Feather name="chevron-right" size={18} color={hovered || pressed ? C.g7 : C.mu} />
                </View>
              </Card>
            )}
          </Pressable>
        ))}
      </View>
      <Text style={[common.h3, { marginTop: 18 }]}>Needs attention</Text>
      <ReqList list={paged.rows} students={load.data?.students || {}} onPress={setSel} />
      <Pager {...paged} onChange={paged.setPage} />
      <ManageRequestModal
        request={sel ? reqs.find((r) => r.id === sel.id) || sel : null}
        student={sel ? (load.data?.students || {})[sel.studentNo] : {}}
        onClose={() => setSel(null)}
        onSaved={() => { setSel(null); load.reload(); }}
      />
    </Page>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 4 },
  kpiWrap: { flexGrow: 1, flexBasis: '45%' },
  // fill the wrapper (so every counter in a row is as tall as the tallest) and never be shorter than minHeight,
  // whether a label like "Under Review" wraps to two lines or not
  kpi: { marginTop: 8, flex: 1, minHeight: 96, justifyContent: 'center' },
  kpiOn: { borderColor: C.g7, backgroundColor: C.g1 },
  kpiRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  kpiIcon: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  num: { fontSize: 28, fontWeight: '800', color: C.g9 },
});
