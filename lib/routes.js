// What the page can ask for. Used by server.js on a Mac and by site/main.js in a visitor's browser.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, loadConfig, saveConfig } from './config.js';
import { tasks, school, state, calendar, localDate, readJSON } from './store.js';
import { google } from './google.js';
import { microsoft } from './microsoft.js';
import { lmsAvailable, lmsAgentDir } from './lms.js';
import { aiProvider } from './ai.js';
import { mailRules } from './relevance.js';
import { buildBrief, currentBrief, isBuilding } from './brief.js';
import { demoBrief, demoFlights } from './demo.js';
import { flights } from './flights.js';

export const DEMO = !!process.env.DAYBREAK_DEMO;
const PUB = path.join(ROOT, 'public');
let usageCache = null;

export async function readBody(req) {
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

export const routes = {
  'GET /api/brief': async () => {
    if (DEMO) return { brief: demoBrief(), tasks: demoBrief().tasks, school: demoBrief().school, flights: demoFlights(), building: isBuilding(), connections: connections(), demo: true };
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

function publicConfig() {
  const c = loadConfig();
  return { name: c.name, school: c.school !== false, autoOpen: c.autoOpen !== false, city: c.city, units: c.units, briefTime: c.briefTime, market: c.market, youtubeChannels: (c.youtube.channels || []).join('\n'), mailRules: (r => ({ senders: r.ignoreSenders.join('\n'), names: r.ignoreNames.join('\n'), subjects: r.ignoreSubjects.join('\n'), hidePromotions: r.hidePromotions }))(mailRules(c)), sections: c.sections.map(s => ({ id: s.id, title: s.title })) };
}

function channelIdFrom(s) {
  const m = s.match(/(UC[\w-]{22})/);
  return m ? m[1] : '';
}

function pick(o, keys) { return Object.fromEntries(keys.filter(k => k in o).map(k => [k, o[k]])); }

/** Your Daybreak events as an .ics file, to import into Apple/Google Calendar. */
export function icsFeed() {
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

