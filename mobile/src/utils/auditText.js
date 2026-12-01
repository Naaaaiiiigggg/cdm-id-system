import { fmtLong } from './suspension';

// Turns an audit log entry into something a person can read. No Firebase in this file.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const toDate = (v) => (v && v.toDate ? v.toDate() : v instanceof Date ? v : null);

export const CATEGORIES = ['All', 'Requests', 'Accounts', 'Registrar list'];
export const RANGES = [['All time', 'all'], ['Today', 'today'], ['7 days', 7], ['30 days', 30]];

const REGISTRAR_ACTIONS = ['create_registrar_student', 'update_registrar_student', 'delete_registrar_student', 'upload_photo', 'delete_photo'];

export function categoryOf(action = '') {
  if (action.startsWith('set_')) return 'Requests';
  if (action.startsWith('suspend') || action === 'reactivate') return 'Accounts';
  if (REGISTRAR_ACTIONS.includes(action)) return 'Registrar list';
  return 'Other';
}

// Adding a student always writes two entries in the same moment: "added" and "uploaded the photo".
// The photo entry says nothing new, so it is hidden when it belongs to an "added" entry.
// (Uploading a photo later, on its own, is still shown.)
export function withoutAutoPhoto(logs) {
  const creates = logs.filter((l) => l.action === 'create_registrar_student');
  if (!creates.length) return logs;
  return logs.filter((l) => {
    if (l.action !== 'upload_photo') return true;
    const t = toDate(l.createdAt)?.getTime();
    return !creates.some((c) => c.target === l.target && Math.abs((toDate(c.createdAt)?.getTime() ?? Infinity) - t) <= 5000);
  });
}

// "just now", "5 min ago", "3 hr ago", "2 days ago", then the date
export function ago(date, now = Date.now()) {
  if (!date) return '';
  const min = Math.floor((now - date.getTime()) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} hr ago`;
  const days = Math.floor(hr / 24);
  if (days < 7) return `${days} day${days === 1 ? '' : 's'} ago`;
  return `${String(date.getDate()).padStart(2, '0')} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

// "03 Dec 2026, 4:25 PM"
export function exactTime(date) {
  if (!date) return '';
  const h = date.getHours();
  const m = String(date.getMinutes()).padStart(2, '0');
  return `${String(date.getDate()).padStart(2, '0')} ${MONTHS[date.getMonth()]} ${date.getFullYear()}, ${h % 12 || 12}:${m} ${h >= 12 ? 'PM' : 'AM'}`;
}

// range: 'all' | 'today' | a number of days
export function inRange(date, range, now = new Date()) {
  if (range === 'all') return true;
  if (!date) return false;
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (range === 'today') return date >= startOfToday;
  return date >= new Date(startOfToday.getTime() - (range - 1) * 86400000);
}

// log: { action, target, detail?, ... }
// ctx: { students: { '24-66298': account }, requests: { 'CDM-...': request } }  (what still exists today)
// Returns { category, icon, tone, title, lines, change, open }
//   tone   'blue' | 'red' | 'green' | 'amber' | 'grey' (the screen picks the colors)
//   change { from, to } for a status change (drawn as two status pills), or null
//   open   { type: 'request' | 'student', id } when the thing still exists, otherwise null
export function describe(log, ctx = {}) {
  const { students = {}, requests = {} } = ctx;
  const d = log.detail || {};
  const action = log.action || '';
  const target = log.target || '';
  const category = categoryOf(action);

  const isRequest = category === 'Requests';
  const studentNo = isRequest ? (requests[target]?.studentNo || '') : target;
  const name = students[studentNo]?.name || d.name || '';
  const student = name ? `${name} (${studentNo})` : studentNo;
  const request = `request ${target}${name ? ` of ${name}` : ''}`;

  const out = { category, icon: 'help-circle', tone: 'grey', title: action || 'Unknown action', lines: [], change: null, open: null };
  if (isRequest && requests[target]) out.open = { type: 'request', id: target };
  if (!isRequest && students[studentNo] && action !== 'delete_registrar_student') out.open = { type: 'student', id: studentNo };

  if (action.startsWith('set_status:')) {
    const to = action.slice('set_status:'.length) || d.to || '';
    const from = d.from || '';
    out.tone = to === 'Rejected' ? 'red' : 'blue';
    out.icon = to === 'Rejected' ? 'x-circle' : 'arrow-right-circle';
    if (to === 'Rejected') out.title = `Rejected ${request}`;
    else if (from === 'Rejected') out.title = `Reopened ${request}`;
    else out.title = from ? `Moved ${request}` : `Set ${request} to ${to}`;
    if (from) out.change = { from, to };
  } else if (action === 'set_pickup') {
    Object.assign(out, { icon: 'calendar', tone: 'blue', title: `Updated the pickup details of ${request}` });
  } else if (action === 'set_note') {
    Object.assign(out, { icon: 'message-square', tone: 'blue', title: `Left a note on ${request}` });
  } else if (action === 'suspend:permanent' || action === 'suspend:temporary') {
    const until = toDate(d.until);
    out.icon = 'slash';
    out.tone = 'red';
    out.title = action === 'suspend:permanent'
      ? `Suspended ${student} permanently`
      : `Suspended ${student}${until ? ` until ${fmtLong(until)}` : ' temporarily'}`;
    if (d.reason) out.lines.push(`Reason: ${d.reason}`);
  } else if (action === 'reactivate') {
    Object.assign(out, { icon: 'check-circle', tone: 'green', title: `Reactivated the account of ${student}` });
  } else if (action === 'create_registrar_student') {
    Object.assign(out, { icon: 'user-plus', tone: 'amber', title: `Added ${student} to the Registrar list` });
  } else if (action === 'update_registrar_student') {
    Object.assign(out, { icon: 'edit-2', tone: 'amber', title: `Edited the Registrar record of ${student}` });
  } else if (action === 'delete_registrar_student') {
    Object.assign(out, { icon: 'user-x', tone: 'red', title: `Deleted ${student} from the Registrar list` });
  } else if (action === 'upload_photo') {
    Object.assign(out, { icon: 'camera', tone: 'amber', title: `Uploaded the photo of ${student}` });
  } else if (action === 'delete_photo') {
    Object.assign(out, { icon: 'trash-2', tone: 'amber', title: `Removed the photo of ${student}` });
  } else if (target) {
    out.lines.push(`Target: ${target}`);
  }
  return out;
}
