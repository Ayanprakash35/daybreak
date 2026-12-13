// Keeps the phone and iPad copy in step with this Mac. Everything is sealed here before it
// leaves; changes made on the phone arrive sealed and go through the same routes the page uses.
// data/cloud.json: { url, admin } from scripts/cloud-deploy.mjs, plus { key } once you set a passphrase.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA } from './config.js';
import { readJSON, writeJSON } from './store.js';
import { deriveKeys, hash, randomB64, seal, sealBytes, open, photoName } from '../public/crypt.js';

const FILE = 'cloud.json', LOG = 'cloud-state.json';
const WEEK = 7 * 86400e3, MAX_AGE = 30 * 86400e3;
// The only things a phone may ask this Mac to do.
const ALLOWED = [/^(POST) \/api\/(tasks|school|calendar|flights|layout|config|refresh|mail\/ignore)$/, /^(PATCH|DELETE) \/api\/(tasks|school|calendar|flights)\/[\w-]{1,60}$/];

const cfg = () => readJSON(process.env.DAYBREAK_CLOUD || FILE, {});
const log = { get: () => ({ applied: {}, photos: {}, ...readJSON(LOG, {}) }), set: patch => writeJSON(LOG, { ...log.get(), ...patch }, { secret: true }) };
let status = { at: null, error: '' }, lastSnap = '', running = false, again = false;

async function call(method, what, body) {
  const c = cfg();
  const r = await fetch(`${c.url}/sync/${what}`, { method, headers: { Authorization: `Bearer ${c.admin}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(30000) });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(out.error || `${r.status} from the online copy`);
  return out;
}

export const cloud = {
  status: () => ({ available: !!cfg().url, url: cfg().url || '', ready: !!cfg().key, ...status }),

  async setPassphrase(passphrase) {
    if (!cfg().url) throw Object.assign(new Error('Run scripts/cloud-deploy.mjs first'), { code: 400 });
    if (String(passphrase || '').length < 12) throw Object.assign(new Error('Use at least 12 characters'), { code: 400 });
    const salt = randomB64(16), { key, token } = await deriveKeys(String(passphrase), salt);
    await call('POST', 'setup', { salt, auth: await hash(token) });
    writeJSON(FILE, { ...cfg(), key }, { secret: true }); // the passphrase itself is never stored
    lastSnap = ''; log.set({ photos: {} });
  },

  /** One round: collect the phone's changes, apply them, send back a fresh copy. */
  async sync(routes, photoDir) {
    const { url, key } = cfg();
    if (!url || !key) return;
    if (running) { again = true; return; }
    running = true;
    try {
      const { ops } = await call('GET', 'ops');
      const done = [];
      for (const row of ops) { await apply(row, key, routes); done.push(row.id); }
      await push(key, routes);
      if (done.length) await call('POST', 'done', { ids: done }); // only after the copy that includes them is up
      await pushPhotos(key, routes, photoDir);
      status = { at: new Date().toISOString(), error: '' };
    } catch (e) { status = { ...status, error: e.name === 'TimeoutError' || e.message === 'fetch failed' ? 'Can’t reach the online copy right now' : e.message }; }
    finally { running = false; }
    if (again) { again = false; return cloud.sync(routes, photoDir); }
  },
};

async function apply(row, key, routes) {
  const { applied } = log.get();
  if (applied[row.id]) return; // seen before: the last round was cut off half way
  const note = r => { const all = log.get().applied, old = Date.now() - MAX_AGE; for (const k in all) if (all[k].at < old) delete all[k]; all[row.id] = { at: Date.now(), ...r }; log.set({ applied: all }); };
  let op;
  try { op = await open(key, `op-${row.id}`, row.data); } catch { return note({ error: 'unreadable' }); }
  try {
    // an item made on the phone is known there by its change id until the next copy arrives
    const target = String(op.path).replace(/[^/]+$/, last => applied[last]?.made || last);
    const call = `${op.method} ${target}`;
    if (!ALLOWED.some(r => r.test(call)) || !(op.at > Date.now() - MAX_AGE)) return note({ error: 'Not allowed' });
    if (target === '/api/refresh' && op.at < Date.now() - 2 * 3600e3) return note({});
    const exact = routes[call], cut = target.lastIndexOf('/');
    const handler = exact || routes[`${op.method} ${target.slice(0, cut)}/:id`];
    const out = await handler([JSON.stringify(op.body || {})], exact ? undefined : target.slice(cut + 1));
    note({ made: op.method === 'POST' && out?.id || undefined, error: out?.error });
  } catch (e) { note({ error: e.message.slice(0, 200) }); }
}

async function push(key, routes) {
  const get = async p => [p, await routes[`GET ${p}`]([])];
  const { applied } = log.get();
  const snap = {
    get: Object.fromEntries(await Promise.all(['/api/brief', '/api/photos', '/api/config', '/api/calendar', '/api/flights', '/api/ai-usage'].map(get))),
    applied: Object.fromEntries(Object.entries(applied).filter(([, v]) => v.at > Date.now() - WEEK).map(([k, v]) => [k, v.error || ''])),
  };
  const mark = crypto.createHash('sha256').update(JSON.stringify(snap)).digest('hex');
  if (mark === lastSnap) return;
  await call('PUT', 'blob/brief', { data: await seal(key, 'brief', snap) });
  lastSnap = mark;
}

/** Your own masthead photos, sealed one by one. Only new or changed ones are sent. */
async function pushPhotos(key, routes, dir) {
  const sent = log.get().photos, now = {};
  for (const p of await routes['GET /api/photos']([])) {
    const file = path.join(dir, decodeURIComponent(p.image.split('/').pop())), name = photoName(p.image), st = fs.statSync(file);
    if (st.size > 1300000) continue;
    now[name] = `${st.size}-${Math.round(st.mtimeMs)}`;
    if (sent[name] !== now[name]) await call('PUT', `blob/${name}`, { data: await sealBytes(key, name, fs.readFileSync(file)) });
  }
  for (const name of Object.keys(sent)) if (!now[name]) await call('DELETE', `blob/${name}`);
  if (JSON.stringify(sent) !== JSON.stringify(now)) log.set({ photos: now });
}

/** Changes whenever anything the page shows has changed. */
export function revision(...extra) {
  const files = ['brief.json', 'tasks.json', 'school.json', 'calendar.json', 'flights.json', 'state.json', '../config.json'];
  return crypto.createHash('sha1').update(files.map(f => { try { return fs.statSync(path.join(DATA, f)).mtimeMs; } catch { return 0; } }).concat(extra).join()).digest('hex').slice(0, 12);
}
