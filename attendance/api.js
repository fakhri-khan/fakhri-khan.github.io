// Uses the Supabase Auth and PostgREST HTTP APIs. No secret key or build is needed.
const readStored = (storage,key) => {
  try { return JSON.parse(globalThis[storage].getItem(key) || 'null'); } catch { return null; }
};
const removeStored = (storage,key) => {
  try { globalThis[storage].removeItem(key); } catch {}
};
const writeStored = (storage,key,value) => {
  try { globalThis[storage].setItem(key,JSON.stringify(value)); return true; } catch { return false; }
};
const sessionData = session => {
  if (!session || typeof session.access_token !== 'string' || !session.access_token) return null;
  const expiresIn = Number(session.expires_in) || 3600;
  return {
    access_token:session.access_token,
    refresh_token:typeof session.refresh_token === 'string' ? session.refresh_token : '',
    expires_at:Number(session.expires_at) || Date.now()/1000 + expiresIn,
    expires_in:expiresIn,
    token_type:'bearer',
    ...(session.user?.email ? {user:{id:session.user.id,email:session.user.email}} : {})
  };
};

// Only an explicit opt-in offers credentials to the browser's password manager.
// The same-origin lab page supplies the top-level context required by this API.
export async function offerPasswordSave(email,password,{remember=false,browserWindow=globalThis.window}={}) {
  if (!remember) return false;
  try {
    let host=browserWindow;
    if (host.parent!==host && host.parent.location.origin===host.location.origin) host=host.parent;
    if (!host.isSecureContext || typeof host.PasswordCredential!=='function' || typeof host.navigator?.credentials?.store!=='function') return false;
    await host.navigator.credentials.store(new host.PasswordCredential({id:email,password}));
    return true;
  } catch { return false; }
}

export class LabAPI {
  constructor(config) {
    this.url = config.supabaseUrl.replace(/\/$/, '');
    this.key = config.supabasePublishableKey;
    this.redirectUrl = config.authRedirectUrl || location.origin + location.pathname;
    this.storageKey = 'basmir-auth:' + this.url;
    this.preferenceKey = this.storageKey + ':remember';
    const preference=readStored('localStorage',this.preferenceKey);
    this.remember=preference?.remember===true;
    this.rememberedEmail=this.remember && typeof preference.email==='string' ? preference.email.slice(0,254) : '';
    const tabSession=sessionData(readStored('sessionStorage',this.storageKey));
    this.session=tabSession || (this.remember ? sessionData(readStored('localStorage',this.storageKey)) : null);
    if (tabSession) this.remember=false;
  }
  save(session,{remember=this.remember,email=session?.user?.email || this.rememberedEmail}={}) {
    this.session=sessionData(session);
    removeStored('sessionStorage',this.storageKey);
    removeStored('localStorage',this.storageKey);
    if (!this.session) return;
    this.remember=!!remember;
    this.rememberedEmail=this.remember ? String(email || '').trim().toLowerCase().slice(0,254) : '';
    if (this.remember) {
      const preference={remember:true,email:this.rememberedEmail};
      if (writeStored('localStorage',this.preferenceKey,preference) && writeStored('localStorage',this.storageKey,this.session)) return;
      // Private browsing or a full storage quota may prevent persistence.
      this.remember=false;
      this.rememberedEmail='';
      removeStored('localStorage',this.storageKey);
    }
    removeStored('localStorage',this.preferenceKey);
    writeStored('sessionStorage',this.storageKey,this.session);
  }
  async request(path, { method = 'GET', body, auth = true, retry = true } = {}) {
    if (auth && this.session && this.session.expires_at < Date.now()/1000+30) await this.refresh();
    const headers = { apikey: this.key, 'Content-Type': 'application/json' };
    if (auth && this.session?.access_token) headers.Authorization = 'Bearer ' + this.session.access_token;
    let response;
    try { response = await fetch(this.url+path, {method,headers,body:body === undefined ? undefined : JSON.stringify(body)}); }
    catch { throw new Error('Cannot reach the attendance database. Check your connection and try again.'); }
    if (response.status === 401 && auth && retry && this.session?.refresh_token) { await this.refresh(); return this.request(path,{method,body,auth,retry:false}); }
    const text = await response.text();
    let data; try { data = text ? JSON.parse(text) : null; } catch { data = null; }
    if (!response.ok) throw new Error(data?.msg || data?.message || data?.error_description || data?.error || `Request failed (${response.status}).`);
    return data;
  }
  async refresh() {
    if (!this.refreshing) this.refreshing = (async()=>{
      try { this.save(await this.request('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:this.session?.refresh_token},auth:false})); }
      catch(error) { this.save(null); throw new Error('Your sign-in has expired. Sign in again.'); }
      finally { this.refreshing=null; }
    })();
    return this.refreshing;
  }
  async signIn(email,password,{remember=false}={}) { this.save(await this.request('/auth/v1/token?grant_type=password',{method:'POST',body:{email,password},auth:false}),{remember,email}); }
  async activate(email,password,code) { return this.request('/functions/v1/lab-enrollment',{method:'POST',body:{action:'activate',email,password,code},auth:false}); }
  async issueActivation(member_id) { return this.request('/functions/v1/lab-enrollment',{method:'POST',body:{action:'issue',member_id}}); }
  async setPassword(password) { return this.request('/auth/v1/user',{method:'PUT',body:{password}}); }
  async signOut() { try { await this.request('/auth/v1/logout',{method:'POST'}); } finally { this.save(null); } }
  rpc(name,body={}) { return this.request('/rest/v1/rpc/'+name,{method:'POST',body}); }
}
