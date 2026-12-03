// Philippine address lists (PSGC) from the free public API at psgc.gitlab.io/api.
// No key and no backend. The data is a 2022 copy, so the address form also keeps a typed fallback.
// Every list is remembered (in memory, and in the browser when possible) after the first load.
const BASE = 'https://psgc.gitlab.io/api';
const TIMEOUT_MS = 8000;
const NCR = { code: 'NCR', name: 'Metro Manila (NCR)' };
const NCR_REGION_CODE = '130000000';

const memory = {};
const store = () => { try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch (e) { return null; } };

async function getList(path) {
  if (memory[path]) return memory[path];
  const ls = store();
  try { const saved = ls && ls.getItem('psgc:' + path); if (saved) { memory[path] = JSON.parse(saved); return memory[path]; } } catch (e) { /* ignore */ }

  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = setTimeout(() => ctrl && ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(BASE + path, ctrl ? { signal: ctrl.signal } : undefined);
    if (!res.ok) throw new Error('PSGC ' + res.status);
    const data = await res.json();
    if (!Array.isArray(data) || !data.length) throw new Error('PSGC empty');
    const list = data.map((d) => ({ code: d.code, name: d.name })).sort((a, b) => a.name.localeCompare(b.name));
    memory[path] = list;
    try { ls && ls.setItem('psgc:' + path, JSON.stringify(list)); } catch (e) { /* storage full or blocked */ }
    return list;
  } finally {
    clearTimeout(timer);
  }
}

// Provinces, plus Metro Manila as its own choice (its districts are not provinces).
export async function getProvinces() {
  const list = await getList('/provinces/');
  return [NCR, ...list.filter((p) => p.code !== NCR.code)];
}

export const getCities = (province) =>
  province.code === NCR.code
    ? getList(`/regions/${NCR_REGION_CODE}/cities-municipalities/`)
    : getList(`/provinces/${province.code}/cities-municipalities/`);

export const getBarangays = (city) => getList(`/cities-municipalities/${city.code}/barangays/`);
