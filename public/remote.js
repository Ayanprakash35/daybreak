// Daybreak away from the Mac (phone, iPad). Stands in for the server: reads the sealed copy,
// opens it here, and leaves sealed changes for the Mac to pick up. Changes show straight away.
import { deriveKeys, open, seal, openBytes, photoName } from './crypt.js';
import * as passkey from './passkey.js';
import { clean, follow, trackable, AIRPORTS } from './track.js';

const $ = s => document.querySelector(s);
const store = { get(k) { try { return JSON.parse(localStorage.getItem('daybreak-' + k)); } catch { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem('daybreak-' + k) : localStorage.setItem('daybreak-' + k, JSON.stringify(v)); } catch {} } };
// With a passkey the keys last only as long as this window; otherwise the device keeps them.
const session = { get() { try { return JSON.parse(sessionStorage.getItem('daybreak-keys')); } catch { return null; } }, set(v) { try { v ? sessionStorage.setItem('daybreak-keys', JSON.stringify(v)) : sessionStorage.removeItem('daybreak-keys'); } catch {} } };
const remember = () => { const pk = !!store.get('passkey'); session.set(pk ? keys : null); store.set('keys', pk ? null : keys); };
let keys = store.get('keys') || session.get(), snap = null, ver = '', seen = 0, offline = false, waiting = store.get('waiting') || [], tracks = {}, tell = () => {};

async function call(method, what, body) {
  let r;
  try { r = await fetch(`/sync/${what}`, { method, headers: { Authorization: `Bearer ${keys.token}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(20000) }); offline = false; }
  catch { offline = true; throw new Error('You’re offline'); }
  const out = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(out.error || 'Something went wrong'), { status: r.status });
  return out;
}

// ---------------------------------------------------------------- unlocking
const findPasskey = async id => {
  const mine = store.get('passkey');
  if (mine?.id === id) return mine.data; // works with no signal too
  const r = await fetch(`/sync/passkey/${id}`).catch(() => { throw new Error('No connection. Try again in a moment.'); }), b = await r.json();
  if (!r.ok) throw new Error(b.error);
  store.set('passkey', { id, data: b.data });
  return b.data;
};
/** Newest copy if there's signal, otherwise the last one this device saw. */
async function load() {
  const last = store.get('copy');
  if (last && !snap) try { snap = await open(keys.key, 'brief', last.data); ver = last.ver; } catch {}
  try { await pull(); } catch (e) { if (e.status === 401 || !snap) throw e; }
}
async function touchIn() {
  const r = await passkey.unlock(findPasskey);
  keys = r.keys;
  try { await load(); } catch (e) { keys = null; if (e.status === 401) { store.set('passkey', null); throw new Error('The passphrase was changed. Enter the new one.'); } throw e; }
  remember();
}

async function ask(message = '') {
  document.body.classList.add('locked');
  const box = document.createElement('div'); box.className = 'lock';
  const can = passkey.supported(), mine = !!store.get('passkey');
  box.innerHTML = `<form><h1>Morning <em>Brief</em></h1>${can ? `<button type="button" class="lock-touch">Open with fingerprint or face</button>` : ''}
    <p class="lock-msg" role="alert"></p>${can ? `<details ${mine ? '' : 'open'}><summary>Use the passphrase</summary>` : ''}
    <input class="lock-user" name="username" autocomplete="username" value="Daybreak" readonly tabindex="-1" aria-hidden="true">
    <label>Passphrase <input name="password" type="password" autocomplete="current-password" required></label><button type="submit" class="${can ? 'ghost' : ''}">Open</button>${can ? '</details>' : ''}</form>`;
  document.body.append(box);
  const f = box.querySelector('form'), msg = box.querySelector('.lock-msg'), btn = f.querySelector('[type=submit]'), tap = box.querySelector('.lock-touch');
  msg.textContent = message;
  await new Promise(done => {
    let busy = false;
    const touch = async quiet => {
      if (busy) return; busy = true; msg.textContent = '';
      try { await touchIn(); done(); } catch (e) { if (!quiet) msg.textContent = e.message; } finally { busy = false; }
    };
    if (tap) tap.onclick = () => touch(false);
    if (mine && !message) touch(true); // ask straight away where the browser allows it
    f.onsubmit = async e => {
      e.preventDefault(); btn.disabled = true; btn.textContent = 'Opening'; msg.textContent = '';
      try {
        const r = await fetch('/sync/salt'), s = await r.json();
        if (!r.ok) throw new Error('Choose a passphrase on your laptop first');
        keys = await deriveKeys(f.password.value, s.salt);
        await pull();
        remember(); done();
      } catch (err) { keys = null; msg.textContent = err.name === 'TypeError' ? 'No connection. Try again in a moment.' : err.message; btn.disabled = false; btn.textContent = 'Open'; f.password.select(); }
    };
  });
  box.remove(); document.body.classList.remove('locked');
}

/** Once per device: offer to swap the passphrase for a fingerprint or face. */
async function offer() {
  if (store.get('passkey') || store.get('no-passkey') || !await passkey.ready()) return;
  const box = document.createElement('div'); box.className = 'lock';
  box.innerHTML = `<form><h1>Skip the <em>passphrase</em></h1><p>Open Daybreak with your fingerprint or face from now on. Your other Apple devices can use it too, through iCloud Keychain.</p><p class="lock-msg" role="alert"></p><button type="submit">Set it up</button><button type="button" class="ghost">Not now</button></form>`;
  document.body.append(box);
  await new Promise(done => {
    box.querySelector('.ghost').onclick = () => { store.set('no-passkey', true); done(); };
    box.querySelector('form').onsubmit = async e => {
      e.preventDefault();
      try { await addPasskey(); done(); tell('Done. Next time, just use your fingerprint or face.'); } catch (err) { box.querySelector('.lock-msg').textContent = err.message; }
    };
  });
  box.remove();
}
export const hasPasskey = () => !!store.get('passkey');
export const canPasskey = passkey.ready;
export async function addPasskey() { store.set('passkey', await passkey.create(keys, rec => call('POST', 'passkey', rec))); store.set('no-passkey', null); remember(); }
export async function dropPasskey() { await call('DELETE', `passkey/${store.get('passkey').id}`); store.set('passkey', null); store.set('no-passkey', true); remember(); }
export function lock() { session.set(null); for (const k of ['keys', 'copy', 'waiting', 'passkey', 'no-passkey']) store.set(k, null); location.reload(); }

/** Fetch the newest copy. Falls back to the last one this device saw. */
async function pull() {
  const b = await call('GET', `blob/brief?have=${ver}`);
  seen = b.seen;
  if (!b.data) return;
  snap = await open(keys.key, 'brief', b.data); ver = b.ver;
  store.set('copy', { ver, data: b.data });
  settle();
}
/** Drop changes the Mac has dealt with. */
function settle() {
  for (const w of waiting) if (w.id in snap.applied && snap.applied[w.id]) tell(`Your laptop couldn’t save a change: ${snap.applied[w.id]}`);
  waiting = waiting.filter(w => !(w.id in snap.applied));
  store.set('waiting', waiting);
}

export async function ready(opts) {
  tell = opts.toast;
  document.body.classList.add('remote');
  if (!keys) await ask();
  else try { await load(); } catch (e) {
    if (e.status !== 401) await ask(e.message);
    else { keys = null; snap = null; ver = ''; for (const k of ['keys', 'copy', 'passkey']) store.set(k, null); session.set(null); await ask('The passphrase has changed. Enter the new one.'); }
  }
  await offer();
  flush();
  navigator.serviceWorker?.register('/sw.js').catch(() => {});
}

// ---------------------------------------------------------------- changes
let sending = null;
function flush() { return sending ||= (async () => {
  try { for (const w of waiting.filter(x => !x.sent)) { await call('POST', 'ops', { id: w.id, data: await seal(keys.key, `op-${w.id}`, { method: w.method, path: w.path, body: w.body, at: w.at }) }); w.sent = true; store.set('waiting', waiting); } }
  catch {} finally { sending = null; }
})(); }

/** The copy, with changes still on their way to the Mac already applied. */
function view(path) {
  const all = structuredClone(snap.get), d = all['/api/brief'];
  for (const w of waiting) {
    const [, , kind, id] = w.path.split('/'), list = { tasks: d.tasks, school: d.school, calendar: d.calendar, flights: d.flights }[kind];
    if (list) {
      const i = list.findIndex(x => x.id === id);
      if (w.method === 'DELETE') { if (i >= 0) list.splice(i, 1); }
      else if (kind === 'flights') {
        const f = { ...(list[i] || { id: w.id }), ...clean({ ...(list[i] || {}), ...w.body }) };
        f.fromCity = AIRPORTS[f.from][0]; f.toCity = AIRPORTS[f.to][0];
        if (i >= 0) list[i] = f; else list.push(f);
        list.sort((a, b) => a.departsAt.localeCompare(b.departsAt));
      }
      else if (w.method === 'PATCH') { if (i >= 0) Object.assign(list[i], w.body, 'done' in w.body ? { doneAt: w.body.done ? new Date(w.at).toISOString() : null } : {}); }
      else list.push({ source: 'you', origin: 'you', kind: 'Event', done: false, ...w.body, id: w.id });
    }
    if (kind === 'calendar') d.calendar.sort((a, b) => (a.date + (a.start || '')).localeCompare(b.date + (b.start || '')));
    if (kind === 'layout') d.layout = w.body.layout;
    if (kind === 'config') { Object.assign(d.config, w.body); }
    if (kind === 'refresh' && awake()) d.building = true;
  }
  for (const f of d.flights || []) { const t = tracks[f.id]; if (t && (t.seenAt || '') >= (f.track?.seenAt || '')) f.track = t; }
  all['/api/calendar'].local = d.calendar; all['/api/flights'] = d.flights; all['/api/config'] = d.config;
  return all[path];
}
const awake = () => Date.now() - seen < 90 * 1000;

async function locate() {
  for (const f of view('/api/flights')) if (trackable(f)) {
    try { tracks[f.id] = follow(f, (await call('GET', `where/${f.callsign}`)).ac); } catch {}
  }
}

/** Same shape as the Mac's server, so the rest of the page doesn't know the difference. */
export async function api(path, { method = 'GET', body } = {}) {
  if (method !== 'GET') {
    if (/^\/api\/(disconnect|cloud)/.test(path)) throw new Error('Do this on your laptop');
    if (path.startsWith('/api/flights') && body) { const cur = view('/api/flights').find(f => path.endsWith(f.id)); clean({ ...(cur || {}), ...body }); } // same checks as the Mac
    const w = { id: 'p' + crypto.randomUUID(), method, path, body, at: Date.now() };
    if (path === '/api/refresh' && !awake()) tell('Your laptop is asleep. It will write a new edition if it wakes in the next two hours.');
    if (path === '/api/layout') waiting = waiting.filter(x => x.path !== path || x.sent);
    waiting.push(w); store.set('waiting', waiting);
    await flush();
    return path === '/api/config' ? view('/api/config') : { ok: true, id: w.id };
  }
  if (path === '/api/rev') {
    try { await pull(); } catch (e) { if (e.status === 401) location.reload(); }
    if (waiting.some(w => !w.sent)) flush();
    return { rev: `${ver}-${waiting.length}`, note: note() };
  }
  if (path === '/api/photos') return photo();
  if (path === '/api/cloud') return { available: false };
  if (path === '/api/flights') await locate();
  return view(path);
}

/** One of your own photos at random, opened on this device. */
async function photo() {
  const list = snap.get['/api/photos'] || [], p = list[Math.floor(Math.random() * list.length)];
  if (!p) return [];
  try {
    const name = photoName(p.image), bytes = await openBytes(keys.key, name, (await call('GET', `blob/${name}`)).data);
    return [{ ...p, image: URL.createObjectURL(new Blob([bytes], { type: /png$/i.test(p.image) ? 'image/png' : /webp$/i.test(p.image) ? 'image/webp' : 'image/jpeg' })) }];
  } catch { return []; }
}

function note() {
  const n = waiting.length, left = n ? ` ${n} change${n > 1 ? 's' : ''} waiting.` : '';
  if (offline) return `Offline.${left}`;
  if (awake()) return n ? 'Saving to your laptop…' : 'In step with your laptop.';
  const m = Math.round((Date.now() - seen) / 60000), when = !seen ? '' : m < 60 ? ` for ${m} min` : m < 1440 ? ` for ${Math.round(m / 60)}h` : ` for ${Math.round(m / 1440)}d`;
  return `Laptop asleep${when}.${left}`;
}
export { note };
