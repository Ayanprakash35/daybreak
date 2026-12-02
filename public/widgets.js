// The widget board: sideways pages of widgets, like a tablet home screen set in newsprint.
// app.js owns the data and passes itself in as `app`; this file only draws, arranges and opens things.
let app;
const $ = s => document.querySelector(s);
const DAY = 86400000;

const SIZES = { s: [1, 1, 'Small'], m: [2, 1, 'Wide'], t: [1, 2, 'Tall'], l: [2, 2, 'Large'], x: [4, 2, 'Full'] };
const PAGES = [['today', 'Today'], ['school', 'School'], ['inbox', 'Inbox'], ['sport', 'Sport'], ['world', 'World'], ['play', 'Play']];
const GAP = 16, ROW = 208;

// ---------------------------------------------------------------- small helpers
const midnight = d => new Date(d + 'T00:00:00');
const daysTo = date => Math.round((midnight(date) - midnight(app.ymd(new Date()))) / DAY);
const inDays = n => n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`;
const shortDate = d => midnight(d).toLocaleDateString([], { day: 'numeric', month: 'short' });
const exams = () => (app.data.calendar || []).filter(e => e.kind === 'Exam').sort((a, b) => (a.date + (a.start || '')).localeCompare(b.date + (b.start || '')));
const examOver = e => Date.now() > new Date(`${e.date}T${e.end || e.start || '23:59'}:00`).getTime();
const mailFor = school => ['needsYou', 'fyi', 'newsletters'].flatMap(k => (app.data.brief?.mail?.[k] || []).filter(m => (m.provider !== 'gmail') === school).map(m => ({ ...m, needs: k === 'needsYou' })));
const img = (src, cls = '') => src ? `<img class="${cls}" src="${app.esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : '';
const empty = t => `<p class="empty">${t}</p>`;

// ---------------------------------------------------------------- the widgets
const PLANE = '<svg viewBox="0 0 48 20" aria-hidden="true"><path d="M2 11.5C2 8.500 7 7 12 7h22l6-6h4l-3 9c-.5 3-2 4.500-5 4.500H12C6 14.500 2 13.500 2 11.500z"/><path class="wing" d="M18 11l9 8h5l-4-8z"/></svg>';

function runway() {
  const all = exams(), left = all.filter(e => !examOver(e)), gone = all.filter(examOver);
  if (!all.length) return empty('No exams on the calendar.');
  const next = left[0];
  return `<p class="w-big">${next ? `${app.esc(next.title)} <em>departs ${inDays(daysTo(next.date))}</em>` : 'Every exam has taken off.'}</p>
    <div class="sky-lane" aria-label="${gone.length} exams done">${gone.slice(-6).map((e, i) => `<span class="plane up" style="--i:${i}" title="${app.esc(e.title)}, done">${PLANE}</span>`).join('')}</div>
    <ol class="runway" tabindex="0" aria-label="Exams in order">${left.map((e, i) => `<li class="${i ? '' : 'next'}" title="${app.esc(e.title)}${e.start ? ', ' + app.t12(e.start) : ''}"><span class="plane">${PLANE}</span><b>${app.esc(abbr(e.title))}</b><small>${shortDate(e.date)}</small></li>`).join('')}</ol>`;
}
function abbr(t) {
  const subj = { Mathematics: 'Maths', Economics: 'Econ', Computer: 'CS', English: 'Eng', Physics: 'Phys', Chemistry: 'Chem', Biology: 'Bio' };
  const first = t.split(/\s+/)[0], paper = (t.match(/\bP\d\b/g) || []);
  return `${subj[first] || first}${paper.length === 1 ? ' ' + paper[0] : ''}`;
}

// A small house, bottom row first: [stud x, row, studs wide, colour]
const G = '#3f9b46', R = '#c9302c', B = '#2c6fbb', N = '#8a5a33', K = '#3c4148', Y = '#f2c230';
const HOUSE = [[0, 0, 4, G], [4, 0, 4, G], [8, 0, 4, G], [1, 1, 4, R], [5, 1, 2, N], [7, 1, 4, R], [1, 2, 2, R], [3, 2, 2, B], [5, 2, 2, N], [7, 2, 2, B], [9, 2, 2, R],
  [1, 3, 4, R], [5, 3, 2, Y], [7, 3, 4, R], [0, 4, 6, K], [6, 4, 6, K], [2, 5, 4, K], [6, 5, 4, K], [4, 6, 4, K], [8, 6, 1, R]];
let lastBricks = null;
const brickCount = () => (app.data.bricks ?? (app.data.tasks || []).filter(t => t.done).length);
function bricks() {
  const n = brickCount(), built = Math.floor(n / HOUSE.length), on = n % HOUSE.length;
  const shown = n && !on ? HOUSE.length : on;
  const fresh = lastBricks !== null && n > lastBricks;
  lastBricks = n;
  const brick = ([x, r, w, c], i) => {
    const X = x * 10 + 2, Y0 = 92 - r * 12, up = i < shown;
    return `<g class="${up ? 'brick' : 'ghost'}${fresh && i === shown - 1 ? ' drop' : ''}" ${up ? `fill="${c}"` : ''}>${up ? Array.from({ length: w }, (_, s) => `<rect x="${X + s * 10 + 2}" y="${Y0 - 2.5}" width="6" height="3" rx=".6"/>`).join('') : ''}<rect x="${X + .3}" y="${Y0}" width="${w * 10 - .6}" height="11.6" rx=".8"/></g>`;
  };
  return `<svg class="house" viewBox="0 0 124 106" role="img" aria-label="${shown} of ${HOUSE.length} bricks placed">${HOUSE.map(brick).join('')}</svg>
    <p class="w-note">${n ? `${shown} of ${HOUSE.length} bricks this week${built && on ? `, ${built} finished` : ''}` : 'Tick a to-do to lay the first brick'}</p>`;
}

function sky() {
  const list = (Array.isArray(app.data.brief?.weather) ? app.data.brief.weather : [app.data.brief?.weather]).filter(w => w && !w.error);
  if (!list.length) return empty('Add a city in Settings.');
  const w = list[0], sun = app.sunTimes(), d = new Date(), m = d.getHours() * 60 + d.getMinutes();
  const day = m >= sun.rise && m < sun.set;
  const night = 1440 - (sun.set - sun.rise);
  const p = day ? (m - sun.rise) / (sun.set - sun.rise) : ((m - sun.set + 1440) % 1440) / night;
  const a = Math.PI * (1 - p), x = 100 + 84 * Math.cos(a), y = 66 - 52 * Math.sin(a);
  const hm = t => new Date(2000, 0, 1, 0, t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return `<svg class="arc" viewBox="0 0 200 80" role="img" aria-label="${day ? 'Sun' : 'Moon'} is ${Math.round(p * 100)}% of the way across"><path d="M16 66A84 52 0 0 1 184 66"/><path class="ground" d="M4 66H196"/>
      ${day ? `<circle class="sun" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="8"/>` : `<path class="moon" transform="translate(${x.toFixed(1)} ${y.toFixed(1)})" d="M3-8A8 8 0 1 0 8 3 6.500 6.500 0 0 1 3-8z"/>`}
      <text x="16" y="78">${hm(day ? sun.rise : sun.set)}</text><text x="184" y="78" text-anchor="end">${hm(day ? sun.set : sun.rise)}</text></svg>
    <p class="w-temp2">${app.esc(w.temp)}° <span>${app.esc(w.place.split(',')[0])}, ${app.esc(w.text.toLowerCase())}</span></p>
    <p class="w-note">${list[1] ? `${app.esc(list[1].place.split(',')[0])} ${app.esc(list[1].temp)}°` : `High ${app.esc(w.high)}°, low ${app.esc(w.low)}°`}</p>`;
}

function week() {
  const today = app.ymd(new Date()), evs = app.allCalEvents(), now = app.todaySchedule();
  const strip = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(); d.setDate(d.getDate() + i);
    const list = evs.filter(e => e.date === app.ymd(d));
    return `<li class="${i ? '' : 'now'}" title="${app.esc(list.map(e => e.title).join(', ') || 'Nothing')}"><small>${d.toLocaleDateString([], { weekday: 'short' })}</small><b>${d.getDate()}</b><span>${list.slice(0, 3).map(e => `<i class="${e.kind === 'Exam' ? 'ex' : ''}"></i>`).join('')}</span></li>`;
  }).join('');
  const next = evs.find(e => e.date > today);
  return `<ol class="week">${strip}</ol><div class="w-scroll">${now.length
    ? now.map(e => `<div class="ln"><b>${e.allDay ? 'All day' : app.esc(app.fmtTime(e.start))}</b><span>${app.esc(e.title)}</span></div>`).join('')
    : `<p class="w-note">Nothing scheduled today.${next ? ` Next up: ${app.esc(next.title)}, ${inDays(daysTo(next.date))}.` : ''}</p>`}</div>`;
}

function todos() {
  const list = app.data.tasks || [];
  return `<ul class="checklist w-scroll">${list.map(t => `<li class="check-item ${t.done ? 'done' : ''}" data-id="${app.esc(t.id)}"><input type="checkbox" class="box" ${t.done ? 'checked' : ''} aria-label="Done: ${app.esc(t.text)}"><div><div class="check-text">${app.link(t.link, app.esc(t.text))}</div>${t.detail ? `<p class="why1">${app.esc(t.detail)}</p>` : ''}</div></li>`).join('') || empty('Nothing on your list yet.')}</ul>
    <form class="add-row" data-add-todo autocomplete="off"><span class="plus">+</span><input name="text" aria-label="Add a to-do" placeholder="Add a to-do" maxlength="200"></form>`;
}

const nextSession = f => (f?.sessions || []).find(s => Date.parse(s.at) + 2 * 3600e3 > Date.now());
function lights() {
  const f = app.data.brief?.extras?.f1, s = nextSession(f);
  if (!s) return empty('No session scheduled.');
  const ms = Date.parse(s.at) - Date.now(), live = ms <= 0;
  const lit = live ? 0 : Math.max(0, Math.min(5, 6 - Math.ceil(ms / DAY)));
  const d = Math.floor(ms / DAY), h = Math.floor(ms % DAY / 3600e3), m = Math.floor(ms % 3600e3 / 60000);
  return `<div class="gantry" role="img" aria-label="${lit} of 5 start lights on">${[0, 1, 2, 3, 4].map(i => `<span class="${i < lit ? 'on' : ''}"><i></i><i></i></span>`).join('')}</div>
    <p class="w-big">${live ? 'Lights out.' : `${d ? d + 'd ' : ''}${h}h ${d ? '' : m + 'm'}`} <em>${live ? `${app.esc(s.name)} is on` : `to ${app.esc(s.name)}`}</em></p>
    <p class="w-note">${app.esc(f.name)}. One light per day to go.</p>`;
}
const TEAM = { Mercedes: '#00c7b1', 'Red Bull': '#3b6fd8', Ferrari: '#e10600', McLaren: '#ff8000', Williams: '#1868db', 'Aston Martin': '#1f8f73', Alpine: '#e86fb4' };
function tower() {
  const st = app.data.brief?.extras?.f1?.standings || [];
  if (!st.length) return empty('Standings unavailable.');
  return `<ol class="tower">${st.map(s => `<li style="--team:${TEAM[s.team] || '#8b8b92'}" title="${app.esc(s.name)}, ${app.esc(s.team)}"><span>${s.pos}</span><b>${app.esc(s.code || s.name.split(' ').pop())}</b><i>${app.esc(s.name)}</i><em>${s.pos === 1 ? s.points : '-' + (st[0].points - s.points)}</em></li>`).join('')}</ol>`;
}

const at = { personal: 0, school: 0 };
function stack(key) {
  const list = mailFor(key === 'school');
  if (!list.length) return empty(key === 'school' ? 'No new school mail.' : 'No new personal mail.');
  at[key] = (at[key] + list.length) % list.length;
  const m = list[at[key]], sender = String(m.fromEmail || '').toLowerCase();
  return `<div class="pile ${list.length > 1 ? 'more' : ''}"><article class="slip">${m.needs ? '<span class="stamp">Needs you</span>' : ''}
      <div class="who">${app.avatar(m.from)}<div><b>${app.esc(m.from)}</b><small>${app.esc(app.ago(m.date))}</small></div></div>
      <h3>${app.link(m.link, app.esc(m.subject))}</h3><p>${app.esc(m.line)}</p></article></div>
    <div class="pile-nav"><button class="ghost small" type="button" data-flip="${key}" data-by="-1" aria-label="Previous email">‹</button><span>${at[key] + 1} of ${list.length}</span><button class="ghost small" type="button" data-flip="${key}" data-by="1" aria-label="Next email">›</button>
      ${sender.includes('@') ? `<button class="ghost small nrel" type="button" data-ignore="${app.esc(sender)}" title="Hide mail from ${app.esc(sender)}">Not relevant</button>` : ''}</div>`;
}

function away() {
  const all = app.awayItems();
  return `<ol class="w-scroll brief-list">${all.map(a => `<li><h4>${app.esc(a.headline)}${a.tag ? ` <em>${app.esc(a.tag)}</em>` : ''}</h4>${a.detail ? `<p>${app.esc(a.detail)}</p>` : ''}</li>`).join('')}</ol>`;
}

function examList() {
  const left = exams().filter(e => !examOver(e));
  return left.length ? `<ol class="w-scroll exams">${left.map(e => `<li><b>${daysTo(e.date)}<small>${daysTo(e.date) === 1 ? 'day' : 'days'}</small></b><div><h4>${app.esc(e.title)}</h4><p>${midnight(e.date).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })}${e.start ? `, ${app.t12(e.start)}` : ''}${e.reporting ? `, report ${app.t12(e.reporting)}` : ''}</p></div></li>`).join('')}</ol>` : empty('No exams left.');
}
function homework() {
  const list = (app.data.school || []).filter(i => !i.done);
  return list.length ? `<ul class="checklist w-scroll">${list.map(i => { const d = app.dueLabel(i.due); return `<li class="check-item" data-sid="${app.esc(i.id)}"><input type="checkbox" class="box" aria-label="Done: ${app.esc(i.title)}"><div class="check-text">${app.esc(i.title)}</div><span class="due ${d.cls}">${app.esc(d.text)}</span></li>`; }).join('')}</ul>` : empty('Nothing pending. Open this to add an IA, EE or test.');
}
function month() {
  const now = new Date(), first = new Date(now.getFullYear(), now.getMonth(), 1), pad = (first.getDay() + 6) % 7;
  const len = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate(), evs = app.allCalEvents();
  return `<div class="mini" aria-label="${now.toLocaleDateString([], { month: 'long', year: 'numeric' })}">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(d => `<small>${d}</small>`).join('')}${'<i></i>'.repeat(pad)}${Array.from({ length: len }, (_, i) => {
    const key = app.ymd(new Date(now.getFullYear(), now.getMonth(), i + 1)), list = evs.filter(e => e.date === key);
    return `<b class="${i + 1 === now.getDate() ? 'now' : ''} ${list.some(e => e.kind === 'Exam') ? 'ex' : list.length ? 'ev' : ''}" title="${app.esc(list.map(e => e.title).join(', '))}">${i + 1}</b>`;
  }).join('')}</div>`;
}
function lmsNew() {
  const l = app.data.brief?.lms || {}, list = [...(l.newResources || []).map(r => [r.title, r.teacher]), ...(l.notices || []).map(n => [n.title, n.date ? app.ago(n.date) : ''])];
  return list.length ? `<div class="w-scroll">${list.map(([t, s]) => `<div class="ln"><span>${app.esc(t)}</span><small>${app.esc(s || '')}</small></div>`).join('')}</div>` : empty('Nothing new on the LMS.');
}

function news(sec) {
  const st = sec.stories || [];
  if (!st.length) return empty(app.esc(sec.error || 'No new stories since your last brief.'));
  const url = s => s.sources.find(x => app.safeUrl(x.url))?.url;
  const lead = st.find(s => s.image) || st[0];
  return `<div class="front"><div class="fr-lead">${lead.image ? app.link(url(lead), img(lead.image), 'fr-img') : ''}<h3>${app.link(url(lead), app.esc(lead.headline))}</h3><p>${app.esc(lead.summary)}</p></div>
    <ul>${st.filter(s => s !== lead).slice(0, 4).map(s => `<li>${app.link(url(s), app.esc(s.headline))}</li>`).join('')}</ul></div>`;
}
function videoGrid(list) {
  return list.length ? `<div class="tapes w-scroll">${list.slice(0, 12).map(v => app.link(v.link, `${img(v.image)}<b>${app.esc(v.title)}</b><small>${app.esc(v.channel)}</small>`)).join('')}</div>` : empty('No new uploads since the last brief.');
}

/** Every widget available right now: id -> { title, page, size, html(), sheet } */
function registry() {
  const b = app.data.brief, secs = b?.sections || [], w = b?.extras?.wiki, r = {};
  const add = (id, title, page, size, html, sheet, cls = '') => { r[id] = { title, page, size, html, sheet, cls }; };
  const open = (app.data.tasks || []).filter(t => !t.done).length;
  add('todos', `To-dos <span>${open} left</span>`, 'today', 'l', todos, '#todos-card');
  add('runway', 'Exam runway', 'today', 'm', runway, '#cal-card');
  add('bricks', 'Brick build', 'today', 's', bricks, '#todos-card');
  add('sky', 'Sky', 'today', 's', sky, '#hourly');
  add('lights', 'Formula 1', 'today', 'm', lights, 'sec:f1', 'ink');
  add('week', 'This week', 'today', 'm', week, '#cal-card');
  add('exams', 'Exams', 'school', 'l', examList, '#cal-card');
  add('homework', 'Schoolwork', 'school', 'm', homework, '#school-card');
  add('month', new Date().toLocaleDateString([], { month: 'long' }), 'school', 'm', month, '#cal-card');
  add('lms', 'New on the LMS', 'school', 'm', lmsNew, '#away-card');
  add('mail-personal', 'Personal inbox', 'inbox', 'l', () => stack('personal'), '#inbox-personal');
  add('mail-school', 'School inbox', 'inbox', mailFor(true).length ? 'l' : 'm', () => stack('school'), '#inbox-school');
  const awayItems = app.awayItems().length;
  if (awayItems) add('away', 'While you were away', 'inbox', awayItems > 3 ? 'x' : 'm', away, '#away-card');
  for (const s of secs) {
    add(`news-${s.id}`, app.esc(s.title), s.sport ? 'sport' : s.id === 'lego' ? 'play' : 'world', s.sport || s.id === 'lego' ? 'l' : 'x', () => news(s), `sec:${s.id}`);
    if (s.id === 'f1') add('tower', 'Championship', 'sport', 'l', tower, 'sec:f1', 'ink');
    if (s.videos?.length) add(`vids-${s.id}`, `${app.esc(s.title)} videos`, s.sport ? 'sport' : s.id === 'lego' ? 'play' : 'world', 'm', () => videoGrid(s.videos), `sec:${s.id}`);
  }
  if (b?.status?.youtube?.state !== 'off') add('youtube', 'YouTube', 'play', 'l', () => videoGrid([...(b?.videos || [])].sort((x, y) => Date.parse(y.published) - Date.parse(x.published))), '#videos-wrap');
  if (w?.potd?.image) add('potd', 'Picture of the day', 'play', 'm', () => `<figure class="pic">${img(w.potd.image)}<figcaption>${app.esc(w.potd.title)}</figcaption></figure>`, '#extras-wrap');
  if (w?.onThisDay?.length) add('otd', 'On this day', 'play', 'm', () => `<div class="w-scroll">${w.onThisDay.map(o => `<div class="ln"><b>${app.esc(o.year)}</b><span>${app.link(o.link, app.esc(o.text))}</span></div>`).join('')}</div>`, '#extras-wrap');
  return r;
}

// ---------------------------------------------------------------- arranging
let layout = null, editing = false, page = 0, built = '', gliding = 0;

/** Saved order first; drop widgets that no longer exist, append new ones to their own page. */
function arrange(reg) {
  const saved = layout || app.data.layout || {};
  const out = Object.fromEntries(PAGES.map(([id]) => [id, []])), used = new Set();
  for (const [id] of PAGES) for (const w of Array.isArray(saved[id]) ? saved[id] : []) {
    if (!used.has(w.id)) { used.add(w.id); out[id].push({ id: w.id, size: SIZES[w.size] ? w.size : 'm' }); }
  }
  for (const [id, w] of Object.entries(reg)) if (!used.has(id)) out[w.page].push({ id, size: w.size });
  return out;
}

/** First-fit packing, then widgets stretch into leftover gaps so no page has holes. */
function pack(items, cols) {
  const grid = [], free = (x, y) => !grid[y]?.[x];
  const take = p => { for (let y = p.y; y < p.y + p.h; y++) for (let x = p.x; x < p.x + p.w; x++) (grid[y] ||= [])[x] = true; };
  const placed = items.map(it => {
    const w = Math.min(SIZES[it.size][0], cols), h = SIZES[it.size][1];
    for (let y = 0; ; y++) for (let x = 0; x + w <= cols; x++) {
      const p = { ...it, x, y, w, h };
      let ok = true;
      for (let j = y; j < y + h && ok; j++) for (let i = x; i < x + w; i++) if (!free(i, j)) { ok = false; break; }
      if (ok) { take(p); return p; }
    }
  });
  const rows = grid.length;
  // sideways first for everyone, then down, so a tall neighbour can't steal a row's space
  if (!editing) for (const p of placed) {
    while (p.x + p.w < cols && Array.from({ length: p.h }, (_, j) => free(p.x + p.w, p.y + j)).every(Boolean)) { p.w++; take(p); }
  }
  if (!editing) for (const p of placed) {
    while (p.y + p.h < rows && Array.from({ length: p.w }, (_, i) => free(p.x + i, p.y + p.h)).every(Boolean)) { p.h++; take(p); }
  }
  return { placed, rows };
}

function save() {
  app.data.layout = layout;
  if (!app.data.demo) app.api('/api/layout', { method: 'POST', body: { layout } }).catch(e => app.toast(e.message));
}

export function renderBoard() {
  if (!app?.data) return;
  const reg = registry(), all = arrange(reg), cols = innerWidth >= 1000 ? 4 : 2;
  const packed = PAGES.map(([id]) => pack(all[id].filter(w => reg[w.id]), cols));
  const key = JSON.stringify([cols, editing, packed]);
  if (key !== built) {
    built = key;
    $('#pager').innerHTML = PAGES.map(([id, name], i) => `<section class="page" data-page="${id}" aria-label="${name}" style="grid-template-columns:repeat(${cols},minmax(0,1fr));grid-auto-rows:${ROW}px;gap:${GAP}px">${packed[i].placed.map(p => `
      <article class="widget ${reg[p.id].cls}" data-w="${p.id}" style="grid-area:${p.y + 1}/${p.x + 1}/span ${p.h}/span ${p.w}"><button class="w-head" type="button"></button><div class="w-body" ${editing ? 'inert' : ''}></div>
      ${editing ? `<div class="w-tools"><button type="button" class="grip" aria-label="Move. Drag, or use the arrow keys">Drag</button><button type="button" class="ghost" data-size>${SIZES[p.size][2]}</button><select aria-label="Move to page">${PAGES.map(([pid, n]) => `<option value="${pid}" ${pid === id ? 'selected' : ''}>${n}</option>`).join('')}</select></div>` : ''}</article>`).join('') || empty('Nothing on this page yet.')}</section>`).join('');
  }
  for (const el of document.querySelectorAll('.widget')) {
    const w = reg[el.dataset.w], head = el.querySelector('.w-head'), body = el.querySelector('.w-body');
    const title = `<b>${w.title}</b><i>Open</i>`, html = w.html();
    if (head._html !== title) head.innerHTML = head._html = title;
    if (body._html === html) continue;
    const top = body.querySelector('.w-scroll')?.scrollTop || 0;
    body.innerHTML = body._html = html;
    const sc = body.querySelector('.w-scroll'); if (sc) sc.scrollTop = top;
  }
  const badge = { today: (app.data.tasks || []).filter(t => !t.done).length, inbox: (app.data.brief?.mail?.needsYou || []).length, school: (app.data.school || []).filter(i => !i.done).length };
  $('#folio-tabs').innerHTML = PAGES.map(([id, n], i) => `<button type="button" role="tab" data-go="${i}" aria-selected="${i === page}"><small>${'ABCDEF'[i]}</small>${n}${badge[id] ? `<sup>${badge[id]}</sup>` : ''}</button>`).join('');
  $('#arrange').textContent = editing ? 'Done' : 'Rearrange';
  $('#arrange-reset').hidden = !editing;
  document.body.classList.toggle('arranging', editing);
  settle();
}

// ---------------------------------------------------------------- moving between pages
function settle() {
  const pages = [...document.querySelectorAll('.page')];
  pages.forEach((p, i) => { p.inert = i !== page; });
  if (pages[page]) $('#pager').style.height = `${pages[page].offsetHeight + 4}px`;
  document.querySelectorAll('[data-go]').forEach((b, i) => b.setAttribute('aria-selected', String(i === page)));
  $('#prev-page').disabled = page === 0; $('#next-page').disabled = page === PAGES.length - 1;
}
function go(i, smooth = true) {
  page = Math.max(0, Math.min(PAGES.length - 1, i));
  const pager = $('#pager'), el = pager.children[page];
  if (!el) return;
  gliding = Date.now() + 900;
  pager.scrollTo({ left: el.offsetLeft - pager.offsetLeft, behavior: smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'instant' });
  settle();
  $('#folio-tabs').children[page]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

// ---------------------------------------------------------------- opening a widget in full
let home = null;
function putBack() { if (home) { home.mark.replaceWith(home.node); home = null; } $('#sheet-body').replaceChildren(); }
function openSheet(id) {
  const w = registry()[id], body = $('#sheet-body');
  if (!w || $('#sheet').open) return;
  putBack();
  $('#sheet-title').textContent = w.title.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').trim();
  if (w.sheet.startsWith('sec:')) {
    const sec = document.getElementById(`sec-${w.sheet.slice(4)}`);
    if (!sec) return;
    const copy = sec.cloneNode(true); copy.removeAttribute('id'); body.replaceChildren(copy);
  } else {
    const node = $(w.sheet);
    home = { node, mark: document.createComment('') };
    node.before(home.mark); body.replaceChildren(node);
  }
  $('#sheet').showModal(); body.scrollTop = 0;
}

// ---------------------------------------------------------------- wiring
function move(id, toPage, index) {
  const next = arrange(registry());
  let item;
  for (const p of Object.keys(next)) { const i = next[p].findIndex(w => w.id === id); if (i >= 0) [item] = next[p].splice(i, 1); }
  next[toPage].splice(index ?? next[toPage].length, 0, item);
  layout = next; save(); renderBoard();
}

export function initBoard(a) {
  app = a;
  const pager = $('#pager'), sheet = $('#sheet');
  let t;
  pager.addEventListener('scroll', () => {
    clearTimeout(t);
    if (Date.now() < gliding) return; // a tab or arrow is taking us there; don't stop at pages in between
    t = setTimeout(() => { const i = Math.round(pager.scrollLeft / (pager.clientWidth + GAP)); if (i !== page) { page = i; settle(); } }, 90);
  }, { passive: true });
  addEventListener('resize', () => { renderBoard(); go(page, false); });
  addEventListener('keydown', e => {
    if (sheet.open || e.metaKey || e.ctrlKey || e.altKey || e.target.closest('input, textarea, select, .grip, .runway')) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); go(page + 1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); go(page - 1); }
  });
  $('#prev-page').onclick = () => go(page - 1);
  $('#next-page').onclick = () => go(page + 1);
  $('#folio-tabs').addEventListener('click', e => { const b = e.target.closest('[data-go]'); if (b) go(Number(b.dataset.go)); });
  $('#arrange').onclick = () => { editing = !editing; renderBoard(); go(page, false); };
  $('#arrange-reset').onclick = () => { if (confirm('Put every widget back where it started?')) { layout = {}; save(); renderBoard(); } };

  pager.addEventListener('click', e => {
    const el = e.target.closest('.widget');
    if (!el) return;
    if (editing) {
      if (!e.target.closest('[data-size]')) return;
      const next = arrange(registry()), it = Object.values(next).flat().find(w => w.id === el.dataset.w), keys = Object.keys(SIZES);
      it.size = keys[(keys.indexOf(it.size) + 1) % keys.length];
      layout = next; save(); renderBoard();
      $(`[data-w="${el.dataset.w}"] [data-size]`)?.focus();
      return;
    }
    const flip = e.target.closest('[data-flip]');
    if (flip) { at[flip.dataset.flip] += Number(flip.dataset.by); renderBoard(); $(`[data-flip="${flip.dataset.flip}"][data-by="${flip.dataset.by}"]`)?.focus(); return; }
    if (e.target.closest('.w-head') || !e.target.closest('a, button, input, form, label, select, .check-item')) openSheet(el.dataset.w);
  });
  pager.addEventListener('change', e => { if (editing && e.target.matches('.w-tools select')) move(e.target.closest('.widget').dataset.w, e.target.value); });

  // drag by the grip; drop on another widget to take its place
  pager.addEventListener('pointerdown', e => {
    const grip = e.target.closest('.grip');
    if (!grip || e.button) return;
    const el = grip.closest('.widget'), x0 = e.clientX, y0 = e.clientY + scrollY;
    let over = null;
    e.preventDefault(); grip.focus(); grip.setPointerCapture(e.pointerId); el.classList.add('dragging');
    const onMove = ev => {
      el.style.translate = `${ev.clientX - x0}px ${ev.clientY + scrollY - y0}px`;
      const hit = document.elementsFromPoint(ev.clientX, ev.clientY).map(n => n.closest('.widget')).find(n => n && n !== el) || null;
      if (hit !== over) { over?.classList.remove('over'); hit?.classList.add('over'); over = hit; }
    };
    const end = ev => {
      grip.removeEventListener('pointermove', onMove); grip.removeEventListener('pointerup', end); grip.removeEventListener('pointercancel', end);
      el.classList.remove('dragging'); el.style.translate = ''; over?.classList.remove('over');
      if (ev.type !== 'pointerup' || !over) return;
      const pid = over.closest('.page').dataset.page;
      move(el.dataset.w, pid, arrange(registry())[pid].findIndex(w => w.id === over.dataset.w));
    };
    grip.addEventListener('pointermove', onMove); grip.addEventListener('pointerup', end); grip.addEventListener('pointercancel', end);
  });
  pager.addEventListener('keydown', e => {
    const by = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
    if (!by || !e.target.matches('.grip')) return;
    e.preventDefault();
    const id = e.target.closest('.widget').dataset.w, pid = PAGES[page][0], list = arrange(registry())[pid];
    move(id, pid, Math.max(0, Math.min(list.length - 1, list.findIndex(w => w.id === id) + by)));
    $(`[data-w="${id}"] .grip`)?.focus();
  });

  $('#sheet-close').onclick = () => sheet.close();
  sheet.addEventListener('click', e => { if (e.target === sheet) sheet.close(); });
  sheet.addEventListener('close', () => { if (sheet.open) return; putBack(); document.body.append($('#toast')); renderBoard(); });
  setInterval(renderBoard, 60 * 1000);
}
