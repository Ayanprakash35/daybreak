// Daybreak — local morning brief server. http://localhost:4242
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { ROOT, loadConfig } from './lib/config.js';
import { state, localDate } from './lib/store.js';
import { google } from './lib/google.js';
import { microsoft } from './lib/microsoft.js';
import { buildBrief, currentBrief, isBuilding } from './lib/brief.js';
import { cloud, revision } from './lib/cloud.js';
import { trackFlights } from './lib/flights.js';
import { DEMO, routes as shared, readBody, icsFeed } from './lib/routes.js';

const cfg0 = loadConfig();
const PORT = Number(process.env.PORT || cfg0.port || 4242);
const BASE = `http://localhost:${PORT}`;
const PUB = path.join(ROOT, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.json': 'application/json' };
const oauthStates = new Map();

function send(res, code, body, type = 'application/json') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

const routes = {
  ...shared,
  // Lets an open page notice changes made somewhere else, such as on your phone.
  'GET /api/rev': async () => ({ rev: revision(isBuilding()) }),
  'GET /api/cloud': async () => DEMO ? { available: false } : cloud.status(),
  'POST /api/cloud/passphrase': async (req) => { await cloud.setPassphrase((await readBody(req)).passphrase); await syncNow(); return cloud.status(); },
};

const syncNow = () => cloud.sync(routes, path.join(PUB, 'photos'));
let syncSoon = null;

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
