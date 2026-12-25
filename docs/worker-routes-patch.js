// Bolt AI Worker restored routes — insert into the DEPLOYED long-hall-50c4
// Worker. Do NOT replace the deployed Worker with HyperCore-worker-v2-paste.js:
// the deployed variant owns current auth, LiveChat, admin, Cluster Map root,
// RelayRoom, KV bindings, accounts, and history.
//
// Integration in the existing fetch handler, immediately before final 404:
//
//   const restored = await handleRestoredRoutes(req, env, {
//     path, url, user: a, json, err,
//   });
//   if (restored) return restored;
//
// Adapt only names if needed:
//   user = authenticated account object, or { user: account }, or null
//   json(object, status?) and err(message, status?) = existing helpers
//   env.KV = existing KV binding (do not rename/recreate it)
//
// KV write budget:
//   latest/gen1/skills GET/announcement GET/sync GET = 0 writes
//   sync PUT = 0 writes when byte-identical, otherwise exactly 1
//   skills/release/announcement admin publish = exactly 1 each
//   Existing LiveChat remains 1 write/message in deployed code; see deploy
//   notes for the daily budget and required guest-posting lock.

const BOLT_PAGES_LATEST = 'https://masterqc819.github.io/boltai-files/latest.json';
const BOLT_PAGES_GEN1 = 'https://masterqc819.github.io/boltai-files/gen1/latest.json';

function restoredUser(ctx) {
  const u = ctx && ctx.user;
  return (u && u.user) ? u.user : (u || null);
}

function restoredJsonResponse(text, status = 200) {
  return new Response(text, {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'access-control-allow-origin': '*',
      'cache-control': 'public, max-age=300',
    },
  });
}

async function fetchPagesJson(url) {
  const r = await fetch(url, {
    headers: { accept: 'application/json' },
    cf: { cacheTtl: 300, cacheEverything: true },
  });
  if (!r.ok) throw new Error('GitHub Pages manifest HTTP ' + r.status);
  return await r.json();
}

async function handleRestoredRoutes(req, env, ctx) {
  const path = String((ctx && ctx.path) || new URL(req.url).pathname)
    .replace(/\/+$/, '') || '/';
  const json = ctx.json;
  const err = ctx.err;
  const a = restoredUser(ctx);
  const isAdmin = !!(a && a.role === 'admin');

  // ---- Sync brain: authenticated, per-account, one deduped KV write ----
  if (['/api/sync', '/sync', '/boltai/sync', '/api/boltai/sync'].includes(path)) {
    if (!a) return err('unauthorized', 401);
    const accountId = String(a.id || a.username || '');
    if (!accountId) return err('unauthorized', 401);
    const key = 'sync:' + accountId;
    if (req.method === 'GET') {
      const v = await env.KV.get(key);
      if (!v) return err('no sync yet', 404);
      return restoredJsonResponse(v);
    }
    if (req.method === 'PUT' || req.method === 'POST') {
      const text = await req.text();
      if (text.length > 5 * 1024 * 1024) return err('bundle too large (5MB)', 413);
      try { JSON.parse(text); } catch { return err('invalid JSON', 400); }
      const existing = await env.KV.get(key);
      if (existing === text) {
        return json({ ok: true, bytes: text.length, unchanged: true, kvWrites: 0 });
      }
      await env.KV.put(key, text);
      return json({ ok: true, bytes: text.length, unchanged: false, kvWrites: 1 });
    }
    return err('method not allowed', 405);
  }

  // ---- Skills marketplace: public read, admin-role-only publish ----
  if (path === '/api/skills' || path === '/boltai/skills/index.json') {
    if (req.method === 'GET') {
      const v = await env.KV.get('skills:index');
      return v ? restoredJsonResponse(v) : json({ ok: true, skills: [] });
    }
    if (req.method === 'PUT' || req.method === 'POST') {
      if (!isAdmin) return err('Admin required', 403);
      const text = await req.text();
      if (text.length > 1024 * 1024) return err('skills index too large (1MB)', 413);
      try { JSON.parse(text); } catch { return err('invalid JSON', 400); }
      await env.KV.put('skills:index', text);
      return json({ ok: true, kvWrites: 1 });
    }
    return err('method not allowed', 405);
  }

  // ---- Latest app release: admin KV override, else current Pages manifest.
  // No KV write on read; Pages remains the fallback/source of truth until an
  // admin deliberately publishes an override.
  if (path === '/api/boltai/latest' && req.method === 'GET') {
    const override = await env.KV.get('config:release');
    if (override) return restoredJsonResponse(override);
    try {
      const manifest = await fetchPagesJson(BOLT_PAGES_LATEST);
      const app = manifest.app || manifest;
      return json({
        ok: true,
        version: String(app.version || ''),
        versionCode: Number(app.versionCode || 0),
        apkUrl: String(app.apkUrl || app.apk_url || ''),
        apk_url: String(app.apk_url || app.apkUrl || ''),
        sha256: String(app.sha256 || ''),
        bytes: Number(app.bytes || 0),
        changelog: String(app.changelog || ''),
        mandatory: !!app.mandatory,
        source: 'github-pages',
      });
    } catch (e) {
      return err('latest manifest unavailable: ' + (e.message || e), 502);
    }
  }
  if (path === '/api/boltai/admin/release' && req.method === 'POST') {
    if (!isAdmin) return err('Admin required', 403);
    const b = await req.json().catch(() => ({}));
    const release = {
      ok: true,
      version: String(b.version || ''),
      versionCode: Number(b.versionCode || 0),
      apkUrl: String(b.apkUrl || b.apk_url || ''),
      apk_url: String(b.apk_url || b.apkUrl || ''),
      sha256: String(b.sha256 || ''),
      changelog: String(b.changelog || ''),
      mandatory: !!b.mandatory,
      publishedMs: Date.now(),
      source: 'worker-admin',
    };
    if (!release.version || !release.apkUrl || !release.versionCode) {
      return err('version, versionCode and apkUrl required', 400);
    }
    await env.KV.put('config:release', JSON.stringify(release));
    return json({ ok: true, release, kvWrites: 1 });
  }

  // ---- Gen1 split-zip manifest: proxy current Pages manifest, no KV write.
  if ((path === '/boltai/gen1/latest.json' || path === '/gen1/latest.json' ||
       path === '/api/boltai/gen1/latest.json') && req.method === 'GET') {
    try {
      const manifest = await fetchPagesJson(BOLT_PAGES_GEN1);
      return restoredJsonResponse(JSON.stringify(manifest));
    } catch (e) {
      return err('Gen1 manifest unavailable: ' + (e.message || e), 502);
    }
  }

  // ---- Announcement: public read (200/null when none), admin publish ----
  if (path === '/api/boltai/announcement' && req.method === 'GET') {
    const v = await env.KV.get('config:announcement');
    return json({ ok: true, announcement: v ? JSON.parse(v) : null });
  }
  if ((path === '/api/boltai/announcement' ||
       path === '/api/boltai/admin/announce') && req.method === 'POST') {
    if (!isAdmin) return err('Admin required', 403);
    const b = await req.json().catch(() => ({}));
    const text = String(b.text || b.message || '').trim().slice(0, 500);
    if (!text) return err('text required', 400);
    const announcement = {
      id: String(b.id || ('ann_' + Date.now().toString(36))),
      text,
      title: String(b.title || '').slice(0, 120),
      url: String(b.url || '').slice(0, 500),
      atMs: Date.now(),
    };
    await env.KV.put('config:announcement', JSON.stringify(announcement));
    return json({ ok: true, announcement, kvWrites: 1 });
  }

  return null;
}
