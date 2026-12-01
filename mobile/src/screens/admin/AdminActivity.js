import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import Page from '../../components/Page';
import Card from '../../components/Card';
import Pill from '../../components/Pill';
import Btn from '../../components/Btn';
import Pager from '../../components/Pager';
import ManageRequestModal from '../../components/ManageRequestModal';
import AccountModal from '../../components/AccountModal';
import useLoad from '../../utils/useLoad';
import usePaged from '../../utils/usePaged';
import { getActivity, getLogs } from '../../services/audit';
import { friendly } from '../../services/errors';
import { CATEGORIES, RANGES, ago, describe, exactTime, inRange, withoutAutoPhoto } from '../../utils/auditText';
import { C, PILL, common } from '../../theme';

const PAGE_SIZE = 10;
const TONES = {
  blue: ['#E1E8F7', '#2B4C9B'], red: ['#FDECEA', '#B42318'], green: ['#DDF1E6', '#1F7A4D'],
  amber: ['#FBF0D5', '#B7791F'], grey: ['#E8ECF0', '#44505C'],
};
const toDate = (ts) => (ts && ts.toDate ? ts.toDate() : null);

// A status shown as a coloured pill (plain text if it is not a known status)
const Status = ({ s }) => (PILL[s] ? <Pill s={s} /> : <Text style={common.mu}>{s}</Text>);

export default function AdminActivity() {
  const load = useLoad(getActivity, []);
  const [older, setOlder] = useState({ logs: [], cursor: null, more: null }); // pages loaded with "Load older"
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreErr, setMoreErr] = useState('');
  const [category, setCategory] = useState('All');
  const [range, setRange] = useState('all');
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(null); // { type: 'request' | 'student', id }

  const data = load.data;
  const cursor = older.cursor || data?.cursor || null;
  const more = older.more ?? data?.more ?? false;

  // Name and open lookups for the entries (what still exists today)
  const ctx = useMemo(() => ({
    students: Object.fromEntries((data?.accounts || []).map((a) => [a.studentNo, a])),
    requests: Object.fromEntries((data?.requests || []).map((r) => [r.requestNo || r.id, r])),
  }), [data]);

  const entries = useMemo(
    () => withoutAutoPhoto([...(data?.logs || []), ...older.logs]).map((log) => ({ log, view: describe(log, ctx), date: toDate(log.createdAt) })),
    [data, older.logs, ctx],
  );

  const needle = q.trim().toLowerCase();
  const list = entries.filter(({ log, view, date }) => {
    if (category !== 'All' && view.category !== category) return false;
    if (!inRange(date, range)) return false;
    if (!needle) return true;
    return [log.target, log.byEmail, view.title, ...view.lines].some((v) => (v || '').toLowerCase().includes(needle));
  });
  const paged = usePaged(list, PAGE_SIZE, `${category}|${range}|${needle}`);

  const reloadAll = () => {
    setOlder({ logs: [], cursor: null, more: null });
    setMoreErr('');
    load.reload();
  };
  const loadOlder = async () => {
    if (!cursor || loadingMore) return;
    setLoadingMore(true);
    setMoreErr('');
    try {
      const next = await getLogs(cursor);
      setOlder((o) => ({ logs: [...o.logs, ...next.logs], cursor: next.cursor || o.cursor, more: next.more }));
    } catch (e) {
      setMoreErr(friendly(e));
    }
    setLoadingMore(false);
  };

  const reqSel = sel?.type === 'request' ? ctx.requests[sel.id] || null : null;
  const acctSel = sel?.type === 'student' ? ctx.students[sel.id] || null : null;
  const total = entries.length;

  return (
    <Page title="Activity log" load={{ ...load, reload: reloadAll }} scrollKey={paged.page}>
      <Text style={[common.mu, { marginTop: 4 }]}>Everything the Registrar changed, newest first. Entries can't be edited or deleted.</Text>
      <TextInput
        style={styles.search} placeholder="Search student no., request no., name or email"
        placeholderTextColor="#9AA89F" value={q} onChangeText={setQ}
      />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 10 }} contentContainerStyle={{ gap: 8 }}>
        {CATEGORIES.map((c) => (
          <TouchableOpacity key={c} style={[styles.chip, category === c && styles.chipOn]} onPress={() => setCategory(c)}>
            <Text style={[styles.chipTx, category === c && { color: '#fff' }]}>{c}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 8 }} contentContainerStyle={{ gap: 8 }}>
        {RANGES.map(([label, key]) => (
          <TouchableOpacity key={label} style={[styles.chip, range === key && styles.chipOn]} onPress={() => setRange(key)}>
            <Text style={[styles.chipTx, range === key && { color: '#fff' }]}>{label}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      <Text style={[common.mu, { marginTop: 12 }]}>
        {list.length} entr{list.length === 1 ? 'y' : 'ies'}{list.length !== total ? ` of ${total} loaded` : ''} · tap one to open it
      </Text>

      {list.length === 0 ? (
        <Card>
          <Text style={common.mu}>
            {total === 0 ? 'No activity yet. Changes made by the Registrar will show up here.' : 'No activity matches. Try another filter.'}
          </Text>
        </Card>
      ) : (
        <Card style={{ paddingVertical: 4, paddingHorizontal: 0 }}>
          {paged.rows.map(({ log, view, date }, i) => {
            const tone = TONES[view.tone] || TONES.grey;
            return (
              <Pressable
                key={log.id}
                disabled={!view.open}
                onPress={() => setSel(view.open)}
                style={({ pressed, hovered }) => [
                  common.listRow, { paddingHorizontal: 14, alignItems: 'flex-start' },
                  i === paged.rows.length - 1 && { borderBottomWidth: 0 },
                  (pressed || hovered) && view.open && { backgroundColor: C.g1 },
                ]}
              >
                <View style={[styles.icon, { backgroundColor: tone[0] }]}>
                  <Feather name={view.icon} size={16} color={tone[1]} />
                </View>
                <View style={{ flex: 1, gap: 5 }}>
                  <Text style={common.bold}>{view.title}</Text>
                  {view.change ? (
                    <View style={styles.change}>
                      <Status s={view.change.from} />
                      <Feather name="arrow-right" size={14} color={C.mu} />
                      <Status s={view.change.to} />
                    </View>
                  ) : null}
                  {view.lines.map((l) => <Text key={l} style={common.mu}>{l}</Text>)}
                  <Text style={styles.meta}>{ago(date)} · {exactTime(date)} · {log.byEmail}</Text>
                </View>
                {view.open ? <Feather name="chevron-right" size={18} color={C.mu} style={{ marginTop: 8 }} /> : null}
              </Pressable>
            );
          })}
        </Card>
      )}
      <Pager {...paged} onChange={paged.setPage} />

      {more ? (
        <>
          <Btn title={loadingMore ? 'Loading…' : 'Load older activity'} kind="ghost" onPress={loadOlder} disabled={loadingMore} />
          {moreErr ? <Text style={common.err}>{moreErr}</Text> : null}
          {(category !== 'All' || range !== 'all' || needle) ? (
            <Text style={[common.mu, { marginTop: 8, textAlign: 'center' }]}>Filters and search only look at the entries loaded so far.</Text>
          ) : null}
        </>
      ) : null}

      <ManageRequestModal
        request={reqSel}
        student={reqSel ? ctx.students[reqSel.studentNo] || {} : {}}
        onClose={() => setSel(null)}
        onSaved={() => { setSel(null); reloadAll(); }}
      />
      <AccountModal
        account={acctSel}
        onClose={() => setSel(null)}
        onChanged={() => { setSel(null); reloadAll(); }}
        onReload={reloadAll}
      />
    </Page>
  );
}

const styles = StyleSheet.create({
  search: { backgroundColor: C.sf, borderWidth: 1, borderColor: C.ln, borderRadius: 12, paddingVertical: 11, paddingHorizontal: 13, fontSize: 14, color: C.ink, marginTop: 12, maxWidth: 520 },
  chip: { borderWidth: 1, borderColor: C.ln, backgroundColor: C.sf, borderRadius: 20, paddingVertical: 7, paddingHorizontal: 13 },
  chipOn: { backgroundColor: C.g9, borderColor: C.g9 },
  chipTx: { fontSize: 12, fontWeight: '700', color: C.ink },
  icon: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  change: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  meta: { fontSize: 11, color: C.mu },
});
