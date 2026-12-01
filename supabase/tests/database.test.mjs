import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

test('PostgreSQL schema, RLS, role boundaries, timestamps, and corrections',async()=>{
  const db=new PGlite();
  const admin='11111111-1111-4111-8111-111111111111',a='22222222-2222-4222-8222-222222222222',b='33333333-3333-4333-8333-333333333333',unverified='44444444-4444-4444-8444-444444444444',stranger='55555555-5555-4555-8555-555555555555';
  try{
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls; create schema auth;
      create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema auth,public to anon,authenticated;
      grant execute on function auth.uid() to anon,authenticated;`);
    const schema=await fs.readFile(new URL('../schema.sql',import.meta.url),'utf8');
    await db.exec(schema);await db.exec(schema);
    for(const [headers,expected] of [
      ['',null],
      ['{}',null],
      ['{"x-forwarded-for":" 203.0.113.9, 10.0.0.1"}','203.0.113.9'],
      ['{"cf-connecting-ip":"2001:db8::42","x-forwarded-for":"198.51.100.99"}','2001:db8::42'],
      ['{"x-forwarded-for":"2001:db8:1::7, 10.0.0.1"}','2001:db8:1::7'],
      ['{"x-forwarded-for":"not-an-ip"}',null],
      ['{"cf-connecting-ip":"203.0.113.8/24"}',null],
      ['malformed-json',null]
    ]){
      await db.query("select set_config('request.headers',$1,false)",[headers]);
      assert.equal((await db.query('select host(lab_private.lab_request_ip()) as ip')).rows[0].ip,expected);
    }
    await db.query(`insert into auth.users values($1,'admin@example.com',now()),($2,'a@example.com',now()),($3,'b@example.com',now()),($4,'unverified@example.com',null),($5,'outsider@example.com',now())`,[admin,a,b,unverified,stranger]);
    await db.query('insert into public.lab_admins(user_id) values($1)',[admin]);
    const asUser=async(id,role='authenticated')=>{await db.exec('reset role');await db.query(`select set_config('request.jwt.claim.sub',$1,false)`,[id||'']);await db.exec(`set role ${role}`);};
    const rpc=async(name,params=[])=>db.query(`select public.${name}(${params.map((_,i)=>'$'+(i+1)).join(',')}) as result`,params);
    await asUser(admin);
    const m1=(await rpc('lab_save_member',[null,'001','Student A',' A@example.com ','MS','Test',true])).rows[0].result;
    const m2=(await rpc('lab_save_member',[null,'002','Student B','b@example.com','PhD','Test',true])).rows[0].result;
    await rpc('lab_save_member',[null,'003','Unverified Student','unverified@example.com','MS','Test',true]);
    assert.equal(m1.email,'a@example.com');
    await assert.rejects(rpc('lab_save_member',[null,'001','Duplicate','duplicate@example.com','','',true]),/already registered/);
    const day=(await db.query(`select (now() at time zone 'Asia/Riyadh')::date::text as day`)).rows[0].day;
    await asUser(null,'anon');
    await assert.rejects(rpc('lab_get_data',[day,day]),/permission denied/);
    await assert.rejects(db.query('select * from public.lab_members'),/permission denied/);
    await asUser(stranger);
    await assert.rejects(rpc('lab_get_data',[day,day]),/not on the lab roster/);
    await assert.rejects(rpc('lab_save_member',[null,'evil','Self enrollment','outsider@example.com','','',true]),/Supervisor access/);
    assert.equal((await db.query('select * from public.lab_members')).rows.length,0);
    await asUser(unverified);
    await assert.rejects(rpc('lab_check_in',['Test']),/activated student/);
    await asUser(a);
    assert.equal((await db.query('select * from public.lab_members')).rows.length,1);
    await assert.rejects(db.query('insert into public.lab_admins(user_id) values($1)',[a]),/permission denied/);
    await assert.rejects(db.query(`insert into public.lab_sessions(member_id,lab_date) values($1,current_date)`,[m1.id]),/permission denied/);
    await assert.rejects(db.query('select lab_private.lab_request_ip()'),/permission denied/);
    await db.query("select set_config('request.headers',$1,false)",[JSON.stringify({'x-forwarded-for':'203.0.113.9, 10.0.0.1'})]);
    await assert.rejects(rpc('lab_check_in'),/Describe what you are working on/);
    for(const note of [null,'',' ','   ','\t\r\n',' \t\n ']){
      await assert.rejects(rpc('lab_check_in',[note]),/Describe what you are working on/);
    }
    assert.equal((await db.query('select count(*)::int as total from public.lab_sessions')).rows[0].total,0);
    await assert.rejects(rpc('lab_check_in',['a'.repeat(1001)]),/at most 1000/);
    const [one,two]=await Promise.allSettled([rpc('lab_check_in',[' Working on experiments ']),rpc('lab_check_in',[' Working on experiments '])]);
    assert.equal([one,two].filter(x=>x.status==='fulfilled').length,1);
    assert.match([one,two].find(x=>x.status==='rejected').reason.message,/already have an open visit/);
    const current=(await db.query('select * from public.lab_sessions')).rows[0];
    assert.equal(current.note,'Working on experiments');
    assert.equal(current.check_in_ip,'203.0.113.9');assert.equal(current.check_out_ip,null);
    assert.ok(Math.abs(Date.now()-Date.parse(current.check_in))<10000);
    assert.equal(current.lab_date instanceof Date?current.lab_date.toISOString().slice(0,10):current.lab_date,day);
    await assert.rejects(rpc('lab_correct_session',[current.id,current.check_in,new Date().toISOString(),'Forged correction']),/Supervisor access/);
    await asUser(b);
    assert.equal((await db.query('select * from public.lab_sessions')).rows.length,0);
    await assert.rejects(rpc('lab_check_out'),/do not have an open visit/);
    const dataB=(await rpc('lab_get_data',[day,day])).rows[0].result;
    assert.equal(dataB.members.length,1);assert.equal(dataB.sessions.length,0);assert.equal(dataB.audit.length,0);
    await asUser(a);
    await db.query("select set_config('request.headers',$1,false)",[JSON.stringify({'cf-connecting-ip':'2001:db8::42','x-forwarded-for':'198.51.100.99'})]);
    const closed=(await rpc('lab_check_out')).rows[0].result;assert.ok(closed.check_out);
    assert.equal(closed.check_in_ip,'203.0.113.9');assert.equal(closed.check_out_ip,'2001:db8::42');
    await assert.rejects(db.query("update public.lab_sessions set check_in_ip='198.51.100.1' where id=$1",[closed.id]),/permission denied/);
    await asUser(admin);
    const correctedIP=(await rpc('lab_correct_session',[closed.id,closed.check_in,closed.check_out,'Verify original request addresses are retained'])).rows[0].result;
    assert.equal(correctedIP.check_in_ip,closed.check_in_ip);assert.equal(correctedIP.check_out_ip,closed.check_out_ip);
    await db.query("select set_config('request.headers','',false)");
    await asUser(a);
    await assert.rejects(rpc('lab_check_out'),/do not have an open visit/);
    await db.exec('reset role');
    const stale=(await db.query(`insert into public.lab_sessions(member_id,check_in,lab_date) values($1,now()-interval '2 days',(now() at time zone 'Asia/Riyadh')::date-2) returning *`,[m1.id])).rows[0];
    await asUser(a);await assert.rejects(rpc('lab_check_out'),/more than 24 hours/);
    await asUser(admin);
    const corrected=(await rpc('lab_correct_session',[stale.id,stale.check_in,new Date(Date.parse(stale.check_in)+2*3600000).toISOString(),'Forgotten checkout corrected'])).rows[0].result;
    assert.ok(corrected.check_out);
    const audit=(await db.query(`select * from public.lab_audit where session_id=$1`,[stale.id])).rows;
    assert.equal(audit.length,1);assert.equal(audit[0].before_data.check_out,null);assert.ok(audit[0].after_data.check_out);
    await assert.rejects(rpc('lab_correct_session',[stale.id,stale.check_in,corrected.check_out,'No']),/5 to 1000/);
    await assert.rejects(rpc('lab_correct_session',[stale.id,new Date(Date.now()+3600000).toISOString(),null,'Future timestamp test']),/cannot be in the future/);
    await assert.rejects(rpc('lab_correct_session',[stale.id,current.check_in,null,'Overlapping visit test']),/overlap/);
    await rpc('lab_save_member',[m1.id,'001','Student A','a@example.com','MS','Test',false]);
    await asUser(a);await assert.rejects(rpc('lab_check_in',['Inactive']),/inactive/);
    await assert.rejects(db.query('update public.lab_sessions set check_out=now() where id=$1',[stale.id]),/permission denied/);
    await asUser(admin);
    assert.equal((await rpc('lab_get_data',[day,day])).rows[0].result.members.length,3);
    assert.equal(m2.student_id,'002');
    const m3=(await rpc('lab_save_member',[null,'004','Activation Student','activation@example.com','MS','Test',true])).rows[0].result;
    const hash='a'.repeat(64);
    await asUser(b);
    await assert.rejects(rpc('lab_issue_activation',[m3.id,hash]),/Supervisor access/);
    await assert.rejects(db.query('select * from lab_private.activation_codes'),/permission denied/);
    await assert.rejects(rpc('lab_consume_activation',['activation@example.com',hash]),/permission denied/);
    await asUser(admin);
    const invitation=(await rpc('lab_issue_activation',[m3.id,hash])).rows[0].result;
    assert.equal(invitation.email,'activation@example.com');
    await asUser(null,'service_role');
    await assert.rejects(rpc('lab_consume_activation',['wrong@example.com',hash]),/Invalid or expired/);
    const consumed=(await rpc('lab_consume_activation',['activation@example.com',hash])).rows[0].result;
    assert.equal(consumed.id,invitation.id);
    await assert.rejects(rpc('lab_consume_activation',['activation@example.com',hash]),/Invalid or expired/);
    await rpc('lab_release_activation',[invitation.id,hash]);
    await rpc('lab_consume_activation',['activation@example.com',hash]);
    await db.exec('reset role');
    const activated='77777777-7777-4777-8777-777777777777';
    await db.query("insert into auth.users values($1,'activation@example.com',now())",[activated]);
    await asUser(null,'service_role');
    await rpc('lab_complete_activation',[invitation.id,hash,activated]);
    await rpc('lab_release_activation',[invitation.id,hash]);
    await assert.rejects(rpc('lab_consume_activation',['activation@example.com',hash]),/Invalid or expired/);
    await asUser(activated);
    assert.equal((await rpc('lab_get_data',[day,day])).rows[0].result.members.length,1);
    await db.exec('reset role');
    const owner='88888888-8888-4888-8888-888888888888';
    await db.query("insert into auth.users values($1,'fakhri.khan@kfupm.edu.sa',null)",[owner]);
    await asUser(owner);assert.equal((await rpc('lab_is_admin')).rows[0].result,false);
    await db.exec('reset role');await db.query('update auth.users set email_confirmed_at=now() where id=$1',[owner]);
    await asUser(owner);assert.equal((await rpc('lab_is_admin')).rows[0].result,true);
  }finally{await db.close();}
});
