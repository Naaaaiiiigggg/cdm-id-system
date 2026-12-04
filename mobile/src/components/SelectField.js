import { useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Modal, Platform, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import PopupZoom from './PopupZoom';
import { C } from '../theme';

// A dropdown with a search box. Tap the field, type to filter, tap a choice.
// options: [{ code, name }]. value: the chosen option or null. disabled: greyed out until the step before is chosen.
export default function SelectField({ label, placeholder, options, value, onSelect, disabled, loading }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? options.filter((o) => o.name.toLowerCase().includes(t)) : options;
  }, [q, options]);
  const close = () => { setOpen(false); setQ(''); };

  return (
    <View>
      <Text style={styles.lbl}>{label}</Text>
      <TouchableOpacity
        style={[styles.fld, disabled && { opacity: 0.5 }]}
        disabled={disabled || loading}
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={label}
      >
        <Text style={[styles.val, !value && { color: '#9AA89F' }]} numberOfLines={1}>{value ? value.name : placeholder}</Text>
        {loading ? <ActivityIndicator size="small" color={C.g7} /> : <Feather name="chevron-down" size={18} color={C.g7} />}
      </TouchableOpacity>

      <Modal visible={open} transparent animationType="fade" onRequestClose={close}>
        <PopupZoom>
        <KeyboardAvoidingView style={styles.back} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={styles.sheet}>
            <View style={styles.head}>
              <Text style={styles.title}>{label}</Text>
              <TouchableOpacity onPress={close} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}><Feather name="x" size={20} color={C.ink} /></TouchableOpacity>
            </View>
            <TextInput
              style={styles.search} value={q} onChangeText={setQ} placeholder="Search…" placeholderTextColor="#9AA89F"
              autoCapitalize="none" autoCorrect={false} autoFocus={Platform.OS === 'web'}
            />
            <FlatList
              data={shown}
              keyExtractor={(o) => String(o.code)}
              keyboardShouldPersistTaps="handled"
              initialNumToRender={30}
              ListEmptyComponent={<Text style={styles.empty}>No match. Check the spelling.</Text>}
              renderItem={({ item }) => (
                <TouchableOpacity style={styles.row} onPress={() => { onSelect(item); close(); }}>
                  <Text style={[styles.rowTx, value && value.code === item.code && { fontWeight: '800', color: C.g7 }]}>{item.name}</Text>
                </TouchableOpacity>
              )}
            />
          </View>
        </KeyboardAvoidingView>
        </PopupZoom>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  lbl: { fontSize: 12, fontWeight: '700', color: C.g7, marginTop: 13, marginBottom: 5 },
  fld: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, borderWidth: 1, borderColor: C.ln, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 13, backgroundColor: C.sf },
  val: { flex: 1, fontSize: 14, color: C.ink },
  back: { flex: 1, backgroundColor: 'rgba(14,59,42,0.45)', justifyContent: 'center', padding: 18 },
  sheet: { backgroundColor: C.sf, borderRadius: 16, padding: 14, maxHeight: '80%', width: '100%', maxWidth: 480, alignSelf: 'center' },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  title: { fontSize: 15, fontWeight: '800', color: C.ink },
  search: { borderWidth: 1, borderColor: C.ln, borderRadius: 10, paddingVertical: 10, paddingHorizontal: 12, fontSize: 14, color: C.ink, backgroundColor: C.bg, marginBottom: 6 },
  row: { paddingVertical: 12, paddingHorizontal: 4, borderBottomWidth: 1, borderBottomColor: C.ln },
  rowTx: { fontSize: 14, color: C.ink },
  empty: { color: C.mu, textAlign: 'center', paddingVertical: 18, fontSize: 13 },
});
