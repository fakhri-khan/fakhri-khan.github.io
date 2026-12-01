import test from 'node:test';
import assert from 'node:assert/strict';
import {dayKey,monthStart,shiftDay,completedHours,summarize,csvCell,csvText,escapeHtml,localToISO,toLocalInput} from '../../attendance/core.js';

test('Lab dates use Riyadh time at the UTC boundary',()=>{
  assert.equal(dayKey('2026-11-30T21:15:00Z'),'2026-12-01');
  assert.equal(monthStart('2026-12-14'),'2026-12-01');
  assert.equal(shiftDay('2026-12-01',-1),'2026-11-30');
});
test('Hours exclude open visits and include overnight visits',()=>{
  assert.equal(completedHours([{check_in:'2026-11-30T20:00Z',check_out:'2026-12-01T01:30Z'},{check_in:'2026-12-01T10:00Z',check_out:null}]),5.5);
});
test('Summaries count distinct days, repeat visits, and date boundaries',()=>{
  const sessions=[
    {member_id:'a',lab_date:'2026-12-01',check_in:'2026-12-01T06:00Z',check_out:'2026-12-01T08:00Z'},
    {member_id:'a',lab_date:'2026-12-01',check_in:'2026-12-01T09:00Z',check_out:null},
    {member_id:'a',lab_date:'2026-11-30',check_in:'2026-11-30T20:30Z',check_out:'2026-12-01T01:00Z'},
    {member_id:'b',lab_date:'2026-12-01',check_in:'2026-12-01T06:00Z',check_out:'2026-12-01T07:00Z'}
  ];
  const result=summarize([{id:'a'},{id:'b'},{id:'c'}],sessions,'2026-12-01','2026-12-31');
  assert.deepEqual(result.map(x=>[x.visits,x.days,x.hours,x.open]),[[2,1,2,1],[1,1,1,0],[0,0,0,0]]);
});
test('CSV escapes quotes, line breaks, and formula injection',()=>{
  assert.equal(csvCell('=HYPERLINK("x")'),'"\'=HYPERLINK(""x"")"');
  assert.equal(csvCell('  +cmd'),'"\'  +cmd"');
  assert.equal(csvCell('@SUM(A1)'),'"\'@SUM(A1)"');
  assert.equal(csvCell('a,"b"\nc'),'"a,""b""\nc"');
  assert.ok(csvText([['name','value']]).startsWith('\ufeff'));
  assert.equal(escapeHtml('<img onerror="x">'),'&lt;img onerror=&quot;x&quot;&gt;');
});
test('Local timestamps round-trip, including midnight and date crossings',()=>{
  for(const local of ['2026-12-01T00:00','2026-12-01T09:35','2026-12-31T23:59'])assert.equal(toLocalInput(localToISO(local)),local);
  assert.equal(localToISO('2026-12-01T00:00'),'2026-11-30T21:00:00.000Z');
  assert.equal(localToISO(''),null);
});
