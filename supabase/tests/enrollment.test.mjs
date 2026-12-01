import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {createEnrollmentHandler} from '../functions/lab-enrollment/enrollment.mjs';

const email='student@example.com',code='a'.repeat(48),member='11111111-1111-4111-8111-111111111111';
const makeRequest=(body,extra={})=>new Request('https://project.invalid/functions/v1/lab-enrollment',{method:'POST',headers:{'Content-Type':'application/json',origin:'https://fakhri.online',...extra},body:JSON.stringify(body)});
const config={url:'https://project.invalid',serverKey:'server-test-key',anonKey:'public-test-key',cryptoImpl:webcrypto};
test('Enrollment requires trusted origins and private activation proof',async()=>{
  let calls=0;const handler=createEnrollmentHandler({...config,fetcher:async()=>{calls++;throw new Error('Unexpected request');}});
  assert.equal((await handler(makeRequest({action:'issue',member_id:member}))).status,401);
  assert.equal((await handler(makeRequest({action:'activate',email,code:'short',password:'example-password'}))).status,400);
  assert.equal((await handler(makeRequest({action:'activate',email,code,password:'short'}))).status,400);
  assert.equal((await handler(makeRequest({action:'activate',email,code,password:'example-password'},{origin:'https://untrusted.invalid'}))).status,403);
  assert.equal(calls,0);
});
test('An invalid or reused code cannot create an auth account',async()=>{
  const calls=[];const handler=createEnrollmentHandler({...config,fetcher:async(url,options)=>{calls.push(url);return new Response(JSON.stringify({message:'Invalid or expired activation code.'}),{status:400});}});
  const response=await handler(makeRequest({action:'activate',email,code,password:'example-password'}));
  assert.equal(response.status,403);assert.equal(calls.length,1);assert.match(calls[0],/lab_consume_activation$/);
});
test('A valid invitation creates only its registered account and records completion',async()=>{
  const calls=[];const handler=createEnrollmentHandler({...config,fetcher:async(url,options)=>{
    calls.push({url,options,body:options.body?JSON.parse(options.body):null});
    if(url.endsWith('lab_consume_activation'))return Response.json({id:member,email,existing_user_id:null});
    if(url.endsWith('/admin/users'))return Response.json({id:'new-account'});
    if(url.endsWith('lab_complete_activation'))return Response.json(null);
    throw new Error('Unexpected request');
  }});
  const response=await handler(makeRequest({action:'activate',email,code,password:'example-password'}));
  assert.equal(response.status,200);assert.equal(calls.length,3);
  assert.equal(calls[1].body.email,email);assert.equal(calls[1].body.email_confirm,true);
  assert.equal(calls[0].body.p_code_hash.length,64);assert.ok(!JSON.stringify(calls[0]).includes(code));
  const result=JSON.stringify(await response.json());assert.ok(!result.includes('server-test-key'));assert.ok(!result.includes('example-password'));
});
test('Supervisor code issuance validates the JWT and uses the same user for its database RPC',async()=>{
  const calls=[];const handler=createEnrollmentHandler({...config,fetcher:async(url,options)=>{
    calls.push({url,options});
    if(url.endsWith('/auth/v1/user'))return Response.json({id:'supervisor'});
    return Response.json({email,expires_at:'2026-12-08T00:00:00Z'});
  }});
  const response=await handler(makeRequest({action:'issue',member_id:member},{Authorization:'Bearer supervisor-test-token'}));
  assert.equal(response.status,200);const value=await response.json();assert.match(value.code,/^[a-f0-9]{48}$/);
  assert.ok(calls.every(x=>x.options.headers.Authorization==='Bearer supervisor-test-token'));
  assert.ok(calls.every(x=>x.options.headers.apikey==='public-test-key'));
});
