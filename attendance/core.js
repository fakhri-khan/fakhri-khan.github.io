export function dayKey(value = new Date(), timeZone = 'Asia/Riyadh') {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(value));
  const p = Object.fromEntries(parts.map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
export function monthStart(day) { return day.slice(0, 7) + '-01'; }
export function shiftDay(day, days) { const d = new Date(day + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0,10); }
export function inRange(session, start, end) { return session.lab_date >= start && session.lab_date <= end; }
export function completedHours(sessions) {
  return sessions.reduce((total, s) => total + (s.check_out ? Math.max(0, Date.parse(s.check_out)-Date.parse(s.check_in))/3600000 : 0), 0);
}
export function summarize(members, sessions, start, end) {
  const filtered = sessions.filter(s => inRange(s, start, end));
  return members.map(member => {
    const visits = filtered.filter(s => s.member_id === member.id);
    return { ...member, visits: visits.length, days: new Set(visits.map(s => s.lab_date)).size, hours: completedHours(visits), open: visits.filter(s => !s.check_out).length };
  });
}
export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
export function csvCell(value) {
  let text = String(value ?? '');
  if (/^\s*[=+@-]/.test(text) || /^[\t\r\n]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}
export function csvText(rows) { return '\ufeff' + rows.map(row => row.map(csvCell).join(',')).join('\r\n'); }
export function toLocalInput(value, timeZone='Asia/Riyadh') {
  if (!value) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {timeZone, year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(value));
  const p=Object.fromEntries(parts.map(x=>[x.type,x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
export function localToISO(value, timeZone='Asia/Riyadh') {
  if (!value) return null;
  const guessed = Date.parse(value + ':00Z');
  if (!Number.isFinite(guessed)) throw new Error('Enter a valid date and time.');
  let utc = guessed;
  for (let i=0; i<3; i++) {
    const local = toLocalInput(new Date(utc), timeZone);
    const difference = guessed - Date.parse(local + ':00Z');
    if (!difference) return new Date(utc).toISOString();
    utc += difference;
  }
  if (toLocalInput(new Date(utc),timeZone)!==value) throw new Error('That local time does not exist in the lab timezone.');
  return new Date(utc).toISOString();
}
