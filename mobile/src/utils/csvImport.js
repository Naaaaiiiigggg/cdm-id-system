// Reads a CSV file of students (Excel "CSV UTF-8" export) and checks every row.
// Pure functions: no Firebase and no screens in here.
import { PROGRAM_CODES, YEAR_LEVELS, cleanStudent, formatStudentNo, validateStudent } from './studentForm';

export const MAX_ROWS = 500;

export const COLUMNS = ['studentNo', 'name', 'program', 'yearLevel', 'birthdate', 'contact', 'email', 'address', 'guardian', 'guardianContact'];
const LABELS = {
  studentNo: 'Student number', name: 'Name', program: 'Program', yearLevel: 'Year level', birthdate: 'Birthdate',
  contact: 'Contact number', email: 'Personal email', address: 'Address', guardian: "Guardian's name", guardianContact: "Guardian's contact number",
};

// Header names that are accepted for each column (lower case, letters and digits only).
const ALIASES = {
  studentNo: ['studentno', 'studentnumber', 'studentid', 'idnumber', 'idno', 'id'],
  name: ['name', 'fullname', 'studentname'],
  program: ['program', 'programcode', 'course'],
  yearLevel: ['yearlevel', 'year', 'level'],
  birthdate: ['birthdate', 'birthday', 'dateofbirth', 'dob'],
  contact: ['contact', 'contactnumber', 'contactno', 'mobile', 'mobilenumber', 'phone', 'phonenumber'],
  email: ['email', 'personalemail', 'emailaddress'],
  address: ['address'],
  guardian: ['guardian', 'guardianname', 'parent', 'parentname'],
  guardianContact: ['guardiancontact', 'guardiancontactnumber', 'guardiancontactno', 'guardianphone', 'guardianmobile', 'parentcontact', 'parentcontactnumber', 'parentmobile', 'parentphone'],
};

export const TEMPLATE_CSV = [
  COLUMNS.join(','),
  '24-00001,"Dela Cruz, Juan A.",BSIT,1st Year,2006-03-15,09171234567,juan.delacruz@example.com,"12 Rizal St, Montalban, Rizal",Maria Dela Cruz,09181234567',
  '24-00002,"Santos, Maria B.",BSCPE,2nd Year,2005-11-02,09191234567,maria.santos@example.com,"45 Mabini Ave, Rodriguez, Rizal",Pedro Santos,09201234567',
].join('\r\n');

// ---------------- CSV text -> rows of cells ----------------
export function parseCsv(text) {
  const s = String(text).replace(/^\uFEFF/, '');
  const first = s.split(/\r?\n/, 1)[0] || '';
  const count = (ch) => first.split(ch).length - 1;
  const delim = [',', ';', '\t'].reduce((best, d) => (count(d) > count(best) ? d : best), ',');

  const rows = [];
  let row = [];
  let field = '';
  let inQ = false;
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (inQ) {
      if (c === '"') {
        if (s[i + 1] === '"') { field += '"'; i += 1; } else inQ = false;
      } else field += c;
    } else if (c === '"') inQ = true;
    else if (c === delim) { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i += 1;
      row.push(field); field = ''; rows.push(row); row = [];
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim() !== ''));
}

// ---------------- tidy up the values Excel tends to mangle ----------------
const pad = (n) => String(n).padStart(2, '0');

function realDate(y, m, d, raw) {
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return { error: `Birthdate "${raw}" is not a real date.` };
  return { value: `${y}-${pad(m)}-${pad(d)}` };
}

export function parseDate(raw) {
  const v = raw.trim();
  if (!v) return { error: 'Birthdate is empty.' };
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(v);
  if (m) return realDate(Number(m[1]), Number(m[2]), Number(m[3]), v);
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(v);
  if (m) {
    const a = Number(m[1]); const b = Number(m[2]); const y = Number(m[3]);
    if (a > 12 && b <= 12) return realDate(y, b, a, v);   // day/month/year
    if (b > 12 && a <= 12) return realDate(y, a, b, v);   // month/day/year
    if (a === b) return realDate(y, a, b, v);
    return { error: `Birthdate "${v}" could be day/month or month/day. Write it as YYYY-MM-DD.` };
  }
  return { error: `Birthdate "${v}" is not a date. Write it as YYYY-MM-DD.` };
}

// Excel drops the leading 0 of 09171234567; some lists use +63.
export function normalizePhone(raw) {
  const d = String(raw).replace(/\D/g, '');
  if (d.length === 10 && d.startsWith('9')) return `0${d}`;
  if (d.length === 12 && d.startsWith('63')) return `0${d.slice(2)}`;
  return d;
}

export function normalizeProgram(raw) {
  const t = raw.toLowerCase().replace(/\s+/g, '');
  return PROGRAM_CODES.find((c) => c.toLowerCase() === t) || raw.trim();
}

export function normalizeYear(raw) {
  const t = raw.toLowerCase().replace(/\b(year|yr|level)\b/g, '').replace(/[^a-z0-9]/g, '');
  const at = { 1: 0, '1st': 0, first: 0, 2: 1, '2nd': 1, second: 1, 3: 2, '3rd': 2, third: 2, 4: 3, '4th': 3, fourth: 3 }[t];
  return at !== undefined && YEAR_LEVELS[at] ? YEAR_LEVELS[at] : raw.trim();
}

const key = (h) => String(h).toLowerCase().replace(/[^a-z0-9]/g, '');

// ---------------- the whole file ----------------
// existing: a Set of student numbers that are already on the Registrar list.
// Returns { error } for a file that cannot be used, or { rows } where every row is
// { line, studentNo, name, data, status: 'new' | 'exists' | 'dup' | 'error', problem }.
export function readStudents(text, existing = new Set()) {
  const cells = parseCsv(text);
  if (cells.length < 2) return { error: 'The file has no student rows. The first row must be the column names.', rows: [] };
  if (cells.length - 1 > MAX_ROWS) return { error: `The file has more than ${MAX_ROWS} students. Split it into smaller files.`, rows: [] };

  const header = cells[0].map(key);
  const col = {};
  COLUMNS.forEach((c) => { const i = header.findIndex((h) => ALIASES[c].includes(h)); if (i >= 0) col[c] = i; });
  const missing = COLUMNS.filter((c) => col[c] === undefined);
  if (missing.length) return { error: `Missing column(s): ${missing.map((c) => LABELS[c]).join(', ')}.`, rows: [] };

  const seen = new Set();
  const rows = cells.slice(1).map((r, i) => {
    const raw = {};
    COLUMNS.forEach((c) => { raw[c] = (r[col[c]] || '').trim(); });

    const f = {
      studentNo: formatStudentNo(raw.studentNo),
      name: raw.name,
      program: normalizeProgram(raw.program),
      yearLevel: normalizeYear(raw.yearLevel),
      birthdate: '',
      contact: normalizePhone(raw.contact),
      email: raw.email.trim().toLowerCase(),
      address: raw.address,
      guardian: raw.guardian,
      guardianContact: normalizePhone(raw.guardianContact),
    };

    let problem = '';
    const bd = parseDate(raw.birthdate);
    if (bd.error) problem = bd.error; else f.birthdate = bd.value;
    if (!problem && !/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(f.email)) problem = 'Personal email is missing or not valid.';
    if (!problem) {
      problem = validateStudent(f, true);
      if (problem.includes('program')) problem += ` You wrote "${raw.program}".`;
      if (problem.includes('year level')) problem += ` You wrote "${raw.yearLevel}".`;
    }

    let status = 'new';
    if (problem) status = 'error';
    else if (existing.has(f.studentNo)) status = 'exists';
    else if (seen.has(f.studentNo)) status = 'dup';
    if (status === 'new') seen.add(f.studentNo);

    return { line: i + 2, studentNo: f.studentNo || raw.studentNo, name: f.name, data: status === 'error' ? null : cleanStudent(f), status, problem };
  });
  return { rows };
}

// Rows -> CSV text (for downloading the list of problems)
export const toCsv = (table) => table.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n');
