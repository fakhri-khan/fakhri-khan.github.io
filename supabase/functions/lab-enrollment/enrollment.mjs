const allowedOrigins = new Set(['https://fakhri.online','https://www.fakhri.online']);
const encode = new TextEncoder();
const hex = data => [...new Uint8Array(data)].map(v=>v.toString(16).padStart(2,'0')).join('');

export function createEnrollmentHandler({url,serverKey,anonKey,fetcher=fetch,cryptoImpl=globalThis.crypto}) {
  return async function handle(request) {
    const origin=request.headers.get('origin');
    const headers={'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin'};
    if(origin&&allowedOrigins.has(origin))Object.assign(headers,{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization,apikey,content-type','Access-Control-Allow-Methods':'POST,GET,OPTIONS'});
    const reply=(body,status=200)=>new Response(JSON.stringify(body),{status,headers});
    if(origin&&!allowedOrigins.has(origin))return reply({message:'This website is not allowed.'},403);
    if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
    if(!url||!serverKey||!anonKey)return reply({message:'Account activation is temporarily unavailable.'},503);
    if(request.method==='GET')return reply({service:'BASMIR Lab attendance',status:'ready'});
    if(request.method!=='POST')return reply({message:'Use POST for account activation.'},405);
    let body;
    try { const text=await request.text();if(text.length>8000)return reply({message:'Request is too large.'},413);body=JSON.parse(text); }
    catch { return reply({message:'Enter a valid activation request.'},400); }
    async function api(path,data,token=serverKey) {
      const response=await fetcher(url+path,{method:data===undefined?'GET':path.startsWith('/auth/v1/admin/users/')?'PUT':'POST',headers:{apikey:token===serverKey?serverKey:anonKey,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:data===undefined?undefined:JSON.stringify(data)});
      const text=await response.text();let value;try{value=text?JSON.parse(text):null;}catch{value=null;}
      if(!response.ok){const error=new Error(value?.message||value?.msg||value?.error_description||'Account request failed.');error.status=response.status;throw error;}
      return value;
    }
    const digest=async code=>hex(await cryptoImpl.subtle.digest('SHA-256',encode.encode(code)));
    if(body.action==='issue') {
      const auth=request.headers.get('authorization')||'';
      if(!auth.startsWith('Bearer '))return reply({message:'Sign in as the supervisor.'},401);
      const token=auth.slice(7);
      if(!/^[0-9a-f-]{36}$/i.test(String(body.member_id||'')))return reply({message:'Choose a student from your roster.'},400);
      try {
        const user=await api('/auth/v1/user',undefined,token);
        if(!user?.id)return reply({message:'Sign in as the supervisor.'},401);
        const code=hex(cryptoImpl.getRandomValues(new Uint8Array(24)));
        const result=await api('/rest/v1/rpc/lab_issue_activation',{p_member_id:body.member_id,p_code_hash:await digest(code)},token);
        return reply({code,email:result.email,expires_at:result.expires_at});
      } catch(error) { return reply({message:error.message},error.status===401?401:403); }
    }
    if(body.action!=='activate')return reply({message:'Unknown account request.'},400);
    const email=String(body.email||'').trim().toLowerCase();
    const code=String(body.code||'').replace(/[\s-]/g,'').toLowerCase();
    const password=typeof body.password==='string'?body.password:'';
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)return reply({message:'Enter your registered email address.'},400);
    if(!/^[a-f0-9]{48}$/.test(code))return reply({message:'Enter the complete activation code from your supervisor.'},400);
    if(password.length<10)return reply({message:'Use a password of at least 10 characters.'},400);
    if(encode.encode(password).length>72)return reply({message:'Please use a shorter password.'},400);
    const codeHash=await digest(code);
    let invitation;
    try { invitation=await api('/rest/v1/rpc/lab_consume_activation',{p_email:email,p_code_hash:codeHash}); }
    catch(error) { return reply({message:error.message},403); }
    let accountCreated=false;
    try {
      // A one-use private invitation, approved by the supervisor, authorizes account creation.
      // Public sign-up never assigns roles or bypasses this code check.
      const user=invitation.existing_user_id
        ?await api('/auth/v1/admin/users/'+invitation.existing_user_id,{password,email_confirm:true})
        :await api('/auth/v1/admin/users',{email,password,email_confirm:true});
      accountCreated=true;
      try { await api('/rest/v1/rpc/lab_complete_activation',{p_id:invitation.id,p_code_hash:codeHash,p_user_id:user.id}); }
      catch { console.error('Account activation audit could not be finalized.'); }
      return reply({message:'Account activated. Sign in with your email and password.'});
    } catch {
      if(!accountCreated) {
        try { await api('/rest/v1/rpc/lab_release_activation',{p_id:invitation.id,p_code_hash:codeHash}); } catch {}
      }
      return reply({message:'Activation could not finish. Try signing in first. If the account is not active, retry your code.'},502);
    }
  };
}
