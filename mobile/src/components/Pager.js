import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import { useWide } from '../utils/wide';
import { C, common } from '../theme';

// Page numbers to show: the first, the last and the ones around the current page, e.g. 1 … 4 5 6 … 20
function numbers(page, pages) {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const out = [1];
  const from = Math.max(2, page - 1);
  const to = Math.min(pages - 1, page + 1);
  if (from > 2) out.push('gap-l');
  for (let i = from; i <= to; i += 1) out.push(i);
  if (to < pages - 1) out.push('gap-r');
  out.push(pages);
  return out;
}

function Arrow({ dir, disabled, onPress }) {
  return (
    <TouchableOpacity
      style={[styles.box, disabled && { opacity: 0.35 }]}
      disabled={disabled}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={dir === 'left' ? 'Previous page' : 'Next page'}
    >
      <Feather name={dir === 'left' ? 'chevron-left' : 'chevron-right'} size={18} color={C.ink} />
    </TouchableOpacity>
  );
}

// Page controls for a list. Pair it with usePaged(): <Pager {...paged} onChange={paged.setPage} />
// Shows nothing when everything fits on one page.
export default function Pager({ page, pages, total, size, onChange }) {
  const wide = useWide();
  if (total <= size) return null;
  const from = (page - 1) * size + 1;
  const to = Math.min(page * size, total);
  return (
    <View style={[styles.wrap, wide && { flexDirection: 'row', justifyContent: 'space-between' }]}>
      <Text style={[common.mu, { fontSize: 12 }]}>Showing {from}–{to} of {total}</Text>
      <View style={styles.row}>
        <Arrow dir="left" disabled={page <= 1} onPress={() => onChange(page - 1)} />
        {wide ? (
          numbers(page, pages).map((n) => (typeof n === 'string' ? (
            <Text key={n} style={styles.gap}>…</Text>
          ) : (
            <TouchableOpacity
              key={n}
              style={[styles.box, n === page && styles.boxOn]}
              onPress={() => onChange(n)}
              accessibilityRole="button"
              accessibilityLabel={`Page ${n}`}
            >
              <Text style={[styles.num, n === page && { color: '#fff' }]}>{n}</Text>
            </TouchableOpacity>
          )))
        ) : (
          <Text style={styles.of}>Page {page} of {pages}</Text>
        )}
        <Arrow dir="right" disabled={page >= pages} onPress={() => onChange(page + 1)} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: 10, marginTop: 14, marginBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  box: { minWidth: 36, height: 36, paddingHorizontal: 8, borderRadius: 10, borderWidth: 1, borderColor: C.ln, backgroundColor: C.sf, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: C.g9, borderColor: C.g9 },
  num: { fontSize: 13, fontWeight: '700', color: C.ink },
  gap: { color: C.mu, paddingHorizontal: 2 },
  of: { fontSize: 13, fontWeight: '700', color: C.ink, paddingHorizontal: 10 },
});
