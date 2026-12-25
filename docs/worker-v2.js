// ============================================================
// Hyper-Core Backup Backend — SINGLE FILE, PASTE-READY v2 — HOST ALL
// Cloudflare Dashboard: worker.js -> Select All -> Delete -> Paste this -> Deploy
// NO D1 / NO KV required. Works immediately (in-memory).
// OPTIONAL later: add a KV binding named KV (Settings > Bindings)
//   and data survives restarts. Same code, nothing to change.
// FIRST account you register becomes ADMIN (register right after Deploy!).
// Admin is role-based only. No username whitelist.
// Optional secrets (Settings > Variables): JWT_SECRET, INVITE_CODE,
//   GEN1_VERSION, GEN1_MODEL_URL, GEN1_MMPROJ_URL, GEN1_MODEL_SHA256
// ============================================================
const enc = new TextEncoder(), dec = new TextDecoder();
const json = (o, s = 200, h = {}) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS', ...h } });
const err = (m, s = 400) => json({ error: m }, s);
const now = () => Date.now(), uid = () => crypto.randomUUID();
const secret = env => env.JWT_SECRET || 'hypercore-paste-v1-change-me-in-settings';
const b64u = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const ub64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
async function pbkdf2(pw, salt) { const k = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']); return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' }, k, 256)); }
async function hashPw(pw) { const salt = crypto.getRandomValues(new Uint8Array(16)); return b64u(salt) + '.' + b64u(await pbkdf2(pw, salt)); }
async function checkPw(pw, stored) { try { const [a, b] = stored.split('.'); return b64u(await pbkdf2(pw, ub64u(a))) === b; } catch { return false; } }
async function sign(payload, sec) { const h = b64u(enc.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))); const p = b64u(enc.encode(JSON.stringify(payload))); const k = await crypto.subtle.importKey('raw', enc.encode(sec), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); return h + '.' + p + '.' + b64u(await crypto.subtle.sign('HMAC', k, enc.encode(h + '.' + p))); }
async function verify(token, sec) { try { const [h, p, s] = token.split('.'); const k = await crypto.subtle.importKey('raw', enc.encode(sec), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']); if (!await crypto.subtle.verify('HMAC', k, ub64u(s), enc.encode(h + '.' + p))) return null; const o = JSON.parse(dec.decode(ub64u(p))); return o.exp > now() / 1000 ? o : null; } catch { return null; } }

// ---- Storage: KV if bound (binding name: KV), else in-memory ----
const mem = { users: new Map(), sync: new Map(), chat: [], presence: new Map(), requests: new Map(), revoked: new Set(), skills: null, relay: new Map(), config: null };
async function kvGet(env, key) { if (!env.KV) return null; try { return await env.KV.get(key); } catch { return null; } }
async function kvPut(env, key, val, ttl) { if (!env.KV) return; try { await env.KV.put(key, val, ttl ? { expirationTtl: ttl } : undefined); } catch {} }
async function getUser(env, username) { const v = await kvGet(env, 'user:' + username); if (v) return JSON.parse(v); return mem.users.get(username) || null; }
async function getUserById(env, id) { const v = await kvGet(env, 'userid:' + id); if (v) return JSON.parse(v); return [...mem.users.values()].find(u => u.id === id) || null; }
async function saveUser(env, u) { mem.users.set(u.username, u); await kvPut(env, 'user:' + u.username, JSON.stringify(u)); await kvPut(env, 'userid:' + u.id, JSON.stringify(u)); }
async function userCount(env) { if (env.KV) { try { const l = await env.KV.list({ prefix: 'user:' }); return l.keys.length; } catch {} } return mem.users.size; }
async function allUsers(env) { if (env.KV) { try { const l = await env.KV.list({ prefix: 'user:' }); const out = []; for (const k of l.keys) { const v = await env.KV.get(k.name); if (v) out.push(JSON.parse(v)); } return out; } catch {} } return [...mem.users.values()]; }
const pub = u => ({ id: u.id, username: u.username, displayName: u.username, email: u.email || '', avatar: '', role: u.role, plan: u.role });
async function auth(req, env) { const t = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '') || new URL(req.url).searchParams.get('_token') || ''; if (!t) return null; const p = await verify(t, secret(env)); if (!p) return null; if (mem.revoked.has(p.jti) || await kvGet(env, 'revoked:' + p.jti)) return null; const u = await getUserById(env, p.sub); return u ? { user: u, payload: p, token: t } : null; }
async function body(req) { try { return await req.json(); } catch { return {}; } }
const html = (title, text) => new Response(`<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>${title}</title><body style="font-family:system-ui;max-width:760px;margin:40px auto;padding:20px;background:#0b1220;color:#e6f4ff"><h1>${title}</h1><pre style="white-space:pre-wrap;font:inherit">${text}</pre>`, { headers: { 'content-type': 'text/html;charset=utf-8' } });

async function getConfig(env){ const v=await kvGet(env,'config:all'); if(v) try{return JSON.parse(v)}catch{} return mem.config||{}; }
async function saveConfig(env,c){ mem.config=c; await kvPut(env,'config:all',JSON.stringify(c)); }
const cfg=(c,env,k,d='')=> (c&&c[k])||env[k]||d;
function adminPage(){ return new Response(`<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Bolt AI Admin</title>
<body style="font-family:system-ui;background:#070d18;color:#e6f4ff;margin:0;padding:20px;max-width:900px;margin:auto">
<h1>⚡ Bolt AI Admin</h1><p>Login with your admin account (first registered = admin, role-based).</p>
<input id=u placeholder=username style="padding:12px;width:45%"> <input id=p type=password placeholder=password style="padding:12px;width:45%">
<button onclick=login() style="padding:12px 20px;background:#22d3ee;border:0;border-radius:10px;font-weight:700">Login</button>
<pre id=out style="white-space:pre-wrap;background:#0b1220;padding:16px;border-radius:12px"></pre>
<h2>Release / Gen1 config</h2><p>JSON keys: APP_VERSION, APP_VERSION_CODE, APP_APK_URL, APP_SHA256, APP_CHANGELOG, GEN1_VERSION, GEN1_MODEL_URL, GEN1_MMPROJ_URL, GEN1_MODEL_SHA256, GEN1_MMPROJ_SHA256, ANNOUNCEMENT</p>
<textarea id=cfg rows=10 style="width:100%"></textarea><br><button onclick=save() style="padding:12px 20px;background:#22d3ee;border:0;border-radius:10px;font-weight:700">Save config</button>
<script>
let tok=localStorage.getItem('bolt_admin_token')||'';
async function api(path,opt={}){opt.headers={...(opt.headers||{}),authorization:'Bearer '+tok,'content-type':'application/json'};let r=await fetch(path,opt);let t=await r.text();out.textContent=path+' '+r.status+'\\n'+t;try{return JSON.parse(t)}catch{return{}}}
async function login(){let r=await fetch('/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:u.value,password:p.value})});let j=await r.json();tok=j.token||'';localStorage.setItem('bolt_admin_token',tok);out.textContent=JSON.stringify(j,null,2);if(tok){await api('/api/admin/users');let c=await api('/api/admin/config');cfg.value=JSON.stringify(c.config||{},null,2)}}
async function save(){await api('/api/admin/config',{method:'PUT',body:cfg.value})}
if(tok)api('/api/admin/config').then(c=>cfg.value=JSON.stringify(c.config||{},null,2));
</script></body>`,{headers:{'content-type':'text/html;charset=utf-8'}}); }
// Durable Object relay (optional binding RELAY, class RelayRoom). Polling relay works without it.
export class RelayRoom{ constructor(state){this.state=state;this.sockets=new Set()} async fetch(req){ if(req.headers.get('upgrade')!=='websocket')return new Response('websocket only',{status:426}); const pair=new WebSocketPair(); const [client,server]=Object.values(pair); server.accept(); this.sockets.add(server); server.addEventListener('message',e=>{for(const s of this.sockets)if(s!==server)try{s.send(e.data)}catch{}}); server.addEventListener('close',()=>this.sockets.delete(server)); return new Response(null,{status:101,webSocket:client}); } }

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return json({ ok: true });
    const url = new URL(req.url), path = url.pathname.replace(/\/+$/, '') || '/';
    try {
      if (path === '/' || path === '/health') return json({ ok: true, service: 'hypercore-backup', version: '2.0.0-paste', kv: !!env.KV, r2: !!env.FILES, storage: env.KV ? 'kv' : 'memory (add KV binding named KV to persist)', sync: '/sync', admin: '/admin', update: '/api/boltai/latest', gen1: '/boltai/gen1/latest.json', relay: '/relay/poll', time: new Date().toISOString() });
      if (path === '/boltai/gen1/latest.json') { const c2 = await getConfig(env); return json({ version: cfg(c2,env,'GEN1_VERSION','1.3.0'), model_url: cfg(c2,env,'GEN1_MODEL_URL', url.origin + '/files/BoltAi-Gen1-v1.3-Q4_0.gguf'), mmproj_url: cfg(c2,env,'GEN1_MMPROJ_URL', url.origin + '/files/BoltAi-Gen1-mmproj.gguf'), model_sha256: cfg(c2,env,'GEN1_MODEL_SHA256','04e195a895219276b37620e28ea3631d3b7b6aa265c50a7e561a7160f154df4b'), mmproj_sha256: cfg(c2,env,'GEN1_MMPROJ_SHA256','021059cce659fe7f9170d5599761d7bbaf644b798dab9503aca30dc43e6beb14'), model_bytes: 3450000000, notes: 'Upload GGUFs to R2 bucket (binding FILES) with exact names, or set GEN1_* in /admin config.' }); }
      if (path === '/privacy') return html('Privacy Policy', `Hyper-Core Backup stores only: account username/email, hashed password, optional sync bundle you upload, LiveChat messages, and opt-in coarse city Cluster Map presence (never GPS). No sale of data. Delete account/data by contacting the admin. Cluster RPC is never exposed to the internet.`);
      if (path === '/terms') return html('Terms of Service', `Use respectfully. No abuse, spam, or illegal content. Accounts may be suspended for abuse. Service provided as-is. You own your content and sync data.`);
      if (path === '/boltai/skills/index.json') { const v = await kvGet(env, 'skills:index'); if (v) return new Response(v, { headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' } }); if (mem.skills) return new Response(mem.skills, { headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' } }); return json({ skills: [] }); }


      const conf = await getConfig(env);
      if (path === '/admin') return adminPage();
      if (path === '/api/boltai/latest' || path === '/boltai/update/latest.json' || path === '/boltai/android/latest.json') return json({ version: cfg(conf,env,'APP_VERSION','1.17.0'), versionCode: Number(cfg(conf,env,'APP_VERSION_CODE','30')), apkUrl: cfg(conf,env,'APP_APK_URL', url.origin + '/files/BoltAI.apk'), changelog: cfg(conf,env,'APP_CHANGELOG','Bolt AI update'), sha256: cfg(conf,env,'APP_SHA256','1e8888a632170678c6e39bce6dfeab66ec12e5ce88ed126f4dfba8582e0f017a'), mandatory: cfg(conf,env,'APP_MANDATORY','false')==='true' });
      if (path === '/api/boltai/announcement') return json({ message: cfg(conf,env,'ANNOUNCEMENT',''), title: cfg(conf,env,'ANNOUNCEMENT_TITLE','Bolt AI') });
      if (path.startsWith('/files/')) {
        const key = decodeURIComponent(path.slice(7));
        if (req.method === 'GET' || req.method === 'HEAD') {
          if (!env.FILES) return err('R2 not bound yet: add R2 binding FILES (see guide)', 503);
          const obj = await env.FILES.get(key, { range: req.headers });
          if (!obj) return err('file not in R2 yet: upload ' + key, 404);
          const h = new Headers(); obj.writeHttpMetadata(h); h.set('etag', obj.httpEtag); h.set('access-control-allow-origin','*'); h.set('accept-ranges','bytes');
          if (obj.range) { const start = obj.range.offset || 0; const end = start + (obj.range.length || obj.size) - 1; h.set('content-range', `bytes ${start}-${end}/${obj.size}`); return new Response(req.method==='HEAD'?null:obj.body, { status: 206, headers: h }); }
          h.set('content-length', String(obj.size)); return new Response(req.method==='HEAD'?null:obj.body, { headers: h });
        }
      }

      // ---- Auth (first registered account = admin) ----
      if (path === '/api/auth/register' && req.method === 'POST') {
        const b = await body(req); const username = String(b.username || '').trim().toLowerCase(), email = String(b.email || '').trim(), password = String(b.password || '');
        if (!/^[a-z0-9_.-]{3,32}$/.test(username)) return err('username 3-32 chars a-z0-9_.-');
        if (password.length < 8) return err('password min 8 chars');
        if (env.INVITE_CODE && b.inviteCode !== env.INVITE_CODE) return err('invite code required', 403);
        if (await getUser(env, username)) return err('username taken', 409);
        const role = (await userCount(env)) === 0 ? 'admin' : 'user';
        const u = { id: uid(), username, email, pass_hash: await hashPw(password), role, created_ms: now() };
        await saveUser(env, u);
        const token = await sign({ sub: u.id, role: u.role, jti: uid(), exp: Math.floor(now() / 1000) + 30 * 86400 }, secret(env));
        return json({ token, user: pub(u) }, 201);
      }
      if (path === '/api/auth/login' && req.method === 'POST') {
        const b = await body(req); const u = await getUser(env, String(b.username || '').trim().toLowerCase());
        if (!u || !await checkPw(String(b.password || ''), u.pass_hash)) return err('invalid username or password', 401);
        const token = await sign({ sub: u.id, role: u.role, jti: uid(), exp: Math.floor(now() / 1000) + 30 * 86400 }, secret(env));
        return json({ token, user: pub(u) });
      }
      const a = await auth(req, env);
      if (path === '/api/auth/me') { if (!a) return err('unauthorized', 401); return json({ user: pub(a.user) }); }
      if (path === '/api/auth/logout' && req.method === 'POST') { if (a) { mem.revoked.add(a.payload.jti); await kvPut(env, 'revoked:' + a.payload.jti, '1', 30 * 86400); } return json({ ok: true }); }

      // ---- Sync ----
      if (path === '/boltai/sync' || path === '/sync' || path === '/api/boltai/sync') {
        if (!a) return err('unauthorized', 401);
        if (req.method === 'GET') { const v = await kvGet(env, 'sync:' + a.user.id) || mem.sync.get(a.user.id); if (!v) return err('no sync yet', 404); return new Response(v, { headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' } }); }
        if (req.method === 'PUT' || req.method === 'POST') { const text = await req.text(); if (text.length > 5 * 1024 * 1024) return err('bundle too large (5MB)', 413); JSON.parse(text); mem.sync.set(a.user.id, text); await kvPut(env, 'sync:' + a.user.id, text); return json({ ok: true, bytes: text.length, updatedMs: now() }); }
      }

      // ---- LiveChat ----
      if (path === '/api/livechat/messages') {
        if (!a) return err('unauthorized', 401);
        if (req.method === 'GET') { const since = Number(url.searchParams.get('since') || 0); let rows = mem.chat; const v = await kvGet(env, 'chat:all'); if (v) rows = JSON.parse(v); return json({ messages: rows.filter(m => m.ts_ms > since).slice(-100).reverse() }); }
        if (req.method === 'POST') { const b = await body(req); const text = String(b.text || '').trim().slice(0, 2000); if (!text) return err('text required'); const m = { id: uid(), username: a.user.username, text, ts_ms: now() }; const v = await kvGet(env, 'chat:all'); if (v) mem.chat = JSON.parse(v); mem.chat.push(m); mem.chat = mem.chat.slice(-200); await kvPut(env, 'chat:all', JSON.stringify(mem.chat)); return json({ message: m }, 201); }
      }

      // ---- Cluster Map (city only, never GPS) ----
      if (path === '/boltai/clustermap/presence' && req.method === 'POST') {
        if (!a) return err('unauthorized', 401); const b = await body(req);
        const p = { id: a.user.id, username: a.user.username, device: String(b.device || '').slice(0, 80), city: String(b.city || '').slice(0, 80), lat: null, lon: null, ramOfferedGb: Number(b.ramOfferedGb || 0), model: String(b.model || '').slice(0, 80), pooledGb: Number(b.pooledGb || 0), nodesInCluster: Number(b.nodesInCluster || 1), lastSeenMs: now() };
        mem.presence.set(a.user.id, p); await kvPut(env, 'presence:' + a.user.id, JSON.stringify(p), 180); return json({ ok: true });
      }
      if (path === '/boltai/clustermap/nodes') {
        let nodes = [...mem.presence.values()].filter(p => now() - p.lastSeenMs < 180000);
        if (env.KV) { try { const l = await env.KV.list({ prefix: 'presence:' }); nodes = []; for (const k of l.keys) { const v = await env.KV.get(k.name); if (v) nodes.push(JSON.parse(v)); } } catch {} }
        return json({ nodes });
      }
      if (path === '/boltai/clustermap/requests') {
        if (!a) return err('unauthorized', 401);
        if (req.method === 'POST') { const b = await body(req); const r = { id: uid(), from: a.user.username, to: String(b.to || ''), kind: b.kind === 'invite' ? 'invite' : 'join', status: 'pending', ts_ms: now(), expires_ms: now() + 15 * 60000 }; mem.requests.set(r.id, r); await kvPut(env, 'req:' + r.id, JSON.stringify(r), 900); return json({ request: r }, 201); }
        if (req.method === 'GET') { let rows = [...mem.requests.values()]; if (env.KV) { try { const l = await env.KV.list({ prefix: 'req:' }); rows = []; for (const k of l.keys) { const v = await env.KV.get(k.name); if (v) rows.push(JSON.parse(v)); } } catch {} } return json({ requests: rows.filter(r => r.to === a.user.username || r.from === a.user.username) }); }
      }
      const reqMatch = path.match(/^\/boltai\/clustermap\/requests\/([^/]+)\/(accept|decline|cancel|block)$/);
      if (reqMatch && req.method === 'POST') {
        if (!a) return err('unauthorized', 401);
        let r = mem.requests.get(reqMatch[1]); const v = await kvGet(env, 'req:' + reqMatch[1]); if (v) r = JSON.parse(v);
        if (!r) return err('not found', 404); r.status = reqMatch[2] + 'ed'; mem.requests.set(r.id, r); await kvPut(env, 'req:' + r.id, JSON.stringify(r), 900);
        return json({ request: r, note: 'Use LAN/Tailscale to connect. Never expose RPC 50052 to internet.' });
      }

      if (path === '/relay/ws') { if (!env.RELAY) return err('WS relay needs Durable Object binding RELAY class RelayRoom; polling relay works now', 503); const room = url.searchParams.get('room') || 'default'; return env.RELAY.get(env.RELAY.idFromName(room)).fetch(req); }
      if (path.startsWith('/relay/')) {
        if (!a) return err('unauthorized', 401);
        const room = String(url.searchParams.get('room') || 'default').slice(0,80);
        if (path === '/relay/send' && req.method === 'POST') { const b = await body(req); const m = { id: uid(), from: a.user.username, to: String(b.to||''), type: String(b.type||'signal').slice(0,40), data: b.data ?? null, ts_ms: now() }; const key='relay:'+room; let rows=mem.relay.get(room)||[]; const v=await kvGet(env,key); if(v) rows=JSON.parse(v); rows.push(m); rows=rows.filter(x=>now()-x.ts_ms<600000).slice(-100); mem.relay.set(room,rows); await kvPut(env,key,JSON.stringify(rows),600); return json({ ok:true, id:m.id }); }
        if (path === '/relay/poll' && req.method === 'GET') { const since=Number(url.searchParams.get('since')||0); let rows=mem.relay.get(room)||[]; const v=await kvGet(env,'relay:'+room); if(v) rows=JSON.parse(v); return json({ messages: rows.filter(m=>m.ts_ms>since && m.from!==a.user.username && (!m.to || m.to===a.user.username)) }); }
        return err('relay: POST /relay/send?room=X  GET /relay/poll?room=X&since=ms  WS /relay/ws?room=X', 404);
      }


      if (path === '/api/boltai/admin/release') { if (!a) return err('unauthorized',401); if (a.user.role!=='admin') return err('admin role required',403); const b=await body(req); const c=await getConfig(env); Object.assign(c,{APP_VERSION:String(b.version||''),APP_VERSION_CODE:String(b.versionCode||''),APP_APK_URL:String(b.apkUrl||''),APP_SHA256:String(b.sha256||''),APP_CHANGELOG:String(b.changelog||'')}); await saveConfig(env,c); return json({ok:true}); }
      // ---- Admin (role only) ----
      if (path.startsWith('/api/admin/')) {
        if (!a) return err('unauthorized', 401); if (a.user.role !== 'admin') return err('admin role required', 403);

        if (path === '/api/admin/config' && req.method === 'GET') return json({ config: await getConfig(env), kv: !!env.KV, r2: !!env.FILES });
        if (path === '/api/admin/config' && (req.method === 'PUT' || req.method === 'POST')) { const b = await body(req); await saveConfig(env, b); return json({ ok: true, persisted: !!env.KV }); }
        if (path === '/api/boltai/admin/release' && req.method === 'POST') { const b = await body(req); const c = await getConfig(env); Object.assign(c, { APP_VERSION: String(b.version||''), APP_VERSION_CODE: String(b.versionCode||''), APP_APK_URL: String(b.apkUrl||''), APP_SHA256: String(b.sha256||''), APP_CHANGELOG: String(b.changelog||'') }); await saveConfig(env,c); return json({ ok:true }); }
        if (path.startsWith('/api/admin/files/') && req.method === 'PUT') { if (!env.FILES) return err('R2 FILES binding missing',503); const key=decodeURIComponent(path.slice(17)); await env.FILES.put(key, req.body); return json({ ok:true, key, url:url.origin+'/files/'+key }); }
        if (path === '/api/admin/users' && req.method === 'GET') return json({ users: (await allUsers(env)).map(pub) });
        const m = path.match(/^\/api\/admin\/users\/([^/]+)\/role$/);
        if (m && req.method === 'PATCH') { const b = await body(req); if (!['admin', 'user'].includes(b.role)) return err('role admin|user'); const u = await getUserById(env, m[1]); if (!u) return err('not found', 404); u.role = b.role; await saveUser(env, u); return json({ ok: true }); }
        if (path === '/api/admin/skills' && req.method === 'PUT') { const text = await req.text(); JSON.parse(text); mem.skills = text; await kvPut(env, 'skills:index', text); return json({ ok: true }); }
      }
      return err('not found', 404);
    } catch (e) { return err('server error: ' + (e.message || e), 500); }
  }
};
