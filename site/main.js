// The website: Daybreak with no server of its own. Stands in for server.js inside the visitor's browser,
// using the same code the Mac app runs. Everything is kept in this browser's storage.
import { config as zod } from 'zod';
import { DEMO, routes, icsFeed } from '../lib/routes.js';
import { loadConfig, saveConfig } from '../lib/config.js';
import { tokens, state, localDate, readJSON, writeJSON } from '../lib/store.js';
import { buildBrief, currentBrief, isBuilding } from '../lib/brief.js';
import { trackFlights } from '../lib/flights.js';
import { google } from '../lib/google.js';
import { microsoft } from '../lib/microsoft.js';
import { signIn, finish, expired } from './accounts.js';
import { TOPICS, LOCAL, FIRST, custom } from './topics.js';
import { AI, models } from './ai-providers.js';
import { openSetup } from './setup.js';
zod({ jitless: true }); // the page's security rules don't allow generated code

export const site = true;
const FILES = ['config.json', ...['brief', 'tasks', 'school', 'calendar', 'flights', 'state', 'geo', 'yt-subs', 'ai-usage'].map(f => `data/${f}.json`)];
let tell = () => {}, changed = 0;

// ---------------------------------------------------------------- your details
const secrets = () => readJSON('keys.json', {}); // client IDs and the AI key
function useKeys() {
  const k = secrets(), ai = loadConfig().ai;
  Object.assign(process.env, { GOOGLE_CLIENT_ID: k.google || '', GOOGLE_CLIENT_SECRET: 'not used here', MS_CLIENT_ID: k.microsoft || '', ANTHROPIC_API_KEY: ai.service === 'claude' ? k.ai || '' : '', AI_API_KEY: ai.service && ai.service !== 'claude' ? k.ai || '' : '' });
  if (!k.google) process.env.GOOGLE_CLIENT_SECRET = '';
}

async function channel(line) {
  const id = line.match(/UC[\w-]{22}/)?.[0];
  const at = id ? `https://www.youtube.com/channel/${id}` : /^https:\/\/(www\.|m\.)?youtube\.com\//.test(line) ? line : `https://www.youtube.com/@${encodeURIComponent(line.replace(/^@/, '').replace(/\s+/g, ''))}`;
  const html = await fetch(`/get?u=${encodeURIComponent(at)}`).then(r => r.ok ? r.text() : '').catch(() => '');
  const el = new DOMParser().parseFromString(html, 'text/html'), found = id || el.querySelector('meta[name=channel]')?.content;
  return found ? { id: found, title: el.querySelector('meta[property="og:title"]')?.content || '', line } : { line };
}

/** What setup shows, and what it hands back. */
export const details = () => {
  const c = loadConfig(), k = secrets();
  return { name: c.name, city: c.city, units: c.units, school: c.school !== false, ready: !!c.ready,
    topics: c.sections.filter(s => !s.custom).map(s => s.id), own: c.sections.filter(s => s.custom).map(s => s.custom).join('\n'),
    channels: c.youtube.channels.map(x => x.line || x.id).join('\n'), subscriptions: c.youtube.useSubscriptions !== false,
    service: c.ai.service || '', model: c.ai.service === 'claude' ? c.ai.model : c.ai.compatibleModel || '', key: k.ai || '', google: k.google || '', microsoft: k.microsoft || '',
    accounts: { google: google.connected() && (google.account() || 'Signed in'), microsoft: microsoft.connected() && (microsoft.account() || 'Signed in') } };
};
export async function saveDetails(d) {
  const lines = t => [...new Set(String(t || '').split('\n').map(s => s.trim()).filter(Boolean))].slice(0, 40);
  const old = loadConfig(), chosen = [...TOPICS, LOCAL].filter(t => d.topics.includes(t.id));
  const have = new Map(old.youtube.channels.map(x => [x.line || x.id, x]));
  const chans = await Promise.all(lines(d.channels).map(l => have.get(l) || channel(l))), missing = chans.filter(c => !c.id);
  if (missing.length) throw new Error(`Couldn’t find ${missing.length > 1 ? 'these YouTube channels' : 'this YouTube channel'}: ${missing.map(c => c.line).join(', ')}. Paste the link to the channel’s page instead.`);
  if (d.service && !d.key) throw new Error(`Add your ${AI[d.service].name} key, or choose “No AI”.`);
  if (d.service && !d.model) throw new Error('Press “Check key”, then choose a model.');
  saveConfig({
    ready: true, name: d.name.trim().slice(0, 40), city: d.city.trim().slice(0, 100), units: d.units, school: d.school,
    market: (/^[a-z]{2}-[a-z]{2}$/i.test(navigator.language) ? navigator.language : 'en-us').toLowerCase(),
    sections: [...chosen, ...lines(d.own).map(custom)],
    youtube: { ...old.youtube, channels: chans, useSubscriptions: d.subscriptions, enabled: chans.length > 0 || (d.subscriptions && google.connected()) },
    ai: { ...old.ai, enabled: !!d.service, service: d.service, provider: d.service === 'claude' ? 'claude' : 'compatible', ...(d.service === 'claude' ? { model: d.model } : { base: AI[d.service]?.base, compatibleModel: d.model }) },
  });
  const k = secrets(), id = { google: d.google.trim(), microsoft: d.microsoft.trim() };
  for (const p of ['google', 'microsoft']) if (id[p] !== (k[p] || '')) tokens.set(p, null); // a new ID needs a new sign-in
  writeJSON('keys.json', { ...id, ai: d.service ? d.key.trim() : '' });
  useKeys();
}

// ---------------------------------------------------------------- writing editions
const due = () => {
  const b = currentBrief(); if (!b) return true;
  const [h, m] = (loadConfig().briefTime || '06:30').split(':').map(Number), now = new Date();
  return b.date !== localDate() && now.getHours() * 60 + now.getMinutes() >= h * 60 + m;
};
async function write(why) {
  const who = expired(), tried = Number(sessionStorage.getItem('daybreak-renewed') || 0);
  if (who && !document.hidden && Date.now() - tried > 60000) { // renew quietly first, so your mail makes it in
    sessionStorage.setItem('daybreak-renewed', Date.now()); state.set({ wants: why });
    return signIn(who, true);
  }
  state.set({ wants: null });
  buildBrief(why).catch(e => tell(e.message)).finally(() => { changed++; });
}

export async function ready(opts) {
  tell = opts.toast;
  document.body.classList.add('remote', 'site');
  if (!loadConfig().ready && !readJSON('keys.json', null)) saveConfig({ sections: TOPICS.filter(t => FIRST.includes(t.id)), units: /^en-US$/i.test(navigator.language) ? 'fahrenheit' : 'celsius' });
  if (DEMO) { if (!currentBrief()) buildBrief('sample').catch(() => {}).finally(() => { changed++; }); return; }
  useKeys();
  const back = await finish();
  if (back) {
    const name = back.who === 'google' ? 'Google' : 'Microsoft';
    if (back.error) tell(back.quiet ? `Sign in to ${name} again for today’s mail (open Set up)` : `${name} sign-in didn’t finish: ${back.error}`);
    else if (!back.quiet) { saveConfig({ youtube: { ...loadConfig().youtube, enabled: loadConfig().youtube.channels.length > 0 || (google.connected() && loadConfig().youtube.useSubscriptions !== false) } }); tell(`Signed in to ${name}`); }
    if (!back.quiet && !back.error) state.set({ wants: 'connected' });
  }
  if (!loadConfig().ready) await openSetup(true);
  if (state.get().wants || due()) await write(state.get().wants || 'daily');
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !isBuilding() && due()) write('daily'); });
  setInterval(() => trackFlights().then(() => { changed++; }).catch(() => {}), 60 * 1000);
  addEventListener('storage', () => { changed++; useKeys(); }); // another tab
  navigator.serviceWorker?.register('/sw.js').catch(() => {});
}

/** Open setup again later. Rebuilds if anything was saved. */
export async function setUp(section) { if (DEMO) return location.assign('/'); if (await openSetup(false, section)) { await write('set up'); return true; } return false; }
export { signIn, models };

// ---------------------------------------------------------------- the page's requests
export async function api(path, { method = 'GET', body } = {}) {
  if (path === '/api/rev') return { rev: `${changed}-${isBuilding()}`, note: note() };
  if (path === '/api/cloud') return { available: false };
  if (path === '/api/refresh') { if (!isBuilding()) await write('manual'); return { ok: true }; }
  const [, , kind, id] = path.split('/');
  const run = routes[`${method} ${path}`] || (id && routes[`${method} /api/${kind}/:id`]);
  if (!run) throw new Error('Not available here');
  const text = body === undefined ? '' : JSON.stringify(body);
  const out = await run({ async *[Symbol.asyncIterator]() { if (text) yield text; } }, id && decodeURIComponent(id));
  if (path === '/api/brief') out.connections.lms.installed = true; // no LMS on the website, so no hint about it
  return structuredClone(out);
}
export const note = () => DEMO ? 'A sample day. Only the news is real.' : expired() === 'google' && !isBuilding() ? '' : 'Saved only in this browser.';

export function saveIcs() { save('daybreak.ics', icsFeed(), 'text/calendar'); }
function save(name, text, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }

/** Everything except keys and sign-ins, to keep safe or move to another device. */
export function backUp() { save(`daybreak-${localDate()}.json`, JSON.stringify({ daybreak: 1, files: Object.fromEntries(FILES.map(f => [f, localStorage.getItem('daybreak:' + f)]).filter(([, v]) => v !== null)) }), 'application/json'); }
export async function restore(file) {
  let b; try { b = JSON.parse(await file.text()); } catch {}
  if (b?.daybreak !== 1 || typeof b.files !== 'object') throw new Error('That isn’t a Daybreak backup');
  for (const f of FILES) if (typeof b.files[f] === 'string') { JSON.parse(b.files[f]); localStorage.setItem('daybreak:' + f, b.files[f]); }
  location.assign('/');
}
export function erase() {
  for (const k of Object.keys(localStorage)) if (k.startsWith('daybreak')) localStorage.removeItem(k);
  sessionStorage.clear(); location.assign('/');
}
