import test from 'node:test';
import assert from 'node:assert/strict';
import {LabAPI,offerPasswordSave} from '../../attendance/api.js';

const config={supabaseUrl:'https://attendance.example',supabasePublishableKey:'public-test-key',authRedirectUrl:'https://fakhri.online/basmir/'};
const email='student@example.com',password='test-password-for-memory-only';
function memoryStorage(){
  const values=new Map();
  return {getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,String(value)),removeItem:key=>values.delete(key),clear:()=>values.clear(),values};
}
function environment(t){
  const original=new Map(['localStorage','sessionStorage','fetch'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
  const local=memoryStorage(),tab=memoryStorage();
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:local});
  Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value:tab});
  t.after(()=>{for(const [k,d] of original){if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k];}});
  return {local,tab};
}
const token=(value='access-1',extra={})=>({access_token:value,refresh_token:'refresh-'+value,expires_in:3600,user:{id:'student-1',email},...extra});
const response=value=>new Response(JSON.stringify(value),{status:200,headers:{'Content-Type':'application/json'}});

test('Remember me restores the session after a new visit without storing passwords',async t=>{
  const {local,tab}=environment(t);
  globalThis.fetch=async(url,request)=>{
    assert.equal(JSON.parse(request.body).password,password);
    return response(token('access-1',{password,unexpected_data:{password}}));
  };
  const api=new LabAPI(config);
  await api.signIn(email,password,{remember:true});
  assert.equal(api.remember,true);
  assert.equal(tab.values.size,0);
  const saved=JSON.parse(local.getItem(api.storageKey));
  assert.equal(saved.access_token,'access-1');
  assert.equal(saved.password,undefined);assert.equal(saved.unexpected_data,undefined);
  assert.ok(!JSON.stringify([...local.values.values()]).includes(password));
  assert.deepEqual(JSON.parse(local.getItem(api.preferenceKey)),{remember:true,email});
  tab.clear();
  const restored=new LabAPI(config);
  assert.equal(restored.session.access_token,'access-1');assert.equal(restored.rememberedEmail,email);
  assert.equal(restored.remember,true);
});

test('Signing in without Remember me removes persistent storage and uses the current tab',async t=>{
  const {local,tab}=environment(t);
  let n=0;globalThis.fetch=async()=>response(token('access-'+(++n)));
  const api=new LabAPI(config);
  await api.signIn(email,password,{remember:true});
  await api.signIn(email,password);
  assert.equal(local.getItem(api.storageKey),null);assert.equal(local.getItem(api.preferenceKey),null);
  assert.equal(api.remember,false);assert.equal(api.rememberedEmail,'');
  assert.equal(JSON.parse(tab.getItem(api.storageKey)).access_token,'access-2');
  assert.equal(new LabAPI(config).session.access_token,'access-2');
  tab.clear();
  const nextVisit=new LabAPI(config);
  assert.equal(nextVisit.session,null);assert.equal(nextVisit.rememberedEmail,'');
});

test('Refreshing preserves the selected storage and sign-out clears tokens even when offline',async t=>{
  const {local,tab}=environment(t);
  const api=new LabAPI(config);
  api.save(token('expired',{expires_at:Date.now()/1000-60}),{remember:true,email});
  globalThis.fetch=async(url,request)=>{
    if(url.includes('grant_type=refresh_token')){
      assert.equal(JSON.parse(request.body).refresh_token,'refresh-expired');
      return response(token('refreshed'));
    }
    assert.equal(request.headers.Authorization,'Bearer refreshed');
    return response({members:[]});
  };
  await api.rpc('lab_get_data',{});
  assert.equal(JSON.parse(local.getItem(api.storageKey)).access_token,'refreshed');
  assert.equal(tab.getItem(api.storageKey),null);
  globalThis.fetch=async()=>{throw new Error('Offline');};
  await assert.rejects(api.signOut(),/Cannot reach/);
  assert.equal(local.getItem(api.storageKey),null);assert.equal(tab.getItem(api.storageKey),null);
  assert.equal(api.session,null);
  const signedOut=new LabAPI(config);
  assert.equal(signedOut.session,null);assert.equal(signedOut.rememberedEmail,email);
});

test('Unavailable or malformed browser storage does not break sign-in',async t=>{
  const {local,tab}=environment(t);
  local.setItem=()=>{throw new Error('Storage blocked');};
  globalThis.fetch=async()=>response(token());
  const api=new LabAPI(config);
  await api.signIn(email,password,{remember:true});
  assert.equal(api.session.access_token,'access-1');assert.equal(api.remember,false);
  assert.equal(local.values.size,0);assert.ok(tab.getItem(api.storageKey));
  tab.setItem(api.storageKey,'not JSON');
  assert.equal(new LabAPI(config).session,null);
  tab.setItem(api.storageKey,JSON.stringify({access_token:{invalid:true}}));
  assert.equal(new LabAPI(config).session,null);
});

test('A failed login never creates saved credentials or a remembered identity',async t=>{
  const {local,tab}=environment(t);
  globalThis.fetch=async()=>new Response(JSON.stringify({message:'Invalid login credentials'}),{status:400});
  const api=new LabAPI(config);
  await assert.rejects(api.signIn(email,password,{remember:true}),/Invalid login/);
  assert.equal(api.session,null);assert.equal(local.values.size,0);assert.equal(tab.values.size,0);
});

test('Password saving needs opt-in and uses the same-origin top-level browser manager',async()=>{
  const stored=[];
  const top={isSecureContext:true,location:{origin:'https://fakhri.online'},PasswordCredential:class{constructor(data){Object.assign(this,data);}},navigator:{credentials:{store:async c=>{stored.push(c);}}}};
  top.parent=top;
  const frame={location:{origin:'https://fakhri.online'},parent:top};
  assert.equal(await offerPasswordSave(email,password,{browserWindow:frame}),false);
  assert.equal(stored.length,0);
  assert.equal(await offerPasswordSave(email,password,{remember:true,browserWindow:frame}),true);
  assert.equal(stored.length,1);assert.equal(stored[0].id,email);assert.equal(stored[0].password,password);
  top.navigator.credentials.store=async()=>{throw new Error('User declined');};
  assert.equal(await offerPasswordSave(email,password,{remember:true,browserWindow:frame}),false);
  delete top.PasswordCredential;
  assert.equal(await offerPasswordSave(email,password,{remember:true,browserWindow:frame}),false);
});
