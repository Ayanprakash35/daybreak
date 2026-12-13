// The online half of Daybreak: a locked box. It holds an encrypted copy of the brief and a queue
// of encrypted changes from your phone. It never sees the passphrase, the key, or anything readable.
//   Mac   (admin token): uploads the copy, collects the changes
//   Phone (sign-in token, derived from the passphrase): reads the copy, leaves changes
const TRIES = 20; // wrong sign-ins allowed per address per hour
const json = (v, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const sha = async s => btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))));
const same = (a, b) => { if (!a || !b || a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
const NAME = /^[a-z0-9-]{1,60}$/, ID = /^[a-z0-9-]{8,60}$/, PASSKEY = /^[\w-]{16,400}$/;

async function body(req, max) {
  const text = await req.text();
  if (text.length > max) throw Object.assign(new Error('Too large'), { status: 413 });
  try { return JSON.parse(text); } catch { throw Object.assign(new Error('Bad request'), { status: 400 }); }
}

async function sync(req, db, url) {
  const [, , what, name] = url.pathname.split('/'), method = req.method;
  const rows = (await db.prepare('SELECT k, v FROM meta').all()).results, meta = Object.fromEntries(rows.map(r => [r.k, r.v]));
  if (what === 'salt' && method === 'GET') return meta.salt ? json({ salt: meta.salt }) : json({ error: 'Not set up yet' }, 404);

  // Keys locked by a passkey. Safe to hand out: only that passkey's own secret opens them.
  if (what === 'passkey' && method === 'GET' && PASSKEY.test(name || '')) {
    const p = await db.prepare('SELECT data FROM passkeys WHERE id = ?').bind(name).first();
    return p ? json({ data: p.data }) : json({ error: 'That passkey is no longer set up. Use your passphrase.' }, 404);
  }

  const who = `${req.headers.get('CF-Connecting-IP') || '?'} ${Math.floor(Date.now() / 3600e3)}`;
  const fails = (await db.prepare('SELECT n FROM fails WHERE who = ?').bind(who).first())?.n || 0;
  if (fails >= TRIES) return json({ error: 'Too many wrong tries. Wait an hour.' }, 429);
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer /, ''), h = token && await sha(token);
  const mac = same(h, meta.admin), device = mac || same(h, meta.auth);
  if (!device) {
    if (token) await db.batch([db.prepare('DELETE FROM fails WHERE who NOT LIKE ?').bind(`% ${who.split(' ')[1]}`), db.prepare('INSERT INTO fails VALUES (?, 1) ON CONFLICT(who) DO UPDATE SET n = n + 1').bind(who)]);
    return json({ error: 'Wrong passphrase' }, 401);
  }

  if (mac) {
    if (what === 'setup' && method === 'POST') { // new passphrase: everything sealed with the old one goes
      const b = await body(req, 2000);
      if (typeof b.salt !== 'string' || typeof b.auth !== 'string') return json({ error: 'Bad request' }, 400);
      const put = (k, v) => db.prepare('INSERT OR REPLACE INTO meta VALUES (?, ?)').bind(k, v);
      await db.batch([db.prepare('DELETE FROM blobs'), db.prepare('DELETE FROM ops'), db.prepare('DELETE FROM passkeys'), put('salt', b.salt), put('auth', b.auth)]);
      return json({ ok: true });
    }
    if (what === 'blob' && method === 'PUT' && NAME.test(name)) {
      const b = await body(req, 1900000);
      await db.prepare('INSERT OR REPLACE INTO blobs VALUES (?, ?, ?)').bind(name, crypto.randomUUID(), String(b.data)).run();
      return json({ ok: true });
    }
    if (what === 'blob' && method === 'DELETE' && NAME.test(name)) { await db.prepare('DELETE FROM blobs WHERE name = ?').bind(name).run(); return json({ ok: true }); }
    if (what === 'ops' && method === 'GET') {
      const [, r] = await db.batch([db.prepare("INSERT OR REPLACE INTO meta VALUES ('seen', ?)").bind(String(Date.now())), db.prepare('SELECT id, data FROM ops ORDER BY n LIMIT 200')]);
      return json({ ops: r.results });
    }
    if (what === 'done' && method === 'POST') {
      const ids = (await body(req, 100000)).ids.filter(i => ID.test(i)).slice(0, 200);
      if (ids.length) await db.batch(ids.map(i => db.prepare('DELETE FROM ops WHERE id = ?').bind(i)));
      return json({ ok: true });
    }
  }

  if (what === 'blob' && method === 'GET' && NAME.test(name)) {
    const b = await db.prepare('SELECT ver, data FROM blobs WHERE name = ?').bind(name).first();
    if (!b) return json({ error: 'Nothing here yet' }, 404);
    return json({ ver: b.ver, seen: Number(meta.seen || 0), ...(url.searchParams.get('have') === b.ver ? {} : { data: b.data }) });
  }
  if (what === 'passkey' && method === 'POST') {
    const b = await body(req, 8000);
    if (!PASSKEY.test(b.id || '') || typeof b.data !== 'string') return json({ error: 'Bad request' }, 400);
    if ((await db.prepare('SELECT COUNT(*) AS n FROM passkeys').first()).n >= 20) return json({ error: 'Too many passkeys. Change the passphrase on your laptop to clear them.' }, 507);
    await db.prepare('INSERT OR REPLACE INTO passkeys VALUES (?, ?)').bind(b.id, b.data).run();
    return json({ ok: true });
  }
  if (what === 'passkey' && method === 'DELETE' && PASSKEY.test(name || '')) { await db.prepare('DELETE FROM passkeys WHERE id = ?').bind(name).run(); return json({ ok: true }); }
  if (what === 'ops' && method === 'POST') {
    const b = await body(req, 60000);
    if (!ID.test(b.id || '') || typeof b.data !== 'string') return json({ error: 'Bad request' }, 400);
    if ((await db.prepare('SELECT COUNT(*) AS n FROM ops').first()).n >= 500) return json({ error: 'Too many changes waiting for your laptop' }, 507);
    await db.prepare('INSERT OR IGNORE INTO ops (id, data) VALUES (?, ?)').bind(b.id, b.data).run();
    return json({ ok: true });
  }
  if (what === 'where' && method === 'GET' && /^[A-Z0-9]{3,8}$/.test(name || '')) { // live position, for when the laptop is shut in a bag
    for (const u of [`https://api.adsb.lol/v2/callsign/${name}`, `https://opendata.adsb.fi/api/v2/callsign/${name}`]) {
      try { const ac = ((await (await fetch(u, { headers: { 'User-Agent': 'daybreak' }, signal: AbortSignal.timeout(8000) })).json()).ac || []).find(a => Number.isFinite(a.lat)); if (ac) return json({ ac }); } catch {}
    }
    return json({ ac: null });
  }
  return json({ error: 'Not found' }, 404);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/sync/')) return env.ASSETS.fetch(req);
    try { return await sync(req, env.DB, url); } catch (e) { if (!e.status) console.error(e); return json({ error: e.status ? e.message : 'Something went wrong' }, e.status || 500); }
  },
};
