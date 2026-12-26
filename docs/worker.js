// =====================================================================
// Hyper-Core Backup Backend — SINGLE FILE PASTE-READY v2
// Cloudflare Worker + KV (binding name: KV) + Durable Object (RELAY)
// No D1 / R2 / build step. Paste into worker.js and Deploy.
// First registered account automatically becomes admin.
// =====================================================================
async function handleRestoredRoutes(request, env, url, path, method) {
  const json = (d, s = 200) => jsonResponse(d, s);
  const err = (s, m) => errorResponse(s, "error", m);
  const esc = (v) => escapeHtml(String(v ?? ""));
  const htmlPage = (t, b) => htmlResponse(page(t, b));
  const readBody = async (_request) => { try { return await readJson(request); } catch { return null; } };
  const getUserByToken = async (_request, _env) => { const a = await requireAuth(request, env); return a ? a.user : null; };
  const isAdminUser = (u) => !!u && (u.role === "admin" || u.isAdmin === true);
  const hasScope = (u, s) => isAdminUser(u) || (Array.isArray(u && u.scopes) && u.scopes.includes(s));
  const listUsers = async (_env) => { const out = []; let cursor; do { const r = await env.KV.list({ prefix: "user:id:", cursor }); for (const k of r.keys) { const raw = await env.KV.get(k.name); if (raw) { try { out.push(JSON.parse(raw)); } catch {} } } cursor = r.list_complete ? undefined : r.cursor; } while (cursor); return out; };
  if ((path === "/login" || path === "/account") && method === "GET") {
    return htmlPage("Login", "<h1>Login</h1><form id=f><label>Username or email <input name=username required autocomplete=username></label><br><label>Password <input name=password type=password required autocomplete=current-password></label><br><button>Login</button></form><p id=msg></p><script>document.getElementById('f').addEventListener('submit',async(e)=>{e.preventDefault();const fd=new FormData(e.target);const r=await fetch('/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:fd.get('username'),password:fd.get('password')})});const d=await r.json().catch(()=>({}));document.getElementById('msg').textContent=r.ok?('Logged in as '+(d.user&&d.user.username||'')):(d.error&&d.error.message||d.message||'Login failed');if(r.ok&&d.token)localStorage.setItem('token',d.token);});</script>");
  }
  if (path === "/api/login" && method === "POST") {
    const body = await readBody(request);
    if (!body) return err(400, "Invalid JSON");
    const identifier = String(body.username || body.email || "").trim();
    let user = await getUserByUsername(env, identifier);
    if (!user && identifier.includes("@")) { const id = await env.KV.get("user:email:" + identifier.toLowerCase()); if (id) user = await getUserById(env, id); }
    if (!user || (await hashPassword(String(body.password || ""), user.salt)) !== user.passwordHash) return err(401, "Invalid username or password");
    const token = await createSession(env, user);
    return json({ ok: true, token, user: publicUser(user) });
  }
  if ((path === "/api/me" || path === "/api/account" || path === "/api/auth/account") && method === "GET") {
    const user = await getUserByToken(request, env);
    if (!user) return err(401, "Login required");
    return json({ ok: true, user: publicUser(user) });
  }
  if (path === "/api/sync/status" && method === "GET") {
    const user = await getUserByToken(request, env);
    if (!user) return err(401, "Login required");
    const raw = await env.KV.get("sync:" + user.id);
    const data = raw ? JSON.parse(raw) : null;
    return json({ ok: true, synced: !!data, updatedAt: data ? data.updatedAt : null });
  }
  if (path === "/api/sync" && (method === "GET" || method === "POST")) {
    const user = await getUserByToken(request, env);
    if (!user) return err(401, "Login required");
    if (method === "GET") {
      const raw = await env.KV.get("sync:" + user.id);
      return json({ ok: true, data: raw ? JSON.parse(raw) : null });
    }
    const body = await readBody(request);
    if (!body || typeof body !== "object") return err(400, "Invalid JSON");
    const payload = { ...body, updatedAt: new Date().toISOString() };
    await env.KV.put("sync:" + user.id, JSON.stringify(payload));
    return json({ ok: true, updatedAt: payload.updatedAt });
  }
  if (path === "/api/skills" && method === "GET") {
    const raw = await env.KV.get("skills:registry");
    const skills = raw ? JSON.parse(raw) : [];
    const user = await getUserByToken(request, env);
    const visible = skills.filter((s) => !s.scope || (user && hasScope(user, s.scope)));
    return json({ ok: true, skills: visible });
  }
  if (path.startsWith("/api/skills/") && method === "GET") {
    const id = decodeURIComponent(path.slice("/api/skills/".length));
    const raw = await env.KV.get("skills:registry");
    const skills = raw ? JSON.parse(raw) : [];
    const skill = skills.find((s) => s.id === id);
    if (!skill) return err(404, "Skill not found");
    if (skill.scope) {
      const user = await getUserByToken(request, env);
      if (!user || !hasScope(user, skill.scope)) return err(403, "Forbidden");
    }
    return json({ ok: true, skill });
  }
  if (path === "/api/latest" && method === "GET") {
    const raw = await env.KV.get("release:latest");
    return json({ ok: true, latest: raw ? JSON.parse(raw) : { version: "2.0.0-paste", notes: "Current deployment" } });
  }
  if (path === "/api/gen1" && method === "GET") {
    const raw = await env.KV.get("gen1:status");
    return json({ ok: true, gen1: raw ? JSON.parse(raw) : { status: "online" } });
  }
  if (path === "/api/announcement" && method === "GET") {
    const raw = await env.KV.get("announcement:current");
    return json({ ok: true, announcement: raw ? JSON.parse(raw) : null });
  }
  if (path === "/api/announcement" && method === "POST") {
    const user = await getUserByToken(request, env);
    if (!user || !isAdminUser(user)) return err(403, "Admin only");
    const body = await readBody(request);
    if (!body || !body.title || !body.body) return err(400, "title and body required");
    const announcement = { title: String(body.title).slice(0, 200), body: String(body.body).slice(0, 2000), updatedAt: new Date().toISOString(), by: user.username || user.id };
    await env.KV.put("announcement:current", JSON.stringify(announcement));
    return json({ ok: true, announcement });
  }
  if (path === "/announcement" && method === "GET") {
    const raw = await env.KV.get("announcement:current");
    const a = raw ? JSON.parse(raw) : null;
    const inner = a ? "<h1>" + esc(a.title) + "</h1><p>" + esc(a.body) + "</p><p><small>" + esc(a.updatedAt) + "</small></p>" : "<h1>Announcement</h1><p>No announcement yet.</p>";
    return htmlPage("Announcement", inner);
  }
  if (path === "/api/guestbook" && method === "GET") {
    const raw = await env.KV.get("guestbook:entries");
    return json({ ok: true, entries: raw ? JSON.parse(raw) : [] });
  }
  if (path === "/api/guestbook" && method === "POST") {
    const user = await getUserByToken(request, env);
    if (!user) return err(401, "Login required");
    const body = await readBody(request);
    if (!body || !String(body.message || "").trim()) return err(400, "message required");
    const raw = await env.KV.get("guestbook:entries");
    const entries = raw ? JSON.parse(raw) : [];
    const entry = { id: crypto.randomUUID(), name: user.displayName || user.username || "member", message: String(body.message).slice(0, 1000), createdAt: new Date().toISOString() };
    entries.unshift(entry);
    await env.KV.put("guestbook:entries", JSON.stringify(entries.slice(0, 200)));
    return json({ ok: true, entry }, 201);
  }
  if (path === "/api/admin/users" && method === "GET") {
    const user = await getUserByToken(request, env);
    if (!user || !isAdminUser(user)) return err(403, "Admin only");
    const users = await listUsers(env);
    return json({ ok: true, users: users.map((u) => ({ id: u.id, username: u.username, displayName: u.displayName, role: u.role, scopes: u.scopes || [], createdAt: u.createdAt })) });
  }
  if (path === "/api/admin/skills" && method === "POST") {
    const user = await getUserByToken(request, env);
    if (!user || !isAdminUser(user)) return err(403, "Admin only");
    const body = await readBody(request);
    if (!body || !Array.isArray(body.skills)) return err(400, "skills array required");
    await env.KV.put("skills:registry", JSON.stringify(body.skills));
    return json({ ok: true, count: body.skills.length });
  }
  if (path === "/api/admin/release" && method === "POST") {
    const user = await getUserByToken(request, env);
    if (!user || !isAdminUser(user)) return err(403, "Admin only");
    const body = await readBody(request);
    if (!body || !body.version) return err(400, "version required");
    const latest = { version: String(body.version), notes: String(body.notes || ""), updatedAt: new Date().toISOString() };
    await env.KV.put("release:latest", JSON.stringify(latest));
    return json({ ok: true, latest });
  }
  return null;
}
const APP_VERSION = "2.0.0-paste";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;
const MAX_BODY_BYTES = 8 * 1024 * 1024;
const AI_GATEWAY_MODEL = "dynamic/boltai";

// ---------- small helpers ----------
const enc = new TextEncoder();
const dec = new TextDecoder();
function b64url(bytes) { let bin = ""; const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes); for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]); return btoa(bin).split("+").join("-").split("/").join("_").replace(/=+$/, ""); }
function b64urlDecode(str) { str = str.split("-").join("+").split("_").join("/"); while (str.length % 4) str += "="; const bin = atob(str); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; }
async function sha256Hex(input) { const buf = await crypto.subtle.digest("SHA-256", enc.encode(input)); return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join(""); }
async function hmacSign(secret, data) { const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]); const sig = await crypto.subtle.sign("HMAC", key, enc.encode(data)); return b64url(sig); }
function timingSafeEqual(a, b) { if (a.length !== b.length) return false; let diff = 0; for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i); return diff === 0; }
function randomId(prefix = "id") { const arr = new Uint8Array(12); crypto.getRandomValues(arr); return `${prefix}_${b64url(arr)}`; }
function jsonResponse(data, status = 200, extraHeaders = {}) { return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "access-control-allow-origin": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS", "access-control-allow-headers": "content-type,authorization", ...extraHeaders } }); }
function errorResponse(status, code, message) { return jsonResponse({ ok: false, error: { code, message } }, status); }
function htmlResponse(body, status = 200) { return new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "access-control-allow-origin": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS", "access-control-allow-headers": "content-type,authorization" } }); }
async function readJson(request) { const text = await request.text(); if (!text) return {}; if (text.length > MAX_BODY_BYTES) throw new Error("body_too_large"); return JSON.parse(text); }
function escapeHtml(value) { return String(value ?? "").split("&").join("&amp;").split("<").join("&lt;").split(">").join("&gt;").split('"').join("&quot;").split("'").join("&#39;"); }
const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title><style>body{font-family:system-ui,sans-serif;background:#0b1020;color:#e5e7eb;margin:0;padding:32px}main{max-width:900px;margin:auto;background:#111827;border:1px solid #374151;border-radius:16px;padding:28px}code{background:#1f2937;padding:2px 6px;border-radius:6px}a{color:#93c5fd}input,button{padding:10px 14px;border-radius:8px;border:1px solid #4b5563}input{background:#030712;color:#fff;width:min(420px,90%)}button{background:#2563eb;color:white;cursor:pointer}.muted{color:#9ca3af}</style></head><body><main>${body}</main></body></html>`;
const html = page;

// ---------- config / storage ----------
async function getConfig(env) { const raw = await env.KV.get("config:main"); const defaults = { appName: "Hyper-Core Backup", allowRegistration: true, aiGatewayUrl: env.AI_GATEWAY_URL || "", aiGatewayModel: env.AI_GATEWAY_MODEL || AI_GATEWAY_MODEL, workerRelayUrl: env.WORKER_RELAY_URL || "", nodeName: env.NODE_NAME || "backup" }; if (!raw) return defaults; try { return { ...defaults, ...JSON.parse(raw) }; } catch { return defaults; } }
async function setConfig(env, patch) { const current = await getConfig(env); const next = { ...current, ...patch, updatedAt: new Date().toISOString() }; await env.KV.put("config:main", JSON.stringify(next)); return next; }
function getJwtSecret(env) { return env.JWT_SECRET || env.SESSION_SECRET || "change-this-secret-in-cloudflare-vars"; }
async function getUserById(env, id) { if (!id) return null; const raw = await env.KV.get(`user:id:${id}`); return raw ? JSON.parse(raw) : null; }
async function getUserByUsername(env, username) { const id = await env.KV.get(`user:name:${String(username || "").toLowerCase()}`); return id ? getUserById(env, id) : null; }
async function saveUser(env, user) { await env.KV.put(`user:id:${user.id}`, JSON.stringify(user)); await env.KV.put(`user:name:${user.username.toLowerCase()}`, user.id); if (user.email) await env.KV.put(`user:email:${user.email.toLowerCase()}`, user.id); }
async function userCount(env) { const list = await env.KV.list({ prefix: "user:id:" }); return list.keys.length; }
function publicUser(user) { if (!user) return null; const { passwordHash, salt, ...safe } = user; return safe; }
async function hashPassword(password, salt) { return sha256Hex(`${salt}:${password}`); }
async function createSession(env, user) { const tokenId = randomId("sess"); const expiresAt = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS; const payload = b64url(enc.encode(JSON.stringify({ sub: user.id, username: user.username, role: user.role, exp: expiresAt, jti: tokenId }))); const sig = await hmacSign(getJwtSecret(env), payload); const token = `${payload}.${sig}`; await env.KV.put(`session:${tokenId}`, JSON.stringify({ userId: user.id, expiresAt }), { expirationTtl: SESSION_TTL_SECONDS }); return token; }
async function requireAuth(request, env) { const header = request.headers.get("authorization") || ""; const match = header.match(/^Bearer\s+(.+)$/i); if (!match) return null; const [payload, sig] = match[1].split("."); if (!payload || !sig) return null; const expected = await hmacSign(getJwtSecret(env), payload); if (!timingSafeEqual(sig, expected)) return null; let data; try { data = JSON.parse(dec.decode(b64urlDecode(payload))); } catch { return null; } if (!data.exp || data.exp < Math.floor(Date.now() / 1000)) return null; const sessionRaw = await env.KV.get(`session:${data.jti}`); if (!sessionRaw) return null; const user = await getUserById(env, data.sub); if (!user || user.disabled) return null; return { user, token: data }; }
function requireAdmin(auth) { return auth && auth.user && auth.user.role === "admin"; }


// ---------- BoltAi (admin-managed Z.ai proxy) ----------
// Yannick's rule: only admin changes this API (Admin panel); normal users
// only select/use BoltAi and edit their Local AI. The upstream key lives
// ONLY here server-side: never returned to clients, never logged.
// Storage posture: if env.BOLTAI_AI_SECRET (a Worker secret) is set, the
// key is AES-GCM encrypted before KV storage. Without that secret it is
// stored as-is in KV (same trust level as existing user records) — set
// the secret BEFORE pasting the key for encryption at rest.
const BOLTAI_AI_BASE = "https://api.z.ai/api/paas/v4";
const BOLTAI_AI_MODELS = ["glm-4.6v-flash", "glm-4.7-flash"];
const BOLTAI_AI_CONFIG_KEY = "boltai:ai:config";
const BOLTAI_AI_NOTIF_KEY = "boltai:admin:notifications";
const BOLTAI_AI_USER_DAILY_CAP = 400; // 2 users for now; shared upstream ~1000/day
const BOLTAI_AI_ADMIN_DAILY_CAP = 1000;
const BOLTAI_AI_MAX_INFLIGHT = 2; // soft per-isolate guard; upstream ~1 concurrent
// Second brain, displayed ONLY as "BoltAi Beta" in clients/UI. Same admin
// rules as BoltAi (admin-managed key, normal users just use it), but fully
// separate config/usage/caps so the two brains never share a key or quota.
// Upstream free allowance is 1M tokens TOTAL, hence the tighter daily caps.
const BOLTAI_BETA_BASE = "https://api.builditomi.com/v1";
const BOLTAI_BETA_MODEL = "arka-1.2-max";
const BOLTAI_BETA_CONFIG_KEY = "boltai:beta:config";
const BOLTAI_BETA_USER_DAILY_CAP = 200;
const BOLTAI_BETA_ADMIN_DAILY_CAP = 500;
const boltAiInflightByBrain = { boltai: 0, beta: 0 };

async function boltAiGetConfig(env, configKey = BOLTAI_AI_CONFIG_KEY, visionModel = "glm-4.6v-flash", textModel = "glm-4.7-flash") {
  const defaults = { enabled: true, visionModel, textModel, updatedAt: null, keyLast4: null };
  try {
    const raw = await env.KV.get(configKey);
    if (!raw) return defaults;
    return { ...defaults, ...JSON.parse(raw) };
  } catch { return defaults; }
}
function boltAiSecret(env) { return env.BOLTAI_AI_SECRET || env.AI_KEY_SECRET || null; }
async function boltAiAesKey(env) {
  const secret = boltAiSecret(env);
  if (!secret) return null;
  const digest = await crypto.subtle.digest("SHA-256", enc.encode(secret));
  return crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}
async function boltAiStoreKey(env, cfg, apiKey) {
  cfg.keyLast4 = apiKey.slice(-4);
  const aes = await boltAiAesKey(env);
  if (aes) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, aes, enc.encode(apiKey));
    cfg.keyEnc = { iv: b64url(iv), ct: b64url(new Uint8Array(ct)) };
    delete cfg.keyPlain;
  } else {
    cfg.keyPlain = apiKey; // see storage posture comment above
    delete cfg.keyEnc;
  }
}
async function boltAiReadKey(env, cfg) {
  if (cfg.keyEnc) {
    const aes = await boltAiAesKey(env);
    if (!aes) return null;
    try {
      const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64urlDecode(cfg.keyEnc.iv) }, aes, b64urlDecode(cfg.keyEnc.ct));
      return dec.decode(pt);
    } catch { return null; }
  }
  return cfg.keyPlain || null;
}
function boltAiSanitizeField(v, max = 64) {
  return String(v ?? "").replace(/[^A-Za-z0-9._\- ]/g, "").slice(0, max).trim();
}
// Admin notification: deduped same user+code within 15 min (count/lastTs),
// capped at 200, NEVER any prompt/image/key content. Both brains share this
// list; Beta entries carry brain:"beta" and a beta_-prefixed code so admin
// can tell them apart from BoltAi entries (brain:"boltai", unprefixed).
async function boltAiNotifyAdmin(env, user, code, app, version, brain = "boltai") {
  try {
    const now = Date.now();
    const raw = await env.KV.get(BOLTAI_AI_NOTIF_KEY);
    const list = raw ? JSON.parse(raw) : [];
    let safeCode = boltAiSanitizeField(code, 48) || "ai_failure";
    if (brain === "beta" && !safeCode.startsWith("beta_")) safeCode = `beta_${safeCode}`;
    const existing = list.find((n) => n.username === user.username && n.code === safeCode && (n.brain || "boltai") === brain && now - n.lastTs < 15 * 60 * 1000);
    if (existing) {
      if (now - existing.lastTs < 60 * 1000) return; // save KV writes on bursts
      existing.count = (existing.count || 1) + 1;
      existing.lastTs = now;
      existing.ts = new Date(now).toISOString();
      existing.read = false;
    } else {
      list.unshift({
        id: randomId("ntf"), ts: new Date(now).toISOString(), lastTs: now,
        username: user.username, code: safeCode, brain,
        app: boltAiSanitizeField(app) || null, version: boltAiSanitizeField(version, 32) || null,
        count: 1, read: false,
      });
    }
    await env.KV.put(BOLTAI_AI_NOTIF_KEY, JSON.stringify(list.slice(0, 200)));
  } catch { /* notification must never break the AI response path */ }
}
function boltAiValidateMessages(messages, allowTools = false) {
  if (!Array.isArray(messages) || messages.length < 1 || messages.length > 64) return "messages must be an array of 1-64 items";
  const roles = allowTools ? ["system", "user", "assistant", "tool"] : ["system", "user", "assistant"];
  for (const m of messages) {
    if (!m || !roles.includes(m.role)) return `each message needs role ${roles.join("/")}`;
    if (allowTools && m.tool_calls !== undefined) {
      // Assistant tool-call turn: bounded passthrough, content may be null.
      if (!Array.isArray(m.tool_calls) || m.tool_calls.length < 1 || m.tool_calls.length > 16) return "tool_calls must be an array of 1-16 items";
      if (JSON.stringify(m.tool_calls).length > 20000) return "tool_calls too large";
      if (m.content === null || m.content === undefined) continue;
    }
    if (allowTools && m.role === "tool" && m.tool_call_id !== undefined
        && (typeof m.tool_call_id !== "string" || m.tool_call_id.length > 128)) return "invalid tool_call_id";
    if (typeof m.content === "string") {
      if (m.content.length > 200000) return "message content too large";
    } else if (Array.isArray(m.content)) {
      if (m.content.length < 1 || m.content.length > 8) return "content parts must be 1-8";
      for (const part of m.content) {
        if (!part || typeof part !== "object") return "invalid content part";
        if (part.type === "text") {
          if (typeof part.text !== "string" || part.text.length > 50000) return "invalid text part";
        } else if (part.type === "image_url") {
          const u = part.image_url && part.image_url.url;
          if (typeof u !== "string" || u.length > 6 * 1024 * 1024) return "invalid image_url part";
          if (!/^data:image\/(png|jpeg|jpg|webp|gif);base64,/.test(u) && !/^https:\/\//.test(u)) return "image_url must be a data:image URI or https URL";
        } else return "unsupported content part type";
      }
    } else return "message content must be string or parts array";
  }
  return null;
}
// BoltAi Beta tools/tool_choice: passthrough only, shape/size bounded so a
// client cannot smuggle an unbounded payload upstream. Returns
// {code, message} or null. Tool definitions themselves are not interpreted.
function boltAiValidateTools(body) {
  if ("tools" in body && body.tools !== undefined) {
    if (!Array.isArray(body.tools) || body.tools.length < 1 || body.tools.length > 64)
      return { code: "invalid_tools", message: "tools must be an array of 1-64 items" };
    for (const t of body.tools)
      if (!t || typeof t !== "object" || Array.isArray(t)) return { code: "invalid_tools", message: "each tool must be an object" };
    if (JSON.stringify(body.tools).length > 100000) return { code: "invalid_tools", message: "tools too large" };
  }
  if ("tool_choice" in body && body.tool_choice !== undefined) {
    const tc = body.tool_choice;
    const okString = typeof tc === "string" && ["auto", "none", "required"].includes(tc);
    const okObject = !!tc && typeof tc === "object" && !Array.isArray(tc) && JSON.stringify(tc).length <= 2000;
    if (!okString && !okObject) return { code: "invalid_tool_choice", message: "tool_choice must be auto/none/required or an object" };
  }
  return null;
}
async function handleBoltAiRoutes(request, env, url, path, method) {
  const isAi = path.startsWith("/api/boltai/ai/");
  const isBeta = path.startsWith("/api/boltai/beta/");
  const isAdminAi = path === "/api/boltai/admin/ai";
  const isAdminBeta = path === "/api/boltai/admin/beta";
  const isAdminNotif = path === "/api/boltai/admin/notifications" || path === "/api/boltai/admin/notifications/read";
  if (!isAi && !isBeta && !isAdminAi && !isAdminBeta && !isAdminNotif) return null;
  const auth = await requireAuth(request, env);
  if (!auth) return errorResponse(401, "unauthorized", "Login required");
  const admin = requireAdmin(auth); // role from server account record only
  // One descriptor per brain: everything below is shared logic, but config
  // key, usage counters, caps, upstream and display label never mix.
  const brain = (isBeta || isAdminBeta)
    ? { id: "beta", label: "BoltAi Beta", base: BOLTAI_BETA_BASE, models: [BOLTAI_BETA_MODEL], configKey: BOLTAI_BETA_CONFIG_KEY, usagePrefix: "boltai:beta:usage", userCap: BOLTAI_BETA_USER_DAILY_CAP, adminCap: BOLTAI_BETA_ADMIN_DAILY_CAP, visionModel: BOLTAI_BETA_MODEL, textModel: BOLTAI_BETA_MODEL }
    : { id: "boltai", label: "BoltAi", base: BOLTAI_AI_BASE, models: BOLTAI_AI_MODELS, configKey: BOLTAI_AI_CONFIG_KEY, usagePrefix: "boltai:ai:usage", userCap: BOLTAI_AI_USER_DAILY_CAP, adminCap: BOLTAI_AI_ADMIN_DAILY_CAP, visionModel: "glm-4.6v-flash", textModel: "glm-4.7-flash" };
  const cfg = await boltAiGetConfig(env, brain.configKey, brain.visionModel, brain.textModel);
  if (brain.id === "beta") { cfg.visionModel = BOLTAI_BETA_MODEL; cfg.textModel = BOLTAI_BETA_MODEL; } // single fixed model
  const configured = !!(cfg.keyEnc || cfg.keyPlain);
  const route = isBeta ? "/api/boltai/beta" : "/api/boltai/ai";

  if (path === `${route}/status` && method === "GET") {
    return jsonResponse({ ok: true, enabled: !!cfg.enabled, configured, visionModel: cfg.visionModel, textModel: cfg.textModel, admin: !!admin });
  }

  if (path === `${route}/report-failure` && method === "POST") {
    let body = {};
    try { body = await readJson(request); } catch { return errorResponse(400, "invalid_json", "Invalid JSON"); }
    // Only sanitized code/app/version are accepted; any prompt/image fields are ignored, never stored.
    await boltAiNotifyAdmin(env, auth.user, body.code || "client_failure", body.app, body.version, brain.id);
    return jsonResponse({ ok: true, reported: true });
  }

  if (path === `${route}/chat` && method === "POST") {
    let body = {};
    try { body = await readJson(request); } catch { return errorResponse(400, "invalid_json", "Invalid JSON"); }
    const app = boltAiSanitizeField(body.app), version = boltAiSanitizeField(body.version, 32);
    const fail = async (status, code, message) => {
      await boltAiNotifyAdmin(env, auth.user, code, app, version, brain.id);
      return errorResponse(status, code, message);
    };
    const model = body.model || cfg.visionModel;
    if (!brain.models.includes(model)) return errorResponse(400, "model_not_allowed", "Model not allowed");
    const invalid = boltAiValidateMessages(body.messages, brain.id === "beta");
    if (invalid) return errorResponse(400, "invalid_messages", invalid);
    if (brain.id === "beta") {
      const invalidTools = boltAiValidateTools(body);
      if (invalidTools) return errorResponse(400, invalidTools.code, invalidTools.message);
    }
    if (!cfg.enabled) return fail(503, "ai_disabled", `${brain.label} is disabled by admin`);
    const apiKey = configured ? await boltAiReadKey(env, cfg) : null;
    if (!apiKey) return fail(503, "not_configured", `${brain.label} is not configured yet`);
    // Per-user daily quota (UTC). One KV write per attempted upstream call.
    const day = new Date().toISOString().slice(0, 10);
    const usageKey = `${brain.usagePrefix}:${day}:${auth.user.id}`;
    const used = Number(await env.KV.get(usageKey)) || 0;
    const cap = admin ? brain.adminCap : brain.userCap;
    if (used >= cap) return fail(429, "ai_quota", `${brain.label} daily limit reached`);
    if (boltAiInflightByBrain[brain.id] >= BOLTAI_AI_MAX_INFLIGHT) return fail(429, "ai_busy_or_limit", `${brain.label} is busy, try again in a moment`);
    await env.KV.put(usageKey, String(used + 1), { expirationTtl: 60 * 60 * 48 });
    const temperature = Math.min(2, Math.max(0, Number(body.temperature ?? 0.7) || 0));
    const maxTokens = Math.min(8192, Math.max(64, Number(body.max_tokens ?? 2048) || 2048));
    const payload = { model, messages: body.messages, temperature, max_tokens: maxTokens };
    if (brain.id === "beta") { // tools passthrough, already size-validated
      if ("tools" in body && body.tools !== undefined) payload.tools = body.tools;
      if ("tool_choice" in body && body.tool_choice !== undefined) payload.tool_choice = body.tool_choice;
    }
    boltAiInflightByBrain[brain.id]++;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 90000);
      let upstream;
      try {
        upstream = await fetch(`${brain.base}/chat/completions`, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });
      } finally { clearTimeout(timer); }
      const text = await upstream.text();
      let data = null;
      try { data = JSON.parse(text); } catch { /* handled below */ }
      if (upstream.ok && data) return jsonResponse(data, 200);
      if (upstream.status === 401 || upstream.status === 403) return fail(502, "ai_auth_failed", `${brain.label} API key was rejected`);
      if (upstream.status === 429) return fail(429, "ai_busy_or_limit", `${brain.label} is busy or its free limit is reached`);
      return fail(502, "ai_upstream_error", `${brain.label} upstream error (${upstream.status})`);
    } catch (e) {
      if (e && e.name === "AbortError") return fail(504, "ai_timeout", `${brain.label} timed out`);
      return fail(502, "ai_upstream_error", `${brain.label} could not be reached`);
    } finally { boltAiInflightByBrain[brain.id]--; }
  }

  if (isAdminAi || isAdminBeta || isAdminNotif) {
    if (!admin) return errorResponse(403, "forbidden", "Admin required");
    if ((isAdminAi || isAdminBeta) && method === "GET") {
      const day = new Date().toISOString().slice(0, 10);
      let usageToday = 0;
      try {
        const list = await env.KV.list({ prefix: `${brain.usagePrefix}:${day}:` });
        for (const k of list.keys) usageToday += Number(await env.KV.get(k.name)) || 0;
      } catch { /* usage is best-effort */ }
      return jsonResponse({
        ok: true, enabled: !!cfg.enabled, configured,
        maskedKey: configured && cfg.keyLast4 ? `••••${cfg.keyLast4}` : null,
        encrypted: !!cfg.keyEnc, visionModel: cfg.visionModel, textModel: cfg.textModel,
        updatedAt: cfg.updatedAt, usageToday,
      });
    }
    if ((isAdminAi || isAdminBeta) && method === "PUT") {
      let body = {};
      try { body = await readJson(request); } catch { return errorResponse(400, "invalid_json", "Invalid JSON"); }
      if ("visionModel" in body && !brain.models.includes(body.visionModel)) return errorResponse(400, "model_not_allowed", "visionModel not allowed");
      if ("textModel" in body && !brain.models.includes(body.textModel)) return errorResponse(400, "model_not_allowed", "textModel not allowed");
      if ("enabled" in body) cfg.enabled = !!body.enabled;
      if ("visionModel" in body) cfg.visionModel = body.visionModel;
      if ("textModel" in body) cfg.textModel = body.textModel;
      if (body.clearKey === true) { delete cfg.keyEnc; delete cfg.keyPlain; cfg.keyLast4 = null; }
      else if (typeof body.apiKey === "string" && body.apiKey.trim()) {
        const key = body.apiKey.trim();
        if (key.length < 10 || key.length > 512 || /\s/.test(key)) return errorResponse(400, "invalid_key", "API key looks invalid");
        await boltAiStoreKey(env, cfg, key);
      }
      cfg.updatedAt = new Date().toISOString();
      cfg.updatedBy = auth.user.username;
      await env.KV.put(brain.configKey, JSON.stringify(cfg));
      const nowConfigured = !!(cfg.keyEnc || cfg.keyPlain);
      let usageToday = 0;
      try {
        const day = new Date().toISOString().slice(0, 10);
        const list = await env.KV.list({ prefix: `${brain.usagePrefix}:${day}:` });
        for (const k of list.keys) usageToday += Number(await env.KV.get(k.name)) || 0;
      } catch { /* usage is best-effort */ }
      return jsonResponse({
        ok: true, enabled: !!cfg.enabled, configured: nowConfigured,
        maskedKey: nowConfigured && cfg.keyLast4 ? `••••${cfg.keyLast4}` : null,
        encrypted: !!cfg.keyEnc, visionModel: cfg.visionModel, textModel: cfg.textModel, updatedAt: cfg.updatedAt, usageToday,
      });
    }
    if (path === "/api/boltai/admin/notifications" && method === "GET") {
      const raw = await env.KV.get(BOLTAI_AI_NOTIF_KEY);
      const list = raw ? JSON.parse(raw) : [];
      return jsonResponse({ ok: true, notifications: list, unread: list.filter((n) => !n.read).length });
    }
    if (path === "/api/boltai/admin/notifications/read" && method === "POST") {
      let body = {};
      try { body = await readJson(request); } catch { return errorResponse(400, "invalid_json", "Invalid JSON"); }
      const raw = await env.KV.get(BOLTAI_AI_NOTIF_KEY);
      const list = raw ? JSON.parse(raw) : [];
      const ids = Array.isArray(body.ids) ? new Set(body.ids.map(String)) : null;
      for (const n of list) if (body.all === true || (ids && ids.has(n.id))) n.read = true;
      await env.KV.put(BOLTAI_AI_NOTIF_KEY, JSON.stringify(list));
      return jsonResponse({ ok: true, unread: list.filter((n) => !n.read).length });
    }
    return errorResponse(405, "method_not_allowed", "Method not allowed");
  }
  return errorResponse(404, "not_found", `No route for ${method} ${path}`);
}

// ---------- Durable Object: WebSocket relay ----------
export class RelayRoom { constructor(state, env) { this.state = state; this.env = env; this.clients = new Set(); } async fetch(request) { if (request.headers.get("upgrade") !== "websocket") return new Response("Expected websocket", { status: 426 }); const pair = new WebSocketPair(); const client = pair[0]; const server = pair[1]; server.accept(); this.clients.add(server); server.addEventListener("message", (event) => { for (const ws of this.clients) { if (ws !== server) { try { ws.send(event.data); } catch {} } } }); const cleanup = () => this.clients.delete(server); server.addEventListener("close", cleanup); server.addEventListener("error", cleanup); return new Response(null, { status: 101, webSocket: client }); } }

// ---------- main worker ----------
export default { async fetch(request, env, ctx) { const url = new URL(request.url); const path = url.pathname; const method = request.method.toUpperCase(); try { if (method === "OPTIONS") return new Response(null, { headers: { "access-control-allow-origin": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS", "access-control-allow-headers": "content-type,authorization" } });
      if (path === "/" || path === "/health" || path === "/api/health") { const cfg = await getConfig(env); if ((request.headers.get("accept") || "").includes("text/html") && path === "/") return htmlResponse(page(cfg.appName, `<h1>${escapeHtml(cfg.appName)}</h1><p class="muted">Backup backend online. Version <code>${APP_VERSION}</code></p><p><a href="/admin">Admin</a> · <a href="/api/health">Health JSON</a> · <a href="/api/docs">API docs</a></p>`)); return jsonResponse({ ok: true, service: "hypercore-backup", version: APP_VERSION, storage: env.KV ? "kv" : "none", time: new Date().toISOString(), node: cfg.nodeName }); }
      if (path === "/api/docs") return jsonResponse({ ok: true, version: APP_VERSION, endpoints: ["GET /api/health", "POST /api/auth/register", "POST /api/auth/login", "GET /api/auth/me", "GET /api/users", "GET /api/gen1", "POST /api/gen1", "POST /api/gen1/verification", "POST /api/gen1/send-message", "POST /api/relay/send", "POST /api/chat", "GET /api/sessions", "GET /api/agents", "POST /api/send", "GET /api/files", "POST /api/files", "GET /api/livechat", "GET /api/clustermap", "GET /api/admin/release", "WS /relay/:room", "GET /api/boltai/ai/status", "POST /api/boltai/ai/chat", "POST /api/boltai/ai/report-failure", "GET/PUT /api/boltai/admin/ai", "GET /api/boltai/beta/status", "POST /api/boltai/beta/chat", "POST /api/boltai/beta/report-failure", "GET/PUT /api/boltai/admin/beta", "GET /api/boltai/admin/notifications"] });
      if (path === "/admin") return htmlResponse(page("Admin", `<h1>Hyper-Core Admin</h1><p class="muted">Use the API or your main BoltAI app. First registered account is admin.</p><p><input id="t" placeholder="Admin bearer token"> <button onclick="load()">Load</button></p><pre id="out"></pre><script>async function load(){const r=await fetch('/api/admin/stats',{headers:{authorization:'Bearer '+document.getElementById('t').value}});document.getElementById('out').textContent=await r.text()}<\/script>`));
      if (path.startsWith("/relay/")) { if (!env.RELAY) return errorResponse(501, "relay_not_configured", "Durable Object binding RELAY is not configured"); let segment = ""; try { segment = decodeURIComponent(path.slice("/relay/".length)); } catch { return errorResponse(400, "invalid_room", "Invalid relay room"); } const room = url.searchParams.get("room") || (segment === "ws" ? "" : segment); if (!/^[A-Za-z0-9_-]{3,64}$/.test(room)) return errorResponse(400, "invalid_room", "Invalid relay room"); const id = env.RELAY.idFromName(room); return env.RELAY.get(id).fetch(request); }
      if (path === "/api/files" && method === "GET") { const auth = await requireAuth(request, env); if (!auth) return errorResponse(401, "unauthorized", "Login required"); const list = await env.KV.list({ prefix: `file:${auth.user.id}:` }); const files = []; for (const key of list.keys) { const raw = await env.KV.get(key.name); if (raw) files.push(JSON.parse(raw)); } return jsonResponse({ ok: true, files }); }
      if (path === "/api/files" && method === "POST") { const auth = await requireAuth(request, env); if (!auth) return errorResponse(401, "unauthorized", "Login required"); const body = await readJson(request); const file = { id: randomId("file"), name: String(body.name || "untitled"), size: Number(body.size || 0), type: String(body.type || "application/octet-stream"), contentBase64: body.contentBase64 || null, createdAt: new Date().toISOString(), ownerId: auth.user.id }; await env.KV.put(`file:${auth.user.id}:${file.id}`, JSON.stringify(file)); return jsonResponse({ ok: true, file: { ...file, contentBase64: undefined } }, 201); }

      if (path === "/api/auth/register" && method === "POST") { const cfg = await getConfig(env); const count = await userCount(env); if (!cfg.allowRegistration && count > 0) return errorResponse(403, "registration_closed", "Registration is closed"); const body = await readJson(request); const username = String(body.username || "").trim(); const email = String(body.email || "").trim().toLowerCase(); const password = String(body.password || ""); if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(username)) return errorResponse(400, "invalid_username", "Username must be 3-32 chars: letters, numbers, _ . -"); if (password.length < 8) return errorResponse(400, "weak_password", "Password must be at least 8 characters"); if (await getUserByUsername(env, username)) return errorResponse(409, "username_taken", "Username already taken"); if (email) { const existing = await env.KV.get(`user:email:${email}`); if (existing) return errorResponse(409, "email_taken", "Email already registered"); } const salt = randomId("salt"); const user = { id: randomId("usr"), username, email: email || null, displayName: String(body.displayName || username), role: count === 0 ? "admin" : "user", disabled: false, salt, passwordHash: await hashPassword(password, salt), createdAt: new Date().toISOString(), lastLoginAt: null }; await saveUser(env, user); const token = await createSession(env, user); return jsonResponse({ ok: true, token, user: publicUser(user) }, 201); }
      if (path === "/api/auth/login" && method === "POST") { const body = await readJson(request); const identifier = String(body.username || body.email || "").trim(); let user = await getUserByUsername(env, identifier); if (!user && identifier.includes("@")) { const id = await env.KV.get(`user:email:${identifier.toLowerCase()}`); if (id) user = await getUserById(env, id); } if (!user || user.disabled) return errorResponse(401, "invalid_credentials", "Invalid username or password"); const hash = await hashPassword(String(body.password || ""), user.salt); if (!timingSafeEqual(hash, user.passwordHash)) return errorResponse(401, "invalid_credentials", "Invalid username or password"); user.lastLoginAt = new Date().toISOString(); await saveUser(env, user); const token = await createSession(env, user); return jsonResponse({ ok: true, token, user: publicUser(user) }); }
      if (path === "/api/auth/me" && method === "GET") { const auth = await requireAuth(request, env); if (!auth) return errorResponse(401, "unauthorized", "Login required"); return jsonResponse({ ok: true, user: publicUser(auth.user) }); }
      if (path === "/api/users" && method === "GET") { const auth = await requireAuth(request, env); if (!requireAdmin(auth)) return errorResponse(403, "forbidden", "Admin required"); const list = await env.KV.list({ prefix: "user:id:" }); const users = []; for (const key of list.keys) { const raw = await env.KV.get(key.name); if (raw) users.push(publicUser(JSON.parse(raw))); } return jsonResponse({ ok: true, users }); }
      if (path === "/api/livechat" && method === "GET") { const list = await env.KV.list({ prefix: "livechat:" }); const messages = []; for (const key of list.keys.slice(-100)) { const raw = await env.KV.get(key.name); if (raw) messages.push(JSON.parse(raw)); } return jsonResponse({ ok: true, messages }); }
      if (path === "/api/livechat" && method === "POST") { const auth = await requireAuth(request, env); if (!auth) return errorResponse(401, "unauthorized", "Login required"); const body = await readJson(request); const msg = { id: randomId("msg"), name: String(auth.user.displayName || auth.user.username || "member").slice(0, 60), text: String(body.text || "").slice(0, 2000), createdAt: new Date().toISOString() }; if (!msg.text) return errorResponse(400, "empty", "Message text required"); await env.KV.put(`livechat:${Date.now()}:${msg.id}`, JSON.stringify(msg), { expirationTtl: 60 * 60 * 24 * 30 }); return jsonResponse({ ok: true, message: msg }, 201); }

      if (path === "/api/clustermap" && method === "GET") { const cfg = await getConfig(env); return jsonResponse({ ok: true, nodes: [{ name: cfg.nodeName || "backup", url: url.origin, version: APP_VERSION, role: "backup", storage: "kv" }], relay: env.RELAY ? "durable-object" : "not-configured" }); }
      if ((path === "/api/gen1" || path === "/api/gen1/manifest") && method === "GET") { const _gen1 = await handleRestoredRoutes(request, env, url, "/api/gen1", method); if (_gen1) return _gen1; }
    if (path === "/api/gen1" && method === "GET") { const auth = await requireAuth(request, env); if (!auth) return errorResponse(401, "unauthorized", "Login required"); const list = await env.KV.list({ prefix: "gen1:" }); const items = []; for (const key of list.keys) { const raw = await env.KV.get(key.name); if (raw) items.push(JSON.parse(raw)); } return jsonResponse({ ok: true, items }); }
      if (path === "/api/gen1" && method === "POST") { const auth = await requireAuth(request, env); if (!auth) return errorResponse(401, "unauthorized", "Login required"); const body = await readJson(request); const item = { id: randomId("gen1"), ownerId: auth.user.id, name: String(body.name || "Gen1 bot"), phone: String(body.phone || ""), status: "pending", createdAt: new Date().toISOString(), data: body.data || {} }; await env.KV.put(`gen1:${item.id}`, JSON.stringify(item)); return jsonResponse({ ok: true, item }, 201); }
      if (path === "/api/gen1/verification" && method === "POST") { const body = await readJson(request); const expected = env.GEN1_VERIFICATION_CODE || "2026"; const ok = String(body.code || "") === String(expected); return jsonResponse({ ok, verified: ok }); }
      if (path === "/api/gen1/send-message" && method === "POST") { const auth = await requireAuth(request, env); if (!auth) return errorResponse(401, "unauthorized", "Login required"); const body = await readJson(request); if (env.GEN1_BOT_TOKEN && body.chatId) { const r = await fetch(`https://api.telegram.org/bot${env.GEN1_BOT_TOKEN}/sendMessage`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ chat_id: body.chatId, text: String(body.text || "") }) }); const data = await r.json().catch(() => ({})); return jsonResponse({ ok: r.ok, provider: "telegram", data }); } return jsonResponse({ ok: true, queued: true, note: "GEN1_BOT_TOKEN not configured; message stored only", message: { to: body.to || body.chatId || null, text: String(body.text || "") } }); }
      if (path === "/api/relay/send" && method === "POST") { const auth = await requireAuth(request, env); if (!auth) return errorResponse(401, "unauthorized", "Login required"); const body = await readJson(request); const cfg = await getConfig(env); const target = body.url || cfg.workerRelayUrl; if (!target) return jsonResponse({ ok: true, queued: true, note: "No relay URL configured" }); const r = await fetch(target, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body.payload || body) }); const text = await r.text(); return jsonResponse({ ok: r.ok, status: r.status, body: text.slice(0, 4000) }); }

      if (path === "/api/chat" && method === "POST") { const auth = await requireAuth(request, env); if (!auth) return errorResponse(401, "unauthorized", "Login required"); const body = await readJson(request); const cfg = await getConfig(env); const messages = Array.isArray(body.messages) ? body.messages : [{ role: "user", content: String(body.message || body.prompt || "") }]; if (cfg.aiGatewayUrl) { const headers = { "content-type": "application/json" }; if (env.AI_GATEWAY_TOKEN) headers.authorization = `Bearer ${env.AI_GATEWAY_TOKEN}`; const r = await fetch(cfg.aiGatewayUrl, { method: "POST", headers, body: JSON.stringify({ model: body.model || cfg.aiGatewayModel, messages }) }); const data = await r.json().catch(async () => ({ text: await r.text() })); return jsonResponse({ ok: r.ok, provider: "ai-gateway", model: body.model || cfg.aiGatewayModel, data }); } const last = messages[messages.length - 1]?.content || ""; return jsonResponse({ ok: true, provider: "fallback", model: cfg.aiGatewayModel, reply: `Backup node received: ${String(last).slice(0, 500)}` }); }
      if (path === "/api/sessions" && method === "GET") { const auth = await requireAuth(request, env); if (!auth) return errorResponse(401, "unauthorized", "Login required"); const list = await env.KV.list({ prefix: "session:" }); return jsonResponse({ ok: true, sessions: list.keys.map((k) => ({ id: k.name.replace("session:", ""), expiration: k.expiration || null })) }); }
      if (path === "/api/agents" && method === "GET") { const auth = await requireAuth(request, env); if (!auth) return errorResponse(401, "unauthorized", "Login required"); const list = await env.KV.list({ prefix: "agent:" }); const agents = []; for (const key of list.keys) { const raw = await env.KV.get(key.name); if (raw) agents.push(JSON.parse(raw)); } if (!agents.length) agents.push({ id: "backup-agent", name: "Hyper-Core Backup Agent", status: "online", version: APP_VERSION }); return jsonResponse({ ok: true, agents }); }
      if (path === "/api/send" && method === "POST") { const auth = await requireAuth(request, env); if (!auth) return errorResponse(401, "unauthorized", "Login required"); const body = await readJson(request); const cfg = await getConfig(env); if (cfg.aiGatewayUrl) { const headers = { "content-type": "application/json" }; if (env.AI_GATEWAY_TOKEN) headers.authorization = `Bearer ${env.AI_GATEWAY_TOKEN}`; const r = await fetch(cfg.aiGatewayUrl, { method: "POST", headers, body: JSON.stringify({ model: cfg.aiGatewayModel, messages: [{ role: "user", content: String(body.message || body.prompt || "") }] }) }); const data = await r.json().catch(() => ({})); return jsonResponse({ ok: r.ok, data }); } return jsonResponse({ ok: true, queued: true, reply: "AI gateway not configured on backup node" }); }
      if (path === "/api/admin/stats" && method === "GET") { const auth = await requireAuth(request, env); if (!requireAdmin(auth)) return errorResponse(403, "forbidden", "Admin required"); return jsonResponse({ ok: true, version: APP_VERSION, users: await userCount(env), config: await getConfig(env) }); }
      if (path === "/api/admin/config" && method === "POST") { const auth = await requireAuth(request, env); if (!requireAdmin(auth)) return errorResponse(403, "forbidden", "Admin required"); const body = await readJson(request); const allowed = ["appName", "allowRegistration", "aiGatewayUrl", "aiGatewayModel", "workerRelayUrl", "nodeName"]; const patch = {}; for (const key of allowed) if (key in body) patch[key] = body[key]; return jsonResponse({ ok: true, config: await setConfig(env, patch) }); }
      if (path === "/api/admin/release" && method === "GET") return jsonResponse({ ok: true, version: APP_VERSION, file: "worker.js", pasteReady: true, bindings: ["KV", "RELAY optional"] });
      { const _boltai = await handleBoltAiRoutes(request, env, url, path, method); if (_boltai) return _boltai; }
      { const _restored = await handleRestoredRoutes(request, env, url, path, method); if (_restored) return _restored; }
    return errorResponse(404, "not_found", `No route for ${method} ${path}`);
    } catch (error) { console.error(error); return errorResponse(500, "internal_error", String(error && error.message ? error.message : error)); } } };
