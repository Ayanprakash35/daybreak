// Morning Brief page. Renders /api/brief; to-dos and schoolwork save instantly.
import { initBoard, renderBoard } from './widgets.js';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = u => (/^(https?:|message:)/i.test(String(u || '')) ? String(u) : '');
const link = (u, inner, cls = '') => safeUrl(u) ? `<a href="${esc(safeUrl(u))}" target="_blank" rel="noopener" class="${cls}">${inner}</a>` : inner;

// Away from the Mac, remote.js stands in for the server. On the public website, site.js does.
const site = document.querySelector('meta[name=daybreak-site]') ? await import('./site.js') : null;
const remote = site || (['localhost', '127.0.0.1'].includes(location.hostname) ? null : await import('./remote.js'));
// pictures that fail to load just go away
document.addEventListener('error', e => { if (e.target.matches?.('img[data-drop]')) e.target.remove(); }, true);

let data = null;
let pollTimer = null;

const SOURCE_LABEL = { gmail: 'Gmail', outlook: 'Outlook', calendar: 'Calendar', school: 'School', you: 'You', other: 'Brief', google: 'Google Calendar' };

async function api(path, opts = {}) {
  if (remote) return remote.api(path, opts);
  const res = await fetch(path, { ...opts, headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) }, body: opts.body ? JSON.stringify(opts.body) : undefined });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || res.statusText);
  return res.json();
}

function toast(msg) {
  const t = $('#toast');
  (document.querySelector('dialog[open]') || document.body).append(t); // stay above an open sheet
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 2600);
}

function fmtTime(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}
function ago(iso) {
  const m = Math.round((Date.now() - new Date(iso)) / 60000);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h}h ago` : `${Math.round(h / 24)}d ago`;
}
function fmtDur(s) {
  if (!s) return '';
  const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), sec = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
}
function dueLabel(due) {
  if (!due) return { text: 'No date', cls: '' };
  const d = new Date(due.length === 10 ? due + 'T23:59:00' : due);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const day = new Date(d); day.setHours(0, 0, 0, 0);
  const n = Math.round((day - today) / 86400000);
  if (n < 0) return { text: `${-n}d overdue`, cls: 'late' };
  if (n === 0) return { text: 'Due today', cls: 'soon' };
  if (n === 1) return { text: 'Tomorrow', cls: 'soon' };
  if (n < 7) return { text: d.toLocaleDateString([], { weekday: 'long' }), cls: n <= 3 ? 'soon' : '' };
  return { text: d.toLocaleDateString([], { day: 'numeric', month: 'short' }), cls: '' };
}

// ---------------------------------------------------------------- render
function render() {
  const b = data.brief;
  document.body.classList.toggle('building', !!data.building);
  renderDateline(b);
  const stale = b && b.date !== new Date().toLocaleDateString('en-CA');
  $('#greeting').textContent = data.building ? 'Writing today’s edition… (this updates by itself in a few minutes)' : greetingNow();
  document.body.classList.toggle('stale', !!(data.building && stale));
  $('#lead').textContent = b?.lead || (data.building ? 'Putting today’s edition together — this takes about a minute the first time…' : 'No edition yet. Hit “Refresh edition” below.');
  renderWeather(b?.weather, b?.city);
  renderHero(b?.extras?.photo);
  renderHourly(b?.extras?.hourly);
  renderExtras(b?.extras?.wiki);
  renderTodos();
  renderSchedule(todaySchedule());
  renderCalendar();
  renderSchool();
  renderAway(b);
  renderMail(b?.mail);
  renderSections(b?.sections || []);
  renderVideos(b?.videos || []);
  renderSources();
  renderMeta(b);
  fillSettings();
  applyDayPart();
  renderBoard();
}

function renderDateline(b) {
  const now = new Date();
  const city = b?.city || '';
  $('#dateline').innerHTML = [
    `<span><b>${esc(now.toLocaleDateString([], { weekday: 'long' }))}</b>, ${esc(now.toLocaleDateString([], { month: 'long', day: 'numeric', year: 'numeric' }))}</span>`,
    city ? `<span>${esc(city)}</span>` : '',
    b ? `<span>Edition at ${esc(fmtTime(b.generatedAt))}</span>` : '',
    `<span>Issue No. <b>${String(b?.edition || 0).padStart(3, '0')}</b></span>`,
    `<button class="theme-toggle" id="theme-toggle" type="button" aria-label="Switch light or dark theme">${document.documentElement.dataset.theme === 'dark' ? 'Light' : 'Dark'}</button>`,
  ].filter(Boolean).join('');
}

document.addEventListener('click', e => {
  const t = e.target.closest('#theme-toggle');
  if (!t) return;
  const dark = document.documentElement.dataset.theme !== 'dark';
  if (dark) document.documentElement.dataset.theme = 'dark'; else delete document.documentElement.dataset.theme;
  try { localStorage.setItem('daybreak-theme-override', JSON.stringify({ theme: dark ? 'dark' : 'light', part: dayPart().key, date: new Date().toDateString() })); } catch {}
  t.textContent = dark ? 'Light' : 'Dark';
});

function renderWeather(w, city) {
  const el = $('#weather');
  if (Array.isArray(w)) {
    el.innerHTML = w.map(x => x.error ? `<div class="w-place">${esc(x.place)}</div><p class="empty">Weather unavailable</p>` : weatherHtml(x)).join('<div class="w-gap"></div>');
    return;
  }
  if (!w) {
    el.innerHTML = `<div class="w-place">Weather</div><p class="empty">${city ? 'Weather unavailable' : 'Add your city in Settings for weather and local news.'}</p>`;
    return;
  }
  el.innerHTML = weatherHtml(w);
}

function weatherHtml(w) {
  return `
    <div class="w-place">${esc(w.place)}</div>
    <span class="w-icon" aria-hidden="true">${esc(w.icon)}</span>
    <div class="w-temp">${esc(w.temp)}${esc(w.unit)}</div>
    <div class="w-text">${esc(w.text)}</div>
    <div class="w-sub">H ${esc(w.high)}° · L ${esc(w.low)}°${w.rain != null ? ` · ${esc(w.rain)}% rain` : ''}</div>
    <div class="w-sub">Feels like ${esc(w.feels)}°</div>`;
}

// Real icons for where a to-do or update came from.
const SOURCE_ICON = { gmail: 'mail.google.com', outlook: 'outlook.office.com', calendar: 'calendar.google.com', google: 'calendar.google.com', school: 'induslms.com', lms: 'induslms.com' };
function sourceIcon(src, label) {
  const host = SOURCE_ICON[src];
  if (!host) return '';
  return `<img class="src-ic" src="https://www.google.com/s2/favicons?domain=${host}&sz=64" alt="${esc(label || SOURCE_LABEL[src] || src)}" title="${esc(label || SOURCE_LABEL[src] || src)}" loading="lazy" data-drop>`;
}

function renderTodos() {
  const list = data.tasks || [];
  const open = list.filter(t => !t.done).length;
  $('#todo-count').textContent = list.length ? `${open} left` : '';
  document.title = `${open ? `(${open}) ` : ''}${dayPart().word} Brief`;
  $('#todos').innerHTML = list.length ? list.map(t => `
    <li class="check-item ${t.done ? 'done' : ''} ${t.priority === 'high' && !t.done ? 'is-high' : ''}" data-id="${esc(t.id)}">
      <input type="checkbox" class="box" ${t.done ? 'checked' : ''} aria-label="Done: ${esc(t.text)}">
      <div>
        <div class="check-text">${link(t.link, esc(t.text))} ${sourceIcon(t.source)}</div>
        ${t.detail ? `<p class="todo-why">${esc(t.detail)}</p>` : ''}
        ${t.carriedDays ? `<div class="check-meta"><span>Carried over ${t.carriedDays} day${t.carriedDays > 1 ? 's' : ''}</span></div>` : ''}
      </div>
      <button class="x" title="Remove" aria-label="Remove">×</button>
    </li>`).join('') : `<p class="empty">Nothing on your list yet.</p>`;
}

function renderSchedule(events) {
  $('#event-count').textContent = events.length ? `${events.length} event${events.length > 1 ? 's' : ''}` : '';
  const now = Date.now();
  $('#schedule').innerHTML = events.length ? events.map(e => {
    const start = Date.parse(e.start), end = Date.parse(e.end);
    const cls = !e.allDay && end < now ? 'past' : (!e.allDay && start <= now && end > now ? 'now' : '');
    const sub = [e.location, e.provider === 'outlook' ? 'Outlook' : e.provider === 'google' ? 'Google' : ''].filter(Boolean).join(' · ');
    return `<li class="${cls}">
      <span class="t">${e.allDay ? 'All day' : esc(fmtTime(e.start))}</span>
      <div>
        <div class="ev-title">${link(e.link, esc(e.title))}${safeUrl(e.meet) ? ` · ${link(e.meet, 'Join')}` : ''}</div>
        ${sub ? `<div class="ev-sub">${esc(sub)}${e.allDay ? '' : ` · until ${esc(fmtTime(e.end))}`}</div>` : ''}
        ${e.prep ? `<div class="prep">${esc(e.prep)}</div>` : ''}
      </div></li>`;
  }).join('') : `<p class="empty">${data.connections?.google?.connected || data.connections?.microsoft?.connected || data.demo ? 'Nothing scheduled today.' : 'Connect Google or Outlook to see your calendar.'}</p>`;
}

function renderSchool() {
  const items = data.school || [];
  const c = data.connections?.lms || {};
  const open = items.filter(i => !i.done).length;
  $('#school-meta').textContent = `${open} pending`;
  $('#school').innerHTML = items.length ? items.map(i => {
    const d = dueLabel(i.due);
    return `<li class="check-item ${i.done ? 'done' : ''}" data-sid="${esc(i.id)}">
      <input type="checkbox" class="box" ${i.done ? 'checked' : ''} aria-label="Done: ${esc(i.title)}">
      <span class="kind ${esc(i.kind)}">${esc(i.kind)}</span>
      <div><div class="check-text">${esc(i.title)}</div>
        <div class="check-meta"><span class="subject">${esc(i.subject || '')}</span><span class="origin">${i.origin === 'lms' ? '· from LMS' : ''}</span></div></div>
      <span class="due ${d.cls}">${esc(d.text)}</span>
      ${i.origin === 'you' ? '<button class="x" title="Remove" aria-label="Remove">×</button>' : '<span></span>'}
    </li>`;
  }).join('') : `<p class="empty">No schoolwork tracked yet — add your IAs, EEs and tests above.</p>`;
  const hint = $('#lms-hint');
  if (!data.demo && c.installed && c.error) {
    hint.hidden = false;
    hint.innerHTML = `Indus LMS isn’t syncing: ${esc(c.error)}. Sign in once in Terminal with <code>cd ~/induslms-agent && .venv/bin/python lms.py login ${esc(c.account || 'your-school-email')}</code>, then refresh.`;
  } else if (!data.demo && !c.installed) {
    hint.hidden = false;
    hint.innerHTML = `Indus LMS sync needs <code>induslms-agent</code> at <code>${esc(c.dir)}</code>.`;
  } else if (c.syncedAt) {
    hint.hidden = false;
    hint.textContent = `LMS synced ${ago(c.syncedAt)}.`;
  } else hint.hidden = true;
}

function awayItems() {
  const b = data.brief, away = b?.away || [];
  const lms = [...(b?.lms?.newResources || []).map(r => ({ headline: `New on the LMS: ${r.title}`, tag: 'School', detail: r.teacher ? `Shared by ${r.teacher}.` : '', links: [{ provider: 'lms' }] }))];
  return away.length ? away : lms;
}

function renderAway(b) {
  const all = awayItems();
  $('#away').innerHTML = all.length ? all.slice(0, 6).map((a, i) => {
    const first = (a.links || []).find(l => safeUrl(l.url));
    const prov = (a.links || []).find(l => l.provider)?.provider;
    return `<li><span class="num">${String(i + 1).padStart(2, '0')}</span><div>
      <h4>${first ? link(first.url, esc(a.headline)) : esc(a.headline)}${a.tag ? ` <em class="tag">${esc(a.tag)}</em>` : ''}</h4>
      ${a.detail ? `<p>${esc(a.detail)} ${sourceIcon(prov === 'gmail' ? 'gmail' : prov === 'outlook' ? 'outlook' : prov === 'lms' ? 'lms' : '')}</p>` : ''}
    </div></li>`;
  }).join('')
    : `<p class="empty">${b?.ai === false ? site ? 'Recaps appear once you add an AI editor in Set up.' : 'Recaps appear once an AI editor is set up (see SETUP.md).' : 'All quiet while you were away.'}</p>`;
}

function mailRow(m) {
  const sender = String(m.fromEmail || '').toLowerCase();
  return `<div class="mail-item">${avatar(m.from)}${link(m.link, `<span class="acct">${esc(ago(m.date))}</span><div class="from">${esc(m.from)}</div><div class="subj">${esc(m.subject)}</div>`)}<div class="line">${esc(m.line)}</div>${sender.includes('@') ? `<button class="nr" type="button" data-ignore="${esc(sender)}" title="Hide mail from ${esc(sender)} from now on">Not relevant</button>` : ''}</div>`;
}

function renderMail(mail) {
  // School (Outlook / Apple Mail) and personal (Gmail) are kept apart.
  const isSchool = m => m.provider !== 'gmail';
  const c = data.connections || {};
  for (const [key, test, connected, hint] of [
    ['school', isSchool, c.microsoft?.connected || data.brief?.status?.outlook?.state === 'ok', site ? 'Connect Outlook in Set up to see your mail here.' : 'School mail appears here once Outlook or Apple Mail is connected.'],
    ['personal', m => !isSchool(m), c.google?.connected, site ? 'Connect Gmail in Set up to see your mail here.' : 'Connect Google (bottom of the page) to see your Gmail here.'],
  ]) {
    const pick = list => (list || []).filter(test);
    const box = { needsYou: pick(mail?.needsYou), fyi: pick(mail?.fyi), newsletters: pick(mail?.newsletters) };
    const hidden = pick(mail?.hidden);
    const hiddenHtml = hidden.length ? `<details class="hidden-mail"><summary>${hidden.length} hidden as not relevant</summary><ul>${hidden.map(h => `<li>${esc(h.from)} — ${esc(h.subject)} <span>(${esc(h.why)})</span></li>`).join('')}</ul></details>` : '';
    const el = $(`#mail-${key}`);
    const meta = $(`#mail-meta-${key}`);
    if (!box.needsYou.length && !box.fyi.length && !box.newsletters.length) {
      el.innerHTML = `<p class="empty">${connected || data.demo ? 'Nothing new since your last brief.' : hint}</p>` + hiddenHtml;
      meta.textContent = '';
      continue;
    }
    meta.textContent = box.needsYou.length ? `${box.needsYou.length} need${box.needsYou.length === 1 ? 's' : ''} you` : '';
    const group = (title, list, max) => list.length ? `<div class="mail-group"><h4>${title}</h4>${list.slice(0, max).map(mailRow).join('')}${list.length > max ? `<details class="more"><summary>${list.length - max} more</summary>${list.slice(max).map(mailRow).join('')}</details>` : ''}</div>` : '';
    el.innerHTML = group('Needs you', box.needsYou, 6) + group('Worth knowing', box.fyi, 4) + group('Newsletters', box.newsletters, 3) + hiddenHtml;
  }
}

function storyHtml(s, lead) {
  const img = s.image ? `<img src="${esc(s.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-drop>` : '';
  const uniq = [...new Map(s.sources.filter(x => safeUrl(x.url)).map(x => [x.name, x])).values()];
  const srcs = `<div class="srcs">${uniq.map(x => link(x.url, `${favicon(x.url)}${esc(x.name)}`)).join('')}${s.published ? `<span>${esc(ago(s.published))}</span>` : ''}</div>`;
  const first = s.sources.find(x => safeUrl(x.url))?.url;
  if (lead) return `<article class="story-lead">${link(first, img)}<h3>${link(first, esc(s.headline))}</h3><p>${esc(s.summary)}</p>${srcs}</article>`;
  return `<article class="story ${img ? '' : 'noimg'}">${img ? link(first, img) : ''}<div><h3>${link(first, esc(s.headline))}</h3><p>${esc(s.summary)}</p>${srcs}</div></article>`;
}

function sectionHtml(sec) {
  const st = sec.stories || [];
  let body;
  if (sec.local && !sec.city) {
    body = `<form class="local-form" data-local><input name="city" placeholder="Which cities? e.g. Bengaluru, Varanasi"><button>Save</button></form>`;
  } else if (!st.length) {
    body = `<p class="empty">${esc(sec.error || 'No new stories since your last brief.')}</p>`;
  } else {
    body = `<div class="stories">${storyHtml(st[0], true)}${st.length > 1 ? `<div class="story-side">${st.slice(1, 5).map(s => storyHtml(s, false)).join('')}</div>` : ''}</div>`;
  }
  return `<section class="news-section" id="sec-${esc(sec.id)}">
    <div class="section-title"><span class="kicker">${esc(sec.kicker || '')}</span><h2>${esc(sec.title)}</h2></div>
    ${sec.id === 'f1' ? f1Card(data.brief?.extras?.f1) : ''}${sec.recap ? `<p class="recap">${esc(sec.recap)}</p>` : ''}${body}${sectionVideos(sec.videos)}</section>`;
}

function sectionVideos(videos) {
  if (!videos?.length) return '';
  return `<h3 class="sv-title">New videos</h3><div class="videos section-videos">${videos.map(v => `
    <article class="video">
      ${link(v.link, `<div class="thumb"><img src="${esc(v.image)}" alt="" loading="lazy">${v.duration ? `<span class="dur">${esc(fmtDur(v.duration))}</span>` : ''}</div>`)}
      <h3>${link(v.link, esc(v.title))}</h3>
      <div class="ch">${esc(v.channel)} · ${esc(ago(v.published))}</div>
    </article>`).join('')}</div>`;
}

function renderSections(sections) {
  // Sections render in config order; neighbouring sport sections sit side by side.
  let html = sections.length ? '' : '<div class="skeleton"></div><div class="skeleton"></div>';
  for (let i = 0; i < sections.length; i++) {
    const s = sections[i];
    if (s.sport && sections[i + 1]?.sport) {
      html += `<div class="sports">${sectionHtml(s)}${sectionHtml(sections[i + 1])}</div>`;
      i++;
    } else html += sectionHtml(s);
  }
  $('#sections').innerHTML = html;
}

function renderVideos(videos) {
  const wrap = $('#videos-wrap');
  const yt = data.brief?.status?.youtube;
  wrap.hidden = !videos.length && (!yt || yt.state === 'off');
  $('#yt-meta').textContent = videos.length ? `${videos.length} new` : '';
  if (!videos.length) {
    $('#videos').innerHTML = `<p class="empty">${yt?.state === 'error' ? esc(yt.error) : 'No new uploads from your channels since the last brief.'}</p>`;
    return;
  }
  // newest first; Claude/DeepSeek's picks get a badge but keep their place
  const sorted = [...videos].sort((a, b) => Date.parse(b.published) - Date.parse(a.published));
  $('#videos').innerHTML = sorted.map(v => `
    <article class="video">
      ${link(v.link, `<div class="thumb"><img src="${esc(v.image)}" alt="" loading="lazy">${v.duration ? `<span class="dur">${esc(fmtDur(v.duration))}</span>` : ''}${v.pick ? '<span class="pick">Pick</span>' : ''}</div>`)}
      <h3>${link(v.link, esc(v.title))}</h3>
      <div class="ch">${esc(v.channel)} · ${esc(ago(v.published))}</div>
      ${v.pick ? `<div class="why">${esc(v.pick)}</div>` : ''}
    </article>`).join('');
}

function renderSources() {
  const c = data.connections || {};
  const st = data.brief?.status || {};
  const row = (name, s, note, action = '') => `<li><span class="st ${s}"></span><span class="nm">${esc(name)}</span><span class="note">${esc(note)}</span>${action}</li>`;
  const stateOf = k => st[k]?.state || 'off';
  const noteOf = (k, fallback) => st[k]?.state === 'error' ? st[k].error : st[k]?.note || (st[k]?.count != null ? `${st[k].count} items` : fallback);
  const g = c.google || {}, m = c.microsoft || {};
  if (site) {
    const btn = (part, t) => `<a class="btn" href="#" data-setup="${part}">${t}</a>`, feeds = Object.keys(st).filter(k => k.startsWith('news:')), bad = feeds.filter(k => st[k].state === 'error' || !st[k].count);
    $('#sources').innerHTML = [
      row('News and sport', bad.length ? 'error' : 'ok', bad.length ? `Nothing from ${bad.map(k => (data.brief.sections || []).find(x => x.id === k.slice(5))?.title || k.slice(5)).join(', ')}` : `${feeds.length} topics`, btn('', 'Change')),
      row(`Google${g.account ? `, ${g.account}` : ''}`, g.connected ? (stateOf('gmail') === 'error' ? 'error' : 'ok') : 'off', g.connected ? noteOf('gmail', 'Connected') : 'Gmail, Calendar and subscriptions', btn('google', g.connected ? 'Change' : 'Connect')),
      row(`Outlook${m.account ? `, ${m.account}` : ''}`, m.connected ? stateOf('outlook') : 'off', m.connected ? noteOf('outlook', 'Connected') : 'Mail and calendar', btn('microsoft', m.connected ? 'Change' : 'Connect')),
      row('YouTube', stateOf('youtube'), noteOf('youtube', 'Choose channels'), btn('youtube', 'Change')),
      row('AI editor', data.brief?.ai ? 'ok' : data.brief?.aiError ? 'error' : 'off', data.brief?.ai ? `${data.brief.aiBy} wrote this edition` : data.brief?.aiError || 'Off', btn('ai', c.ai?.provider ? 'Change' : 'Add')),
    ].join('');
    return;
  }
  const gAction = g.connected ? `<a class="btn" href="#" data-disconnect="google">Disconnect</a>` : `<a class="btn" href="/auth/google/start">Connect</a>`;
  const mAction = m.connected ? `<a class="btn" href="#" data-disconnect="microsoft">Disconnect</a>` : `<a class="btn" href="/auth/microsoft/start">Connect</a>`;
  const rows = [
    row(`Google — ${g.account || g.expected || 'Gmail, Calendar, YouTube'}`, g.connected ? (stateOf('gmail') === 'error' ? 'error' : 'ok') : 'off',
      g.connected ? noteOf('gmail', 'connected') : g.configured ? 'Not connected' : 'Needs a Google client ID (SETUP.md)', gAction),
    row(`Outlook — ${m.account || m.expected || 'school mail & calendar'}`, m.connected ? stateOf('outlook') : (stateOf('outlook') === 'ok' ? 'ok' : 'off'),
      m.connected ? noteOf('outlook', 'connected') : stateOf('outlook') === 'ok' ? `Via Apple Mail. ${noteOf('outlook', '')}` : m.configured ? 'Not connected' : 'Needs a Microsoft client ID (SETUP.md)', mAction),
    row('Indus LMS', c.lms?.error ? 'error' : c.lms?.syncedAt ? 'ok' : 'off', c.lms?.error || (c.lms?.syncedAt ? `synced ${ago(c.lms.syncedAt)}` : 'not synced yet')),
    row('YouTube uploads', stateOf('youtube'), noteOf('youtube', '')),
    row(`AI editor${c.ai?.provider ? ` — ${c.ai.provider === 'claude' ? 'Claude' : 'OpenCode Go'}` : ''}`, data.brief?.ai ? 'ok' : (c.ai?.provider ? 'error' : 'off'), data.brief?.ai ? `${data.brief.aiBy || 'AI'} wrote this edition` : (data.brief?.aiError || 'Add ANTHROPIC_API_KEY or OPENCODE_API_KEY to .env')),
    row('News & sport', Object.keys(st).filter(k => k.startsWith('news:')).some(k => st[k].state === 'error') ? 'error' : 'ok',
      Object.keys(st).filter(k => k.startsWith('news:')).map(k => `${k.slice(5)} ${st[k].count ?? '×'}`).join(' · ')),
  ];
  $('#sources').innerHTML = rows.join('');
}

function renderMeta(b) {
  $('#meta').innerHTML = b
    ? `Issue ${esc(b.edition)} · written ${esc(new Date(b.generatedAt).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }))} by ${esc(b.ai ? (b.aiBy || 'AI') : 'simple rules')}. Covers everything since ${esc(new Date(b.since).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }))}.`
    : 'No edition yet.';
  $('#refresh').disabled = !!data.building;
  $('#refresh').textContent = data.building ? 'Writing edition…' : 'Refresh edition';
}

let settingsFilled = false;
function fillSettings() {
  if (settingsFilled || !data.config) return;
  const f = $('#settings');
  for (const k of ['name', 'city', 'briefTime']) if (f[k]) f[k].value = data.config[k] || '';
  const r = data.config.mailRules || {};
  f.ruleSenders.value = r.senders || ''; f.ruleNames.value = r.names || ''; f.ruleSubjects.value = r.subjects || '';
  f.hidePromos.checked = r.hidePromotions !== false;
  f.autoOpen.checked = data.config.autoOpen !== false;
  settingsFilled = true;
}

// ---------------------------------------------------------------- actions
async function load() {
  data = await api('/api/brief');
  render();
  clearTimeout(pollTimer);
  if (data.building) pollTimer = setTimeout(load, 4000);
}

document.addEventListener('change', async e => {
  if (!e.target.classList.contains('box')) return;
  const li = e.target.closest('li');
  const done = e.target.checked;
  li.classList.toggle('done', done);
  if (data.demo) {
    const item = [...data.tasks, ...data.school].find(x => x.id === (li.dataset.id || li.dataset.sid));
    if (item) item.done = done;
    renderTodos(); renderSchool(); return renderBoard();
  }
  try {
    if (li.dataset.id) await api(`/api/tasks/${encodeURIComponent(li.dataset.id)}`, { method: 'PATCH', body: { done } });
    if (li.dataset.sid) await api(`/api/school/${encodeURIComponent(li.dataset.sid)}`, { method: 'PATCH', body: { done } });
    const fresh = await api('/api/brief');
    data.tasks = fresh.tasks; data.school = fresh.school;
    renderTodos(); renderSchool(); renderBoard();
  } catch (err) { toast(err.message); }
});

document.addEventListener('click', async e => {
  const x = e.target.closest('.x');
  if (x) {
    const li = x.closest('li');
    if (data.demo) { li.remove(); return; }
    if (li.dataset.id) await api(`/api/tasks/${encodeURIComponent(li.dataset.id)}`, { method: 'DELETE' });
    if (li.dataset.sid) await api(`/api/school/${encodeURIComponent(li.dataset.sid)}`, { method: 'DELETE' });
    return load();
  }
  const nr = e.target.closest('[data-ignore]');
  if (nr) {
    const sender = nr.dataset.ignore;
    const drop = () => {
      for (const k of ['needsYou', 'fyi', 'newsletters']) data.brief.mail[k] = (data.brief.mail[k] || []).filter(m => String(m.fromEmail || '').toLowerCase() !== sender);
      renderMail(data.brief.mail); renderBoard();
    };
    if (data.demo) return drop();
    try {
      await api('/api/mail/ignore', { method: 'POST', body: { sender } });
      drop();
      settingsFilled = false;
      data.config = await api('/api/config');
      fillSettings();
      toast(`Hidden from now on: ${sender}`);
    } catch (err) { toast(err.message); }
    return;
  }
  const dc = e.target.closest('[data-disconnect]');
  if (dc) {
    e.preventDefault();
    if (!confirm(`Disconnect ${dc.dataset.disconnect}? You can reconnect any time.`)) return;
    await api(`/api/disconnect/${dc.dataset.disconnect}`, { method: 'POST' });
    return load();
  }
});

document.addEventListener('submit', async e => {
  if (!e.target.matches('[data-add-todo]')) return;
  e.preventDefault();
  const text = e.target.text.value.trim();
  if (!text) return;
  e.target.text.value = '';
  const inWidget = !!e.target.closest('.widget');
  if (data.demo) data.tasks.push({ id: 'n' + Date.now(), text, source: 'you', done: false });
  else {
    try { await api('/api/tasks', { method: 'POST', body: { text } }); data.tasks = (await api('/api/brief')).tasks; } catch (err) { return toast(err.message); }
  }
  renderTodos(); renderBoard();
  if (inWidget) $('.widget [data-add-todo] input')?.focus(); // ready for the next one
});

$('#add-school-toggle').addEventListener('click', () => {
  const f = $('#school-form');
  f.hidden = !f.hidden;
  if (!f.hidden) f.what.focus();
});

$('#school-form').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target;
  const body = { title: f.what.value, subject: f.subject.value, kind: f.kind.value, due: f.due.value || null };
  if (data.demo) { data.school.push({ ...body, id: 'm' + Date.now(), origin: 'you' }); f.reset(); renderSchool(); return renderBoard(); }
  await api('/api/school', { method: 'POST', body });
  f.reset();
  data.school = (await api('/api/brief')).school;
  renderSchool(); renderBoard();
  toast('Added to schoolwork');
});

$('#settings').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target;
  const before = data.config?.city;
  data.config = await api('/api/config', { method: 'POST', body: { name: f.name.value, city: f.city.value, briefTime: f.briefTime.value || '06:30', autoOpen: f.autoOpen.checked, mailRules: { senders: f.ruleSenders.value, names: f.ruleNames.value, subjects: f.ruleSubjects.value, hidePromotions: f.hidePromos.checked } } });
  toast('Settings saved');
  if (before !== data.config.city) refresh();
});

document.addEventListener('submit', async e => {
  if (!e.target.matches('[data-local]')) return;
  e.preventDefault();
  const city = e.target.city.value.trim();
  if (!city) return;
  await api('/api/config', { method: 'POST', body: { city } });
  settingsFilled = false;
  refresh();
});

async function refresh() {
  await api('/api/refresh', { method: 'POST' });
  data.building = true;
  render();
  setTimeout(load, 1500);
}
$('#refresh').addEventListener('click', refresh);

if (new URLSearchParams(location.search).get('connected')) {
  toast(`Connected ${new URLSearchParams(location.search).get('connected')} — rebuilding your edition`);
  history.replaceState(null, '', '/');
}

// Keep "now" markers and the tab count fresh if the tab stays open all day.
setInterval(() => { if (data && !data.building) renderSchedule(todaySchedule()); }, 5 * 60 * 1000);
// Notice changes made elsewhere: the morning edition, or something ticked off on another device.
let rev = null;
async function watchForChanges() {
  const check = async () => {
    if (document.hidden) return;
    const r = await api('/api/rev').catch(() => null);
    if (!r) return;
    if (remote) $('#sync-note').textContent = r.note;
    if (rev === null || r.rev === rev) { rev = r.rev; return; }
    const at = document.activeElement, typing = at?.matches?.('input:not([type=checkbox]), textarea, select') && (at.value || at.closest('#sheet'));
    if (typing || document.querySelector('dialog[open], form.cal-form:not([hidden]), form.school-form:not([hidden]), body.arranging')) return; // not while you're in the middle of something
    const fresh = await api('/api/brief').catch(() => null);
    if (fresh) { rev = r.rev; data = fresh; render(); }
  };
  await check();
  setInterval(check, 15 * 1000);
  document.addEventListener('visibilitychange', check);
}

/** Settings on the Mac: choose the passphrase that opens Daybreak on your phone. On the phone: sign out. */
async function cloudBox(c) {
  const box = $('#cloud');
  if (site) {
    box.hidden = !!data?.demo;
    box.innerHTML = `<h3>Your data</h3><p class="note">Saved only in this browser. Make a backup before you clear your browsing data or switch devices. Keys and sign-ins aren’t included.</p>
      <div><button type="button" class="ghost" id="s-save">Back up</button> <button type="button" class="ghost" id="s-load">Restore</button> <button type="button" class="ghost" id="s-wipe">Erase everything</button></div><input type="file" accept=".json,application/json" hidden>
      <p class="note">Prefer an app on your Mac? <a href="https://github.com/Ayanprakash35/daybreak" target="_blank" rel="noopener">Daybreak is open source</a>.</p>`;
    const file = box.querySelector('input');
    $('#s-save').onclick = site.backUp; $('#s-load').onclick = () => file.click();
    file.onchange = () => site.restore(file.files[0]).catch(e => toast(e.message));
    $('#s-wipe').onclick = () => { if (confirm('Erase your to-dos, calendar, settings, keys and sign-ins from this browser? This can’t be undone.')) site.erase(); };
    return;
  }
  if (remote) {
    const on = remote.hasPasskey(), can = on || await remote.canPasskey();
    box.hidden = false;
    box.innerHTML = `<h3>This device</h3><p class="note">${on ? 'Opens with your fingerprint or face.' : can ? 'You can open Daybreak with your fingerprint or face instead of the passphrase.' : 'Opens with your passphrase.'}</p>
      ${can ? `<button class="${on ? 'ghost' : ''}" type="button" id="cloud-touch">${on ? 'Stop using fingerprint or face' : 'Use fingerprint or face'}</button>` : ''} <button class="ghost" type="button" id="cloud-out">Sign out</button>`;
    if (can) $('#cloud-touch').onclick = async () => { try { on ? await remote.dropPasskey() : await remote.addPasskey(); cloudBox(); toast(on ? 'Back to the passphrase on this device' : 'Done. Next time, just use your fingerprint or face.'); } catch (e) { toast(e.message); } };
    $('#cloud-out').onclick = () => { if (confirm('Sign out on this device? The saved brief is removed, along with any change that hasn’t been sent yet.')) remote.lock(); };
    return;
  }
  c ||= await api('/api/cloud').catch(() => ({}));
  box.hidden = !c.available;
  if (!c.available) return;
  const state = c.error ? c.error : c.ready ? `On. ${c.at ? `Last synced ${fmtTime(c.at)}.` : 'Syncing…'}` : 'Choose a passphrase to switch it on.';
  box.innerHTML = `<h3>Phone and iPad</h3><p class="note">${c.ready ? `Open <a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.url.replace('https://', ''))}</a> and enter your passphrase.` : 'Your brief is locked on this Mac before it goes online, and only the passphrase opens it.'} ${esc(state)}</p>
    <form autocomplete="off"><label>${c.ready ? 'Change the passphrase' : 'Passphrase'} (12 characters or more; a few random words work well) <input name="one" type="password" autocomplete="new-password" minlength="12" required></label><label>Same again <input name="two" type="password" autocomplete="new-password" required></label><button type="submit">${c.ready ? 'Change it' : 'Switch on'}</button></form>`;
  box.querySelector('form').onsubmit = async e => {
    e.preventDefault(); const f = e.target;
    if (f.one.value !== f.two.value) return toast('The two passphrases are different');
    f.querySelector('button').disabled = true;
    try { await cloudBox(await api('/api/cloud/passphrase', { method: 'POST', body: { passphrase: f.one.value } })); toast('Done. Open the link on your phone.'); } catch (err) { toast(err.message); f.querySelector('button').disabled = false; }
  };
}

if (site) {
  const b = document.createElement('button');
  Object.assign(b, { type: 'button', className: 'ghost small', id: 'set-up', textContent: 'Set up' }); $('#add-flight').before(b);
  const open = async part => { if (await site.setUp(part)) { settingsFilled = false; await load(); } };
  b.onclick = () => open('');
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-setup]'); if (t) { e.preventDefault(); open(t.dataset.setup); }
    if (e.target.closest('a[href="/calendar.ics"]')) { e.preventDefault(); site.saveIcs(); }
  });
  for (const [id, t] of [['school', 'Outlook'], ['personal', 'Gmail']]) $(`#inbox-${id} .sub`).textContent = t;
}

initBoard({
  site: !!site,
  get data() { return data; },
  esc, safeUrl, link, api, toast, fmtTime, ago, dueLabel, avatar, awayItems, sunTimes, todaySchedule, allCalEvents,
  changed: quiet => { if (!quiet) renderCalendar(); renderBoard(); },
  ymd: d => ymd(d), t12: t => t12(t),
});
const started = remote ? remote.ready({ toast }) : Promise.resolve();
started.then(load).then(() => { if (remote) { $('#sync-note').textContent = remote.note(); } watchForChanges(); cloudBox(); }).catch(err => { $('#lead').textContent = `Couldn’t reach the Daybreak server: ${err.message}`; });

// ---------------------------------------------------------------- calendar
const ymd = d => d.toLocaleDateString('en-CA');
const t12 = t => { if (!t) return ''; const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
let calMonth = (() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); })();

/** Today = the edition's events (Google/Outlook) + your Daybreak events for today, live. */
function todaySchedule() {
  const today = ymd(new Date());
  const local = (data.calendar || []).filter(e => e.date === today).map(e => ({
    provider: 'daybreak', id: e.id, title: e.title,
    start: e.start ? new Date(`${e.date}T${e.start}:00`).toISOString() : e.date,
    end: e.start ? new Date(`${e.date}T${e.end || e.start}:00`).toISOString() : e.date,
    allDay: !e.start, location: [e.reporting ? `Report ${t12(e.reporting)}` : '', e.notes].filter(Boolean).join(' · '),
  }));
  const fromBrief = (data.brief?.schedule || []).filter(e => e.provider !== 'daybreak' && (data.brief?.date === today));
  return [...fromBrief, ...local].sort((a, b) => String(a.start).localeCompare(String(b.start)));
}

function allCalEvents() {
  const mine = (data.calendar || []).map(e => ({ ...e, source: 'mine' }));
  const g = (data.brief?.calendarGoogle || []).map(e => ({
    source: 'google', title: e.title, kind: 'google', link: e.link,
    date: e.allDay ? String(e.start).slice(0, 10) : ymd(new Date(e.start)),
    start: e.allDay ? '' : new Date(e.start).toTimeString().slice(0, 5),
    end: e.allDay ? '' : new Date(e.end).toTimeString().slice(0, 5),
  }));
  return [...mine, ...g].sort((a, b) => (a.date + (a.start || '')).localeCompare(b.date + (b.start || '')));
}

function renderCalendar() {
  const evs = allCalEvents();
  const today = ymd(new Date());
  // month grid (weeks start Monday)
  const first = new Date(calMonth);
  const startPad = (first.getDay() + 6) % 7;
  const gridStart = new Date(first); gridStart.setDate(1 - startPad);
  $('#cal-title').textContent = calMonth.toLocaleDateString([], { month: 'long', year: 'numeric' });
  let html = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => `<div class="dow">${d}</div>`).join('');
  for (let i = 0; i < 42; i++) {
    const d = new Date(gridStart); d.setDate(gridStart.getDate() + i);
    const key = ymd(d);
    if (i >= 35 && d.getMonth() !== calMonth.getMonth()) break;
    const dayEvs = evs.filter(e => e.date === key);
    html += `<div class="cal-day ${d.getMonth() !== calMonth.getMonth() ? 'out' : ''} ${key === today ? 'today' : ''}" data-day="${key}" title="Add an event on ${esc(d.toDateString())}">
      <div class="n">${d.getDate()}</div>${dayEvs.slice(0, 3).map(e => `<span class="ev ${esc(e.kind)} ${e.source === 'google' ? 'google' : ''}" ${e.source === 'mine' ? `data-edit="${esc(e.id)}"` : ''} title="${esc(e.title)}${e.start ? ' · ' + t12(e.start) : ''}">${e.start ? esc(t12(e.start).replace(':00', '').replace(' ', '')) + ' ' : ''}${esc(e.title)}</span>`).join('')}${dayEvs.length > 3 ? `<span class="ev">+${dayEvs.length - 3}</span>` : ''}</div>`;
  }
  $('#cal-grid').innerHTML = html;
  renderExamHero(evs);
  // coming up: next 45 days
  const until = ymd(new Date(Date.now() + 45 * 86400e3));
  const soon = evs.filter(e => e.date >= today && e.date <= until);
  const exams = soon.filter(e => e.kind === 'Exam').length;
  $('#cal-meta').textContent = exams ? `${exams} exam${exams > 1 ? 's' : ''} coming up` : '';
  $('#cal-list').innerHTML = soon.length ? soon.map(e => {
    const d = new Date(e.date + 'T00:00:00');
    const n = Math.round((d - new Date(today + 'T00:00:00')) / 86400000);
    const inTxt = n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : `in ${n} days`;
    const sub = [e.start ? `${t12(e.start)}${e.end ? '–' + t12(e.end) : ''}` : 'All day', e.reporting ? `report ${t12(e.reporting)}` : '', e.source === 'google' ? 'Google Calendar' : e.kind, e.notes].filter(Boolean).join(' · ');
    return `<li ${e.source === 'mine' ? `data-edit="${esc(e.id)}" style="cursor:pointer" title="Click to edit"` : ''}>
      <div class="d"><b>${d.getDate()}</b><span>${esc(d.toLocaleDateString([], { month: 'short' }))} · ${esc(d.toLocaleDateString([], { weekday: 'short' }))}</span></div>
      <div><div class="t">${e.source === 'google' ? link(e.link, esc(e.title)) : esc(e.title)}</div><div class="s">${esc(sub)}</div></div>
      <span class="in ${n <= 7 ? 'soon' : ''}">${esc(inTxt)}</span></li>`;
  }).join('') : '<p class="empty">Nothing in the next six weeks. Click a day to add something.</p>';
}

function openCalForm(ev = {}, date = '') {
  const f = $('#cal-form');
  f.hidden = false;
  f.evid.value = ev.id || '';
  f.what.value = ev.title || '';
  f.date.value = ev.date || date || ymd(new Date());
  f.start.value = ev.start || ''; f.end.value = ev.end || ''; f.reporting.value = ev.reporting || '';
  f.kind.value = ev.kind || (site ? 'Event' : 'Exam');
  f.notes.value = ev.notes || '';
  $('#cal-save').textContent = ev.id ? 'Save changes' : 'Add';
  $('#cal-delete').hidden = !ev.id;
  f.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  f.what.focus();
}

$('#add-cal-toggle').addEventListener('click', () => { const f = $('#cal-form'); if (!f.hidden && !f.evid.value) { f.hidden = true; return; } openCalForm(); });
$('#cal-cancel').addEventListener('click', () => { $('#cal-form').hidden = true; });
$('#cal-prev').addEventListener('click', () => { calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() - 1, 1); renderCalendar(); });
$('#cal-next').addEventListener('click', () => { calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() + 1, 1); renderCalendar(); });

$('#cal-card').addEventListener('click', e => {
  const ed = e.target.closest('[data-edit]');
  if (ed) { e.stopPropagation(); const ev = (data.calendar || []).find(x => x.id === ed.dataset.edit); if (ev) openCalForm(ev); return; }
  if (e.target.closest('a')) return;
  const day = e.target.closest('[data-day]');
  if (day) openCalForm({}, day.dataset.day);
});

async function reloadCalendar() {
  data.calendar = (await api('/api/calendar')).local;
  renderCalendar(); renderSchedule(todaySchedule()); renderBoard();
}

$('#cal-form').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target;
  const body = { title: f.what.value, date: f.date.value, start: f.start.value, end: f.end.value, reporting: f.reporting.value, kind: f.kind.value, notes: f.notes.value };
  try {
    if (f.evid.value) await api(`/api/calendar/${encodeURIComponent(f.evid.value)}`, { method: 'PATCH', body });
    else await api('/api/calendar', { method: 'POST', body });
    toast(f.evid.value ? 'Event updated' : 'Added to calendar');
    f.hidden = true;
    const d = new Date(body.date + 'T00:00:00'); calMonth = new Date(d.getFullYear(), d.getMonth(), 1);
    await reloadCalendar();
  } catch (err) { toast(err.message); }
});

$('#cal-delete').addEventListener('click', async () => {
  const f = $('#cal-form');
  if (!f.evid.value || !confirm(`Delete “${f.what.value}”?`)) return;
  await api(`/api/calendar/${encodeURIComponent(f.evid.value)}`, { method: 'DELETE' });
  f.hidden = true; toast('Event deleted');
  await reloadCalendar();
});

// ---------------------------------------------------------------- v3 visuals
// Masthead photo: half the time today's Bing photo for this part of the day, half the time one of yours.
let myPhotos = null, heroPick = null;
started.then(() => api('/api/photos')).then(list => { myPhotos = Array.isArray(list) ? list : []; renderHero(data?.brief?.extras?.photo); }).catch(() => { myPhotos = []; renderHero(data?.brief?.extras?.photo); });
function pickHero(photoSet) {
  const part = dayPart().photo;
  const bing = photoSet?.byTime?.[part] || photoSet;
  if (heroPick && heroPick.part === part && (heroPick.own || heroPick.photo === bing)) return heroPick.photo;
  const mine = myPhotos || [];
  const own = mine.length && (!bing?.image || Math.random() < 0.5);
  heroPick = { part, own, photo: own ? mine[Math.floor(Math.random() * mine.length)] : bing };
  return heroPick.photo;
}

function renderHero(photoSet) {
  const img = $('#hero-img'), frame = $('#hero-photo');
  if (myPhotos === null) return; // wait for your photo list, so the picture doesn't swap after loading
  const photo = pickHero(photoSet);
  if (!photo?.image) { img.hidden = true; return; }
  frame.href = safeUrl(photo.link) || photo.image || '#';
  frame.setAttribute('aria-label', `Photo: ${photo.title || photo.caption}`);
  const src = photo.own ? photo.image : (window.innerWidth < 900 ? photo.imageSmall : photo.image);
  if (img.getAttribute('src') !== src) { img.onload = () => { img.hidden = false; }; img.src = src; }
  img.alt = photo.caption || '';
  const cap = $('#hero-cap');
  cap.href = frame.href; cap.textContent = [photo.title || photo.caption, photo.credit ? (photo.own ? photo.credit : `© ${photo.credit}`) : ''].filter(Boolean).join(' · ');
  renderCredits();
}

function renderCredits() {
  const x = data.brief?.extras || {};
  const parts = [];
  const ph = heroPick?.photo || x.photo?.byTime?.[dayPart().photo] || x.photo;
  if (ph?.own) parts.push(`Masthead photo: ${esc(ph.caption)}, yours`);
  else if (ph) parts.push(`Masthead photo: ${link(ph.link, esc(ph.caption || ph.title))}${ph.credit ? ` © ${esc(ph.credit)}` : ''}, via Bing`);
  if (x.wiki?.potd) parts.push(`Picture of the day: ${link(x.wiki.potd.link, 'Wikimedia Commons')}${x.wiki.potd.credit ? `, ${esc(x.wiki.potd.credit)}` : ''}`);
  $('#credits').innerHTML = parts.join(' · ');
}

/** The next hours as one temperature line, rain chance as quiet bars beneath. */
function renderHourly(h) {
  const el = $('#hourly');
  const hrs = h?.hours || [];
  if (hrs.length < 3) { el.innerHTML = ''; return; }
  const W = 1000, H = 132, padX = 40, top = 30, base = 86, n = hrs.length;
  const temps = hrs.map(x => x.temp), lo = Math.min(...temps), hi = Math.max(...temps), span = Math.max(1, hi - lo);
  const x = i => padX + i * (W - 2 * padX) / (n - 1);
  const y = t => base - (t - lo) / span * (base - top);
  const pts = hrs.map((p, i) => [x(i), y(p.temp)]);
  const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
  const label = hh => hh === 0 ? '12am' : hh < 12 ? `${hh}am` : hh === 12 ? '12pm' : `${hh - 12}pm`;
  const rainMax = Math.max(...hrs.map(p => p.rain || 0));
  el.innerHTML = `<div class="hh"><b>${esc(h.city)}, next hours</b><span>${hi}° high · ${lo}° low${rainMax >= 30 ? ` · rain likely, up to ${rainMax}%` : ''}</span></div>
    <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Temperature from ${esc(label(hrs[0].hour))}: ${hrs.map(p => p.temp + '°').join(', ')}">
      ${hrs.map((p, i) => p.rain >= 20 ? `<rect class="rain" x="${(x(i) - 14).toFixed(1)}" width="28" y="${(H - 22 - p.rain * .28).toFixed(1)}" height="${(p.rain * .28).toFixed(1)}" rx="3"/>` : '').join('')}
      <path class="line" d="${d}" vector-effect="non-scaling-stroke"/>
      ${pts.map((p, i) => `<circle class="dot" cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="3.5" vector-effect="non-scaling-stroke"/><text class="t" x="${p[0].toFixed(1)}" y="${(p[1] - 10).toFixed(1)}">${hrs[i].temp}°</text>`).join('')}
      ${hrs.map((p, i) => `<text class="hr" x="${x(i).toFixed(1)}" y="${H - 2}">${label(p.hour)}</text>`).join('')}
    </svg>`;
}

function renderExamHero(evs) {
  let box = $('#exam-hero');
  if (!box) { box = document.createElement('div'); box.id = 'exam-hero'; $('#cal-card .cal-grid-wrap').before(box); }
  const today = ymd(new Date());
  const exams = evs.filter(e => e.kind === 'Exam' && e.date >= today);
  if (!exams.length) { box.className = ''; box.innerHTML = ''; return; }
  const next = exams[0];
  const days = Math.round((new Date(next.date + 'T00:00:00') - new Date(today + 'T00:00:00')) / 86400000);
  const d = new Date(next.date + 'T00:00:00');
  box.className = `exam-hero${days <= 7 ? ' soon' : ''}`;
  box.innerHTML = `<div class="big">${days === 0 ? 'Today' : days}<small>${days === 0 ? '' : days === 1 ? 'day to go' : 'days to go'}</small></div>
    <div><h3>${esc(next.title)}</h3><p>${esc(d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' }))}${next.start ? `, ${t12(next.start)}` : ''}${next.reporting ? ` (report ${t12(next.reporting)})` : ''} · ${exams.length} exam${exams.length > 1 ? 's' : ''} left</p>
    <div class="exam-dots">${exams.map((e, i) => `<span class="${i === 0 ? 'next' : ''}" title="${esc(e.title)}">${esc(new Date(e.date + 'T00:00:00').toLocaleDateString([], { day: 'numeric', month: 'short' }))} · ${esc(e.title.replace(/\s*\(.*?\)\s*/g, ' ').trim())}</span>`).join('')}</div></div>`;
}

function f1Card(f) {
  if (!f?.raceAt) return '';
  const now = Date.now();
  const ms = Math.max(0, Date.parse(f.raceAt) - now);
  const dd = Math.floor(ms / 86400000), hh = Math.floor(ms % 86400000 / 3600000), mm = Math.floor(ms % 3600000 / 60000);
  const when = iso => new Date(iso).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
  return `<div class="f1-card" data-race="${esc(f.raceAt)}">
    <div class="rnd">Round ${esc(f.round)} of the ${esc(f.season)} season</div>
    <h3>${link(f.link, esc(f.name))}</h3>
    <div class="where">${esc(f.circuit)}, ${esc(f.locality)}</div>
    <div class="cd">${ms ? `<div><b>${dd}</b><small>days</small></div><div><b>${hh}</b><small>hours</small></div><div><b>${mm}</b><small>min</small></div>` : '<div><b>Today</b><small>race day</small></div>'}</div>
    <div class="sess">${f.sessions.map(s => `<span class="${Date.parse(s.at) < now ? 'done' : ''}">${esc(s.name)}</span><b class="${Date.parse(s.at) < now ? 'done' : ''}">${esc(when(s.at))}</b>`).join('')}</div>
    ${f.standings?.length ? `<div class="stand">${f.standings.map(s => `<div><span class="p">${s.pos}</span><span>${esc(s.name)} <span class="t">${esc(s.team)}</span></span><b>${s.points}</b></div>`).join('')}</div>` : ''}
  </div>`;
}

function renderExtras(w) {
  const wrap = $('#extras-wrap');
  if (!w?.potd?.image && !w?.onThisDay?.length) { wrap.hidden = true; return; }
  wrap.hidden = false;
  const md = new Date().toLocaleDateString([], { day: 'numeric', month: 'long' });
  $('#extras').innerHTML = `
    ${w.potd?.image ? `<div class="potd"><a class="frame" href="${esc(safeUrl(w.potd.link) || '#')}" target="_blank" rel="noopener"><img src="${esc(w.potd.image)}" alt="${esc(w.potd.title)}" loading="lazy"></a></div>` : '<div></div>'}
    <div class="otd">${w.potd?.title ? `<h4>Picture of the day</h4><div class="potd"><p>${esc(w.potd.title)}</p></div>` : ''}
      <h4>On this day, ${esc(md)}</h4>${(w.onThisDay || []).map(o => `<a class="row" href="${esc(safeUrl(o.link) || '#')}" target="_blank" rel="noopener">${o.image ? `<img src="${esc(o.image)}" alt="" loading="lazy">` : '<span class="ph"></span>'}<div><div class="yr">${esc(o.year)}</div><div class="tx">${esc(o.text)}</div></div></a>`).join('')}</div>`;
  renderCredits();
}

function avatar(name) {
  const n = String(name || '?').replace(/["']/g, '').trim();
  const initials = n.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';
  let h = 0; for (const c of n) h = (h * 31 + c.charCodeAt(0)) % 360;
  return `<span class="av" style="background:hsl(${h} 55% 45%)" aria-hidden="true">${esc(initials)}</span>`;
}

function favicon(url) {
  try { const host = new URL(url).hostname; return `<img class="fav" src="https://www.google.com/s2/favicons?domain=${esc(host)}&sz=32" alt="" loading="lazy" data-drop>`; } catch { return ''; }
}

// keep the F1 countdown ticking
setInterval(() => document.querySelectorAll('.f1-card[data-race]').forEach(card => {
  const ms = Math.max(0, Date.parse(card.dataset.race) - Date.now());
  const b = card.querySelectorAll('.cd b');
  if (b.length === 3) { b[0].textContent = Math.floor(ms / 86400000); b[1].textContent = Math.floor(ms % 86400000 / 3600000); b[2].textContent = Math.floor(ms % 3600000 / 60000); }
}), 30000);

// ---------------------------------------------------------------- AI usage
async function renderUsage() {
  const el = $('#ai-usage');
  try {
    const u = await api('/api/ai-usage');
    const k = n => n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
    const parts = [];
    if (u.last) parts.push(`AI this edition: ${k(u.last.input)} in, ${k(u.last.output)} out (${esc(u.last.effort)} effort)`);
    if (u.day.runs) parts.push(`${u.day.runs} run${u.day.runs > 1 ? 's' : ''} in the last 24 h`);
    if (u.go) parts.push(`OpenCode Go plan used: ${u.go.rolling?.percent ?? '–'}% of 5 h, ${u.go.weekly?.percent ?? '–'}% of week, ${u.go.monthly?.percent ?? '–'}% of month`);
    el.textContent = parts.join(' · ');
  } catch { el.textContent = ''; }
}
renderUsage();
setInterval(renderUsage, 15 * 60 * 1000);

// ---------------------------------------------------------------- time of day
/** Morning until noon, afternoon until sunset, evening after it (sun times from the weather). */
function sunTimes() {
  const w = Array.isArray(data?.brief?.weather) ? data.brief.weather.find(x => x.sunset) : data?.brief?.weather;
  const toMin = iso => { const t = String(iso || '').split('T')[1]; return t ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)) : null; };
  const rise = toMin(w?.sunrise), set = toMin(w?.sunset);
  const sun = { rise: rise ?? 6 * 60, set: set ?? 18 * 60 };
  try { if (rise != null && set != null) localStorage.setItem('daybreak-sun', JSON.stringify(sun)); } catch {}
  return sun;
}
function dayPart(now = new Date()) {
  const m = now.getHours() * 60 + now.getMinutes();
  const sun = sunTimes();
  if (m < sun.rise) return { key: 'night', word: 'Evening', greet: 'evening', photo: 'evening', dark: true };
  if (m < 12 * 60) return { key: 'morning', word: 'Morning', greet: 'morning', photo: 'morning', dark: false };
  if (m < Math.min(17 * 60, sun.set) || m < sun.set) return { key: 'afternoon', word: m < 17 * 60 ? 'Afternoon' : 'Evening', greet: m < 17 * 60 ? 'afternoon' : 'evening', photo: 'afternoon', dark: false };
  return { key: 'evening', word: 'Evening', greet: 'evening', photo: 'evening', dark: true };
}
function greetingNow() {
  const name = (data?.config?.name || '').trim();
  return `Good ${dayPart().greet}${name ? ', ' + name : ''}.`;
}
/** Re-apply everything that depends on the clock; runs on load and every minute. */
let lastPart = null;
function applyDayPart() {
  const p = dayPart();
  $('#title-part').textContent = p.word;
  if (!data?.building) $('#greeting').textContent = greetingNow();
  const open = (data?.tasks || []).filter(t => !t.done).length;
  document.title = `${open ? `(${open}) ` : ''}${p.word} Brief`;
  if (lastPart !== p.key) {
    // a new part of the day: drop yesterday's or the last part's manual theme, follow the sun again
    let o = null; try { o = JSON.parse(localStorage.getItem('daybreak-theme-override') || 'null'); } catch {}
    const keep = o && o.part === p.key && o.date === new Date().toDateString();
    const dark = keep ? o.theme === 'dark' : p.dark;
    if (dark) document.documentElement.dataset.theme = 'dark'; else delete document.documentElement.dataset.theme;
    const t = $('#theme-toggle'); if (t) t.textContent = dark ? 'Light' : 'Dark';
    if (lastPart !== null) { renderHero(data?.brief?.extras?.photo); renderCredits(); }
    lastPart = p.key;
  }
}
setInterval(applyDayPart, 60 * 1000);
// handy for checking the time-of-day look from the browser console: __daybreak.preview('evening')
window.__daybreak = {
  preview(part) {
    const at = { morning: 8, afternoon: 14, evening: 20 }[part] ?? new Date().getHours();
    const RealDate = Date, fixed = new RealDate(); fixed.setHours(at, 0, 0, 0);
    window.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [fixed])); } static now() { return fixed.getTime(); } };
    try { lastPart = '__preview'; localStorage.removeItem('daybreak-theme-override'); applyDayPart(); } finally { window.Date = RealDate; }
  },
};
