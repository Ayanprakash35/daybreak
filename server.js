// Daybreak — local morning brief server. http://localhost:4242
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { ROOT, loadConfig, saveConfig } from './lib/config.js';
import { tasks, school, state, calendar, localDate, readJSON } from './lib/store.js';
import { google } from './lib/google.js';
import { microsoft } from './lib/microsoft.js';
import { lmsAvailable, lmsAgentDir } from './lib/lms.js';
import { aiProvider } from './lib/ai.js';
import { mailRules } from './lib/relevance.js';
import { buildBrief, currentBrief, isBuilding } from './lib/brief.js';
import { demoBrief, demoFlights } from './lib/demo.js';
import { cloud, revision } from './lib/cloud.js';
import { flights, trackFlights } from './lib/flights.js';

const DEMO = !!process.env.DAYBREAK_DEMO;
const cfg0 = loadConfig();
const PORT = Number(process.env.PORT || cfg0.port || 4242);
const BASE = `http://localhost:${PORT}`;
const PUB = path.join(ROOT, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.json': 'application/json' };
const oauthStates = new Map();
let usageCache = null;

function send(res, code, body, type = 'application/json') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

async function readBody(req) {
  let s = '';
  for await (const c of req) { s += c; if (s.length > 1e6) throw new Error('too large'); }
  return s ? JSON.parse(s) : {};
}

function connections() {
  const cfg = loadConfig();
  return {
    google: { configured: google.configured(), connected: google.connected(), account: google.account(), expected: cfg.accounts?.google || '' },
    microsoft: { configured: microsoft.configured(), connected: microsoft.connected(), account: microsoft.account(), expected: cfg.accounts?.school || '', appleMailFallback: cfg.appleMailFallback !== false },
    lms: { installed: lmsAvailable(cfg), dir: lmsAgentDir(cfg), error: school.get().lmsError, syncedAt: school.get().lmsAt, account: cfg.accounts?.school || '' },
    ai: { provider: aiProvider(cfg), enabled: cfg.ai.enabled },
  };
}

const routes = {
  'GET /api/brief': async () => {
    if (DEMO) return { brief: demoBrief(), tasks: demoBrief().tasks, school: demoBrief().school, flights: demoFlights(), building: false, connections: connections(), demo: true };
    return { brief: currentBrief(), tasks: tasks.visible(), school: school.list(), calendar: calendar.list(), flights: flights.visible(), layout: state.get().layout || null, building: isBuilding(), connections: connections(), config: publicConfig() };
  },
  // Where you've put each widget, and how big it is.
  'POST /api/layout': async (req) => {
    const { layout } = await readBody(req);
    if (!layout || typeof layout !== 'object' || Array.isArray(layout)) throw Object.assign(new Error('layout required'), { code: 400 });
    const clean = Object.fromEntries(Object.entries(layout).slice(0, 12).filter(([, v]) => Array.isArray(v))
      .map(([k, v]) => [k, v.slice(0, 60).map(w => ({ id: String(w.id).slice(0, 60), size: String(w.size).slice(0, 2) }))]));
    if (!DEMO) state.set({ layout: clean });
    return { ok: true };
  },
  'POST /api/refresh': async () => {
    if (DEMO) return { ok: true };
    buildBrief('manual').catch(() => {});
    return { ok: true, building: true };
  },
  'POST /api/tasks': async (req) => {
    const b = await readBody(req);
    if (!b.text?.trim()) throw Object.assign(new Error('text required'), { code: 400 });
    return tasks.add({ text: b.text.trim().slice(0, 200), detail: (b.detail || '').slice(0, 200), source: 'you' });
  },
  'PATCH /api/tasks/:id': async (req, id) => tasks.update(id, pick(await readBody(req), ['done', 'text'])) || { error: 'not found' },
  'DELETE /api/tasks/:id': async (_req, id) => { tasks.remove(id); return { ok: true }; },
  'POST /api/school': async (req) => {
    const b = await readBody(req);
    if (!b.title?.trim()) throw Object.assign(new Error('title required'), { code: 400 });
    return school.add(b);
  },
  'PATCH /api/school/:id': async (req, id) => ({ ok: !!school.update(id, await readBody(req)) }),
  'DELETE /api/school/:id': async (_req, id) => { school.remove(id); return { ok: true }; },
  'GET /api/config': async () => publicConfig(),
  // Your own photos for the masthead: any image in public/photos (git-ignored), captions in captions.json.
  'GET /api/photos': async () => {
    const dir = path.join(PUB, 'photos');
    if (!fs.existsSync(dir)) return [];
    let caps = {};
    try { caps = JSON.parse(fs.readFileSync(path.join(dir, 'captions.json'), 'utf8')); } catch {}
    return fs.readdirSync(dir).filter(f => /\.(jpe?g|png|webp)$/i.test(f)).sort()
      .map(f => ({ image: `/photos/${encodeURIComponent(f)}`, caption: caps[f] || '', credit: 'Your photo', own: true }));
  },
  // Plan meters from OpenCode (no AI call) + what each edition used.
  'GET /api/ai-usage': async () => {
    if (!usageCache || Date.now() - usageCache.at > 10 * 60 * 1000) {
      let go = null;
      if (process.env.OPENCODE_API_KEY) {
        try {
          const r = await fetch('https://opencode.ai/inference/go/v1/usage', { headers: { Authorization: `Bearer ${process.env.OPENCODE_API_KEY}`, 'User-Agent': 'daybreak/1.0' }, signal: AbortSignal.timeout(10000) });
          if (r.ok) go = (await r.json()).usage;
        } catch {}
      }
      usageCache = { at: Date.now(), go };
    }
    const log = readJSON('ai-usage.json', []);
    const since = d => log.filter(x => Date.parse(x.at) > Date.now() - d * 86400e3);
    const sum = list => list.reduce((a, x) => ({ runs: a.runs + 1, input: a.input + x.input, output: a.output + x.output, allowanceUsd: a.allowanceUsd + (x.allowanceUsd || 0) }), { runs: 0, input: 0, output: 0, allowanceUsd: 0 });
    return { go: usageCache.go, last: log.at(-1) || null, day: sum(since(1)), week: sum(since(7)) };
  },
  'GET /api/calendar': async () => ({ local: calendar.list(), google: currentBrief()?.calendarGoogle || [] }),
  'POST /api/calendar': async (req) => calendar.add(await readBody(req)),
  'PATCH /api/calendar/:id': async (req, id) => calendar.update(id, await readBody(req)) || { error: 'not found' },
  'DELETE /api/calendar/:id': async (_req, id) => { calendar.remove(id); return { ok: true }; },
  'GET /api/flights': async () => DEMO ? demoFlights() : flights.visible(),
  'POST /api/flights': async (req) => flights.add(await readBody(req)),
  'PATCH /api/flights/:id': async (req, id) => flights.update(id, await readBody(req)) || { error: 'not found' },
  'DELETE /api/flights/:id': async (_req, id) => { flights.remove(id); return { ok: true }; },
  // Lets an open page notice changes made somewhere else, such as on your phone.
  'GET /api/rev': async () => ({ rev: revision(isBuilding()) }),
  'GET /api/cloud': async () => DEMO ? { available: false } : cloud.status(),
  'POST /api/cloud/passphrase': async (req) => { await cloud.setPassphrase((await readBody(req)).passphrase); await syncNow(); return cloud.status(); },
  'POST /api/config': async (req) => {
    const b = await readBody(req);
    const patch = pick(b, ['name', 'city', 'units', 'briefTime', 'market']);
    if ('autoOpen' in b) patch.autoOpen = !!b.autoOpen;
    if (b.mailRules) {
      const lines = v => String(v || '').split(/\n|,/).map(s => s.trim()).filter(Boolean);
      patch.mail = { ignoreSenders: lines(b.mailRules.senders).map(s => s.toLowerCase()), ignoreNames: lines(b.mailRules.names), ignoreSubjects: lines(b.mailRules.subjects), hidePromotions: b.mailRules.hidePromotions !== false };
    }
    if (b.youtubeChannels !== undefined) patch.youtube = { ...loadConfig().youtube, channels: String(b.youtubeChannels).split(/[\s,]+/).filter(Boolean).map(channelIdFrom).filter(Boolean) };
    saveConfig(patch);
    return publicConfig();
  },
  // "Not relevant" on a mail: hide that sender from now on.
  'POST /api/mail/ignore': async (req) => {
    const b = await readBody(req);
    const sender = String(b.sender || '').toLowerCase().trim().slice(0, 120);
    if (!/^[^\s@]*@?[a-z0-9.-]+\.[a-z]{2,}$/.test(sender)) throw Object.assign(new Error('sender must be an email address or domain'), { code: 400 });
    const r = mailRules(loadConfig());
    if (!r.ignoreSenders.includes(sender)) r.ignoreSenders.push(sender);
    saveConfig({ mail: r });
    return { ok: true, ignoreSenders: r.ignoreSenders };
  },
  'POST /api/disconnect/:id': async (_req, id) => { if (id === 'google') google.disconnect(); if (id === 'microsoft') microsoft.disconnect(); return { ok: true }; },
};

const syncNow = () => cloud.sync(routes, path.join(PUB, 'photos'));
let syncSoon = null;

function publicConfig() {
  const c = loadConfig();
  return { name: c.name, autoOpen: c.autoOpen !== false, city: c.city, units: c.units, briefTime: c.briefTime, market: c.market, youtubeChannels: (c.youtube.channels || []).join('\n'), mailRules: (r => ({ senders: r.ignoreSenders.join('\n'), names: r.ignoreNames.join('\n'), subjects: r.ignoreSubjects.join('\n'), hidePromotions: r.hidePromotions }))(mailRules(c)), sections: c.sections.map(s => ({ id: s.id, title: s.title })) };
}

function channelIdFrom(s) {
  const m = s.match(/(UC[\w-]{22})/);
  return m ? m[1] : '';
}

function pick(o, keys) { return Object.fromEntries(keys.filter(k => k in o).map(k => [k, o[k]])); }

async function oauth(req, res, url) {
  const [, , provider, step] = url.pathname.split('/'); // /auth/google/start
  const p = provider === 'google' ? google : provider === 'microsoft' ? microsoft : null;
  if (!p) return send(res, 404, 'unknown provider', 'text/plain');
  const redirect = `${BASE}/auth/${provider}/callback`;
  const cfg = loadConfig();
  if (step === 'start') {
    if (!p.configured()) return send(res, 400, `<p>Add ${provider === 'google' ? 'GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET' : 'MS_CLIENT_ID'} to daybreak/.env first — see SETUP.md.</p><a href="/">Back</a>`, 'text/html');
    const st = crypto.randomBytes(16).toString('hex');
    oauthStates.set(st, Date.now());
    const hint = provider === 'google' ? cfg.accounts?.google : cfg.accounts?.school;
    res.writeHead(302, { Location: p.authUrl(redirect, st, hint) });
    return res.end();
  }
  if (step === 'callback') {
    const st = url.searchParams.get('state');
    if (!oauthStates.has(st)) return send(res, 400, 'Sign-in expired, try again. <a href="/">Back</a>', 'text/html');
    oauthStates.delete(st);
    const err = url.searchParams.get('error_description') || url.searchParams.get('error');
    if (err) return send(res, 400, `<p>Sign-in failed: ${escapeHtml(err)}</p><a href="/">Back</a>`, 'text/html');
    try {
      await p.exchange(url.searchParams.get('code'), redirect, st);
      buildBrief(`connected ${provider}`).catch(() => {});
      res.writeHead(302, { Location: '/?connected=' + provider });
      return res.end();
    } catch (e) {
      return send(res, 500, `<p>Couldn't finish sign-in: ${escapeHtml(e.message)}</p><a href="/">Back</a>`, 'text/html');
    }
  }
  send(res, 404, 'not found', 'text/plain');
}

/** Your Daybreak events as an .ics file, to import into Apple/Google Calendar. */
function icsFeed() {
  const stamp = d => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const esc = s => String(s || '').replace(/[\\;,]/g, m => '\\' + m).replace(/\n/g, '\\n');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Daybreak//Morning Brief//EN', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Daybreak'];
  for (const e of calendar.list()) {
    lines.push('BEGIN:VEVENT', `UID:${e.id}@daybreak.local`, `DTSTAMP:${stamp(new Date())}`);
    if (e.start) {
      lines.push(`DTSTART:${stamp(new Date(`${e.date}T${e.start}:00`))}`, `DTEND:${stamp(new Date(`${e.date}T${e.end || e.start}:00`))}`);
    } else {
      const next = new Date(`${e.date}T00:00:00`); next.setDate(next.getDate() + 1);
      lines.push(`DTSTART;VALUE=DATE:${e.date.replace(/-/g, '')}`, `DTEND;VALUE=DATE:${localDate(next).replace(/-/g, '')}`);
    }
    lines.push(`SUMMARY:${esc(e.title)}`);
    const desc = [e.reporting ? `Reporting time: ${e.reporting}` : '', e.notes].filter(Boolean).join('\n');
    if (desc) lines.push(`DESCRIPTION:${esc(desc)}`);
    if (e.location) lines.push(`LOCATION:${esc(e.location)}`);
    if (e.reporting && e.start) {
      // remind 15 min before reporting time
      const mins = (Number(e.start.slice(0, 2)) * 60 + Number(e.start.slice(3))) - (Number(e.reporting.slice(0, 2)) * 60 + Number(e.reporting.slice(3))) + 15;
      lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(e.title)} — report at ${e.reporting}`, `TRIGGER:-PT${mins}M`, 'END:VALARM');
    }
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

function escapeHtml(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, BASE);
  try {
    if (url.pathname.startsWith('/auth/')) return await oauth(req, res, url);
    if (url.pathname === '/calendar.ics') return send(res, 200, icsFeed(), 'text/calendar; charset=utf-8');
    if (url.pathname.startsWith('/api/')) {
      const parts = url.pathname.split('/');
      let handler = routes[`${req.method} ${url.pathname}`];
      let id;
      if (!handler && parts.length === 4) { handler = routes[`${req.method} /api/${parts[2]}/:id`]; id = decodeURIComponent(parts[3]); }
      if (!handler) return send(res, 404, { error: 'not found' });
      // only accept writes from our own page
      if (req.method !== 'GET' && req.headers.origin && req.headers.origin !== BASE && req.headers.origin !== BASE.replace('localhost', '127.0.0.1')) return send(res, 403, { error: 'forbidden' });
      const out = await handler(req, id);
      if (req.method !== 'GET' && !DEMO) { clearTimeout(syncSoon); syncSoon = setTimeout(syncNow, 1500); } // tell the phone copy
      return send(res, 200, out);
    }
    const file = path.join(PUB, url.pathname === '/' ? 'index.html' : path.normalize(url.pathname));
    if (!file.startsWith(PUB) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return send(res, 404, 'not found', 'text/plain');
    send(res, 200, fs.readFileSync(file), MIME[path.extname(file)] || 'application/octet-stream');
  } catch (e) {
    send(res, e.code === 400 ? 400 : 500, { error: e.message });
  }
});

// ---- schedule --------------------------------------------------------------
// Checked every minute against the wall clock (timers stall while a Mac sleeps),
// so a 07:00 edition still happens — and opens — when the lid opens at 08:30.
// Build a few minutes early so the edition is ready (and opens) right at brief time.
const BUILD_LEAD_MIN = 5;
function briefDue(leadMin = 0) {
  const [h, m] = (loadConfig().briefTime || '06:30').split(':').map(Number);
  const due = new Date(); due.setHours(h, m - leadMin, 0, 0);
  return new Date() >= due;
}

function openInBrowser() {
  if (loadConfig().autoOpen === false || process.platform !== 'darwin') return;
  if (process.env.DAYBREAK_DRY_OPEN) console.log(`[open] (dry run) would open ${BASE}`);
  else execFile('open', [BASE], err => { if (err) console.error('[open]', err.message); });
  console.log(`[open] opened at ${new Date().toLocaleTimeString()}${isBuilding() ? ' while still writing' : ''}`);
  state.set({ lastOpenedDate: localDate() });
}

let ticking = false;
// Right after waking, Wi-Fi can take a few seconds; don't build an empty edition.
async function online() {
  try { await fetch('https://www.gstatic.com/generate_204', { signal: AbortSignal.timeout(5000) }); return true; } catch { return false; }
}

function failedSources(b) {
  return Object.entries(b?.status || {}).filter(([k, v]) => k !== 'lms' && v.state === 'error').length;
}

async function tick() {
  if (ticking) return;
  ticking = true;
  try {
    const st = state.get();
    const today = localDate();
    // 1. Start the day's edition (a few minutes before brief time, or on wake if later).
    if (briefDue(BUILD_LEAD_MIN) && st.lastScheduledDate !== today) {
      if (!(await online())) return; // try again next minute
      state.set({ lastScheduledDate: today, retryAt: null });
      buildBrief('scheduled')
        .then(b => { if (failedSources(b) >= 2 || b.aiError) state.set({ retryAt: Date.now() + 10 * 60 * 1000 }); })
        .catch(() => state.set({ retryAt: Date.now() + 10 * 60 * 1000 }));
    }
    // 2. Open it at brief time — straight away, even while it's still being written;
    //    the page shows "Writing today's edition…" and swaps itself in when ready.
    if (briefDue() && state.get().lastOpenedDate !== today && (isBuilding() || currentBrief()?.date === today)) openInBrowser();
    // 3. If several sources or the AI editor failed (e.g. the Mac slept mid-request), rebuild once a bit later.
    const retryAt = state.get().retryAt;
    if (retryAt && Date.now() >= retryAt && !isBuilding() && (await online())) {
      state.set({ retryAt: null });
      buildBrief('retry').catch(() => {});
    }
  } finally { ticking = false; }
}

if (process.argv.includes('--once')) {
  await buildBrief('cli');
  process.exit(0);
}

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Daybreak running at ${BASE}${DEMO ? ' (demo mode)' : ''}`);
  if (DEMO) return;
  const b = currentBrief();
  if (!b || b.date !== localDate()) buildBrief('startup').catch(() => {});
  setInterval(tick, 60 * 1000);
  setInterval(() => trackFlights().catch(e => console.error('[flight]', e.message)), 60 * 1000);
  setTimeout(tick, 5000);
  setInterval(syncNow, 20 * 1000);
  console.log(`[schedule] new edition daily at ${loadConfig().briefTime}, opened in your browser${loadConfig().autoOpen === false ? ' (auto-open off)' : ''}`);
});
