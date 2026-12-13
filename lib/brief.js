// Builds one edition: gather every source in parallel, let the editor (Claude or
// rules) write it, resolve refs back to real links/images, save it.
import { spawn } from 'node:child_process';
import { loadConfig } from './config.js';
import { state, tasks, school, calendar, writeJSON, readJSON, localDate } from './store.js';
import { google, gmailSince, gcalRange } from './google.js';
import { microsoft, outlookSince, outlookCalendarToday } from './microsoft.js';
import { appleMailSince } from './applemail.js';
import { fetchLms, lmsAvailable } from './lms.js';
import { fetchSection, fetchYouTube, fetchWeather, citiesOf, fetchSectionVideos } from './feeds.js';
import { writeEdition } from './ai.js';
import { photoOfTheDay, f1Weekend, hourlyWeather, wikipediaToday } from './extras.js';
import { mailRules, ignoredBy } from './relevance.js';
import { buildMailContext } from './mailcontext.js';

let running = null;

export function currentBrief() { return readJSON('brief.json', null); }
export function isBuilding() { return !!running; }

export function buildBrief(reason = 'manual') {
  if (!running) {
    // Keep the Mac from idling to sleep halfway through an edition (30 min at most).
    const awake = process.platform === 'darwin' ? spawn('caffeinate', ['-is', '-t', '1800'], { stdio: 'ignore' }).on('error', () => {}) : null;
    running = build(reason).finally(() => { running = null; awake?.kill(); });
  }
  return running;
}

async function source(status, key, fn) {
  const t0 = Date.now();
  try {
    const r = await fn();
    if (r === undefined || r === null) { status[key] = { state: 'off' }; return null; }
    status[key] = { state: 'ok', ms: Date.now() - t0, count: Array.isArray(r) ? r.length : r.items?.length, note: r.warning || r.error || '' };
    return r;
  } catch (e) {
    status[key] = { state: 'error', error: e.message };
    console.error(`[${key}]`, e.message);
    return null;
  }
}

async function build(reason) {
  const cfg = loadConfig();
  const st = state.get();
  const now = new Date();
  // "Since your last brief", but always at least the last 14 hours and at most 3 days.
  const last = st.lastBriefAt ? new Date(st.lastBriefAt) : new Date(now - 24 * 3600e3);
  const since = new Date(Math.max(Math.min(last.getTime(), now - 14 * 3600e3), now - 72 * 3600e3));
  const status = {};
  // One Local section per city ("Bengaluru, Varanasi" -> two sections).
  const cities = citiesOf(cfg);
  const sectionList = cfg.sections.flatMap(s => !s.local ? [s]
    : cities.length ? cities.map(c => ({ ...s, id: `local-${c.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, title: c, city: c }))
    : [s]);
  console.log(`[brief] building (${reason}) since ${since.toISOString()}`);

  // Fun extras run alongside everything else; any of them failing just hides that card.
  const extrasP = Promise.all([
    source(status, 'photo', () => photoOfTheDay()),
    source(status, 'f1', () => cfg.sections.some(s => s.id === 'f1') ? f1Weekend() : null),
    source(status, 'wiki', () => wikipediaToday()),
  ]);
  const [gmail, outlook, gcal, ocal, lms, weather, yt, ...sections] = await Promise.all([
    source(status, 'gmail', () => google.connected() ? gmailSince(since) : null),
    source(status, 'outlook', async () => {
      if (microsoft.connected()) return outlookSince(since);
      if (cfg.accounts?.school && cfg.appleMailFallback !== false) {
        const r = await appleMailSince(cfg.accounts.school, since);
        return Object.assign(r.items, { warning: r.warning });
      }
      return null;
    }),
    source(status, 'gcal', () => google.connected() ? gcalRange(45) : null),
    source(status, 'ocal', () => microsoft.connected() ? outlookCalendarToday() : null),
    source(status, 'lms', () => lmsAvailable(cfg) ? fetchLms(cfg) : null),
    source(status, 'weather', () => fetchWeather(cfg)),
    source(status, 'youtube', () => cfg.youtube.enabled === false ? null : fetchYouTube(cfg, since)),
    ...sectionList.map(s => source(status, `news:${s.id}`, async () => {
      const [r, vids] = await Promise.all([fetchSection(s, cfg), s.videos ? fetchSectionVideos(s.videos, since).catch(() => []) : []]);
      return { ...r, videos: vids };
    })),
  ]);

  const [photo, f1, wiki] = await extrasP;
  const hourly = await source(status, 'hourly', () => hourlyWeather(cfg));
  if (lms) school.setLms(lms.items, '');
  else if (status.lms?.state === 'error') school.setLms(null, status.lms.error);

  // ---- assemble the haul with short refs ----
  let n = 0;
  // Drop mail you've marked as not relevant (Discord, banks, ...) before the editor sees it.
  const rules = mailRules(cfg);
  const hiddenMail = [];
  const mail = [...(gmail || []), ...(outlook || [])]
    .filter(m => { const why = ignoredBy(m, rules); if (why) hiddenMail.push({ from: m.from, fromEmail: m.fromEmail, subject: m.subject, provider: m.provider, why }); return !why; })
    .sort((a, b) => new Date(b.date) - new Date(a.date))
    .slice(0, 70)
    .map(m => ({ ...m, ref: `m${++n}` }));
  n = 0;
  // Google gives the next 45 days (for the Calendar section); Today uses just today's.
  const today = localDate(now);
  const isToday = e => (e.allDay ? String(e.start).slice(0, 10) : localDate(new Date(e.start))) === today;
  const gUpcoming = (gcal || []).map(e => ({ provider: 'google', title: e.title, start: e.start, end: e.end, allDay: e.allDay, location: e.location, link: e.link }));
  const events = [...(gcal || []).filter(isToday), ...(ocal || []), ...calendar.on(today)]
    .sort((a, b) => String(a.start).localeCompare(String(b.start)))
    .map(e => ({ ...e, ref: `e${++n}` }));
  n = 0;
  const schoolItems = school.list().map(s => ({ ...s, ref: `s${++n}` }));
  const secs = sectionList.map((s, i) => ({
    id: s.id, title: s.title, kicker: s.kicker, focus: s.focus || '', videos: sections[i]?.videos || [], sport: !!s.sport, local: !!s.local, city: s.city || '',
    error: sections[i]?.error || (status[`news:${s.id}`]?.state === 'error' ? status[`news:${s.id}`].error : ''),
    items: (sections[i]?.items || []).map((it, j) => ({ ...it, ref: `${s.id}-${j + 1}` })),
  }));
  n = 0;
  const videos = (yt?.items || []).map(v => ({ ...v, ref: `v${++n}` }));

  // Look things up before the editor writes: full bodies, threads, related mail, attachments, sent mail.
  const mailContext = await source(status, 'mailContext', async () => {
    const r = await buildMailContext(mail);
    return Object.assign(r, { items: Object.keys(r.byRef) });
  }) || { byRef: {}, sent: [], openLoops: [], newsletterRefs: [] };

  const haul = {
    mailContext,
    today: now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
    mail, events, school: schoolItems, sections: secs, videos,
    upcoming: [...calendar.upcoming(21).map(e => ({ title: e.title, kind: e.kind, date: e.date, start: e.start })),
      ...gUpcoming.filter(e => !isToday(e)).slice(0, 20).map(e => ({ title: e.title, kind: 'Event', date: String(e.start).slice(0, 10) }))],
    openTodos: tasks.visible().filter(t => !t.done && !(t.source !== 'you' && t.created === localDate(now))).map(t => t.text),
    lmsNotices: [...(lms?.notifications || []).map(x => x.title), ...(lms?.newResources || []).map(r => `New resource: ${r.title} (${r.teacher})`)],
  };

  const ed = await writeEdition(haul, cfg);

  // ---- resolve refs ----
  const byRef = new Map([...mail, ...events, ...schoolItems, ...videos, ...secs.flatMap(s => s.items)].map(x => [x.ref, x]));
  const linkOf = r => { const x = byRef.get(r); return x ? (x.link || '') : ''; };

  tasks.mergeGenerated(ed.todos.filter(t => t.text).map(t => ({
    text: t.text, detail: t.detail, source: t.source, priority: t.priority, link: linkOf(t.ref),
  })));

  const triage = new Map(ed.mail.map(m => [m.ref, m]));
  const mailOut = mail.map(m => ({ ...m, bucket: (mailContext.newsletterRefs || []).includes(m.ref) ? 'newsletter' : (triage.get(m.ref)?.bucket || (m.bulk ? 'newsletter' : 'fyi')), line: triage.get(m.ref)?.line || m.snippet.slice(0, 140) }));
  const prep = new Map(ed.prep.map(p => [p.ref, p.note]));
  const picks = new Map(ed.videos.map(v => [v.ref, v.why]));

  const brief = {
    edition: (st.edition || 0) + 1,
    date: localDate(now),
    generatedAt: now.toISOString(),
    since: since.toISOString(),
    reason,
    ai: ed.ai,
    aiBy: ed.aiBy || '',
    aiUsage: ed.aiUsage || null,
    aiError: ed.aiError || '',
    greeting: ed.greeting,
    lead: ed.lead,
    weather,
    city: cities.join(', '),
    schedule: events.map(e => ({ ...e, prep: prep.get(e.ref) || '' })),
    calendarGoogle: gUpcoming,
    extras: { photo, f1, wiki, hourly },
    mail: {
      needsYou: mailOut.filter(m => m.bucket === 'needs_you'),
      fyi: mailOut.filter(m => m.bucket === 'fyi'),
      newsletters: rules.hidePromotions ? [] : mailOut.filter(m => m.bucket === 'newsletter'),
      hidden: [...hiddenMail, ...(rules.hidePromotions ? mailOut.filter(m => m.bucket === 'newsletter').map(m => ({ from: m.from, fromEmail: m.fromEmail, subject: m.subject, provider: m.provider, why: 'newsletter / promo' })) : [])],
    },
    away: ed.away.map(a => ({ headline: a.headline, tag: a.tag || '', detail: a.detail, links: a.refs.map(r => byRef.get(r)).filter(Boolean).map(x => ({ label: x.from || x.title || x.subject, url: x.link || '', provider: x.provider || '' })) })),
    sections: secs.map(s => {
      const w = ed.sections.find(x => x.id === s.id);
      const stories = (w?.stories || []).map(st2 => {
        const srcs = st2.refs.map(r => byRef.get(r)).filter(Boolean);
        return {
          headline: st2.headline,
          summary: st2.summary,
          image: srcs.find(x => x.image)?.image || '',
          published: srcs[0]?.published || null,
          sources: srcs.map(x => ({ name: x.source, url: x.link })),
        };
      }).filter(x => x.sources.length);
      return { id: s.id, title: s.title, kicker: s.kicker, sport: s.sport, local: s.local, city: s.city, videos: s.videos, recap: w?.recap || '', stories, error: stories.length ? '' : s.error };
    }),
    videos: videos.map(v => ({ ...v, pick: picks.get(v.ref) || '' })),
    lms: { notices: lms?.notifications || [], newResources: lms?.newResources || [] },
    status,
  };

  if (ed.aiUsage) writeJSON('ai-usage.json', [...readJSON('ai-usage.json', []), { ...ed.aiUsage, edition: brief.edition, reason }].slice(-200));
  writeJSON('brief.json', brief);
  state.set({ edition: brief.edition, lastBriefAt: now.toISOString() });
  console.log(`[brief] edition ${brief.edition} done (ai=${brief.ai})`);
  return brief;
}
