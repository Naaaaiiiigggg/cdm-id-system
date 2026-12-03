import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Field from './Field';
import SelectField from './SelectField';
import { getBarangays, getCities, getProvinces } from '../services/psgc';
import { C, common } from '../theme';

// Address entry for the student form.
//  - Dropdowns: Province > City/Municipality > Barangay, plus a typed street.
//  - Saved as ONE string ("12 Rizal St, Brgy. San Jose, Montalban, Rizal"), so the database, rules, ID back and CSV import are unchanged.
//  - Fallback: if the lists cannot load (or the person chooses), the old single typed box is used.
//  - Editing an existing student shows the saved text with a "Change address" button.
// value / onChange: the address string ('' until the dropdown address is complete).
const brgyLabel = (n) => (/^(barangay|brgy)/i.test(n) ? n : `Brgy. ${n}`);

export default function AddressPicker({ value, onChange }) {
  const hadSaved = useRef(!!(value && value.trim())).current;
  const [mode, setMode] = useState(hadSaved ? 'saved' : 'pick'); // saved | pick | typed
  const [note, setNote] = useState('');
  const [provinces, setProvinces] = useState([]);
  const [cities, setCities] = useState([]);
  const [barangays, setBarangays] = useState([]);
  const [prov, setProv] = useState(null);
  const [city, setCity] = useState(null);
  const [brgy, setBrgy] = useState(null);
  const [street, setStreet] = useState('');
  const [loading, setLoading] = useState('');
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  const fallback = (why) => {
    // Keep whatever the person already typed as the start of the typed address.
    onChange(street.trim() && !value ? street.trim() : value || '');
    setNote(why || '');
    setMode('typed');
  };
  const failed = () => alive.current && fallback("Couldn't load the address list. Type the address instead.");

  const loadProvinces = () => {
    setLoading('prov');
    getProvinces().then((l) => { if (alive.current) { setProvinces(l); setLoading(''); } }).catch(failed);
  };
  useEffect(() => { if (mode === 'pick' && !provinces.length) loadProvinces(); }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps

  const compose = (s, p, c, b) => {
    if (!s.trim() || !p || !c || !b) return '';
    return [s.trim(), brgyLabel(b.name), c.name, p.name.replace(/ \(NCR\)$/, '')].join(', ');
  };

  const pickProv = (p) => {
    setProv(p); setCity(null); setBrgy(null); setCities([]); setBarangays([]); onChange('');
    setLoading('city');
    getCities(p).then((l) => { if (alive.current) { setCities(l); setLoading(''); } }).catch(failed);
  };
  const pickCity = (c) => {
    setCity(c); setBrgy(null); setBarangays([]); onChange('');
    setLoading('brgy');
    getBarangays(c).then((l) => { if (alive.current) { setBarangays(l); setLoading(''); } }).catch(failed);
  };
  const pickBrgy = (b) => { setBrgy(b); onChange(compose(street, prov, city, b)); };
  const typeStreet = (t) => { setStreet(t); onChange(compose(t, prov, city, brgy)); };

  if (mode === 'saved') {
    return (
      <View>
        <Text style={styles.lbl}>Address</Text>
        <View style={styles.saved}><Text style={styles.savedTx}>{value}</Text></View>
        <TouchableOpacity onPress={() => { onChange(''); setMode('pick'); }}>
          <Text style={styles.link}>Change address</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (mode === 'typed') {
    return (
      <View>
        <Field label="Address" placeholder="Street, barangay, city" value={value} onChangeText={onChange} autoCapitalize="sentences" maxLength={150} />
        {note ? <Text style={[common.mu, { marginTop: 6 }]}>{note}</Text> : null}
        <TouchableOpacity onPress={() => { setNote(''); setProvinces([]); onChange(''); setMode('pick'); }}>
          <Text style={styles.link}>Use the address list again</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View>
      <SelectField label="Province" placeholder="Choose a province" options={provinces} value={prov} onSelect={pickProv} loading={loading === 'prov'} disabled={!provinces.length} />
      <SelectField label="City / Municipality" placeholder={prov ? 'Choose a city or municipality' : 'Choose a province first'} options={cities} value={city} onSelect={pickCity} loading={loading === 'city'} disabled={!prov || !cities.length} />
      <SelectField label="Barangay" placeholder={city ? 'Choose a barangay' : 'Choose a city first'} options={barangays} value={brgy} onSelect={pickBrgy} loading={loading === 'brgy'} disabled={!city || !barangays.length} />
      <Field label="Street / house no." placeholder="e.g. 12 Rizal St." value={street} onChangeText={typeStreet} autoCapitalize="words" maxLength={70} />
      <TouchableOpacity onPress={() => fallback('')}>
        <Text style={styles.link}>Can't find it? Type the address instead</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  lbl: { fontSize: 12, fontWeight: '700', color: C.g7, marginTop: 13, marginBottom: 5 },
  saved: { borderWidth: 1, borderColor: C.ln, borderRadius: 12, padding: 13, backgroundColor: C.bg },
  savedTx: { fontSize: 14, color: C.ink },
  link: { color: C.g7, fontWeight: '700', marginTop: 10, fontSize: 13 },
});
