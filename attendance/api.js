// Uses the Supabase Auth and PostgREST HTTP APIs. No secret key or build is needed.
export class LabAPI {
  constructor(config) {
    this.url = config.supabaseUrl.replace(/\/$/, '');
    this.key = config.supabasePublishableKey;
    this.redirectUrl = config.authRedirectUrl || location.origin + location.pathname;
    this.storageKey = 'basmir-auth:' + this.url;
    try { this.session = JSON.parse(sessionStorage.getItem(this.storageKey) || 'null'); } catch { this.session = null; }
  }
  save(session) {
    this.session = session?.access_token ? {...session, expires_at: session.expires_at || Date.now()/1000 + (session.expires_in || 3600)} : null;
    if (this.session) sessionStorage.setItem(this.storageKey, JSON.stringify(this.session));
    else sessionStorage.removeItem(this.storageKey);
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
  async signIn(email,password) { this.save(await this.request('/auth/v1/token?grant_type=password',{method:'POST',body:{email,password},auth:false})); }
  async signUp(email,password) { return this.request('/auth/v1/signup?redirect_to='+encodeURIComponent(this.redirectUrl),{method:'POST',body:{email,password},auth:false}); }
  async recover(email) { return this.request('/auth/v1/recover?redirect_to='+encodeURIComponent(this.redirectUrl),{method:'POST',body:{email},auth:false}); }
  async setPassword(password) { return this.request('/auth/v1/user',{method:'PUT',body:{password}}); }
  async signOut() { try { await this.request('/auth/v1/logout',{method:'POST'}); } finally { this.save(null); } }
  rpc(name,body={}) { return this.request('/rest/v1/rpc/'+name,{method:'POST',body}); }
}
