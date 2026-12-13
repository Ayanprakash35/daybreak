// The widget board: one page of mixed-size widgets, like a tablet home screen set in newsprint.
// Some rows scroll sideways (news strips, videos).
// app.js owns the data and passes itself in as `app`; this file only draws, arranges and opens things.
import { flightStrip, initFlights } from './flight.js';
let app, flightCard;
const $ = s => document.querySelector(s);
const DAY = 86400000;

const SIZES = { s: [1, 1, 'Small'], m: [2, 1, 'Wide'], t: [1, 2, 'Tall'], l: [2, 2, 'Large'], w: [4, 1, 'Strip'], x: [4, 2, 'Full'] };
const GAP = 16, ROW = () => innerWidth >= 1000 ? 280 : 240;

// ---------------------------------------------------------------- small helpers
const midnight = d => new Date(d + 'T00:00:00');
const daysTo = date => Math.round((midnight(date) - midnight(app.ymd(new Date()))) / DAY);
const inDays = n => n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`;
const shortDate = d => midnight(d).toLocaleDateString([], { day: 'numeric', month: 'short' });
const roomy = list => list.some(m => (m.line || '').length > 260); // long summaries need the big box
const mailFor = school => ['needsYou', 'fyi', 'newsletters'].flatMap(k => (app.data.brief?.mail?.[k] || []).filter(m => (m.provider !== 'gmail') === school).map(m => ({ ...m, needs: k === 'needsYou' })));
const img = (src, cls = '') => src ? `<img class="${cls}" src="${app.esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-drop>` : '';
const empty = t => `<p class="empty">${t}</p>`;

// ---------------------------------------------------------------- the widgets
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

function sessions() {
  const f = app.data.brief.extras.f1, next = nextSession(f);
  return `<p class="w-note">${app.esc(f.name)}, ${app.esc(f.locality)}</p><div class="w-scroll">${f.sessions.map(s => `<div class="ln ${s === next ? 'up' : ''}"><span>${app.esc(s.name)}</span><b>${new Date(s.at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</b></div>`).join('')}</div>`;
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

function homework() {
  const list = (app.data.school || []).filter(i => !i.done);
  return list.length ? `<ul class="checklist w-scroll">${list.map(i => { const d = app.dueLabel(i.due); return `<li class="check-item" data-sid="${app.esc(i.id)}"><input type="checkbox" class="box" aria-label="Done: ${app.esc(i.title)}"><div class="check-text">${app.esc(i.title)}</div><span class="due ${d.cls}">${app.esc(d.text)}</span></li>`; }).join('')}</ul>` : empty('Nothing pending. Open this to add an IA, EE or test.');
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
    <ul>${st.filter(s => s !== lead).slice(0, 4).map(s => `<li>${app.link(url(s), app.esc(s.headline))}<p>${app.esc(s.summary)}</p></li>`).join('')}</ul></div>`;
}
/** A row of cards you scroll sideways: stories or videos. */
function shelf(cards, none) {
  return cards.length ? `<div class="shelf" tabindex="0" role="group" aria-label="Scroll sideways for more">${cards.map(c => `<article>${c.image ? app.link(c.url, img(c.image), 'sh-img') : ''}<h3>${app.link(c.url, app.esc(c.title))}</h3><p>${app.esc(c.text)}</p></article>`).join('')}</div>` : empty(none);
}
const storyShelf = sec => shelf((sec.stories || []).map(s => ({ image: s.image, url: s.sources.find(x => app.safeUrl(x.url))?.url, title: s.headline, text: s.summary })), app.esc(sec.error || 'No new stories since your last brief.'));
const videoShelf = list => shelf([...list].sort((x, y) => Date.parse(y.published) - Date.parse(x.published)).map(v => ({ image: v.image, url: v.link, title: v.title, text: `${v.channel}, ${app.ago(v.published)}` })), 'No new uploads since the last brief.');

/** Every widget available right now, in its starting order: id -> { title, size, html(), sheet } */
function registry() {
  const b = app.data.brief, secs = b?.sections || [], w = b?.extras?.wiki, r = {};
  const add = (id, title, size, html, sheet, cls = '') => { r[id] = { title, size, html, sheet, cls }; };
  const open = (app.data.tasks || []).filter(t => !t.done).length;
  add('todos', `To-dos <span>${open} left</span>`, 'l', todos, '#todos-card');
  add('sky', 'Sky', 's', sky, '#hourly');
  if (nextSession(b?.extras?.f1)) add('lights', 'Formula 1 countdown', 's', lights, 'sec:f1', 'ink');
  add('week', 'This week', 'm', week, '#cal-card');
  const fl = app.data.flights?.[0];
  if (fl) add('flight', `Flight to ${app.esc(fl.toCity)} <span>${app.esc(fl.airline)} ${app.esc(fl.number)}</span>`, 'w', () => flightStrip(fl, app.esc), '#flight-card');
  add('calendar', 'Calendar', 'x', null, '#cal-card', 'live'); // the real calendar card, not a summary
  // nothing in it? then it only gets a small box
  const c = app.data.connections || {}, on = k => !app.site || app.data.demo || c[k]?.connected; // the website only shows what's been set up
  if (!app.site || app.data.config?.school !== false) add('homework', 'Schoolwork', (app.data.school || []).some(i => !i.done) ? 'm' : 's', homework, '#school-card');
  if (on('microsoft')) add('mail-school', app.site ? 'Outlook' : 'School inbox', !mailFor(true).length ? 's' : roomy(mailFor(true)) ? 'l' : 'm', () => stack('school'), '#inbox-school');
  if (!app.site) add('lms', 'New on the LMS', 'm', lmsNew, '#away-card');
  if (on('google')) add('mail-personal', app.site ? 'Gmail' : 'Personal inbox', roomy(mailFor(false)) ? 'l' : 'm', () => stack('personal'), '#inbox-personal');
  if (app.awayItems().length) add('away', 'While you were away', app.awayItems().length > 3 ? 'l' : 'm', away, '#away-card');
  for (const s of secs) {
    const front = s.sport || s.id === 'lego';
    add(`news-${s.id}`, app.esc(s.title), front ? 'l' : 'w', () => front ? news(s) : storyShelf(s), `sec:${s.id}`);
    if (s.id === 'f1' && b.extras?.f1?.standings?.length) add('tower', 'Championship', 'm', tower, 'sec:f1', 'ink');
    if (s.id === 'f1' && b.extras?.f1?.sessions?.length) add('sessions', 'Race weekend', 'm', sessions, 'sec:f1', 'ink');
    if (s.videos?.length) add(`vids-${s.id}`, `${app.esc(s.title)} videos`, 'w', () => videoShelf(s.videos), `sec:${s.id}`);
  }
  if (b?.status?.youtube?.state !== 'off') add('youtube', 'YouTube', 'w', () => videoShelf(b?.videos || []), '#videos-wrap');
  if (w?.potd?.image) add('potd', 'Picture of the day', 'm', () => `<figure class="pic">${img(w.potd.image)}<figcaption>${app.esc(w.potd.title)}</figcaption></figure>`, '#extras-wrap');
  if (w?.onThisDay?.length) add('otd', 'On this day', 'm', () => `<div class="w-scroll">${w.onThisDay.map(o => `<div class="ln"><b>${app.esc(o.year)}</b><span>${app.link(o.link, app.esc(o.text))}</span></div>`).join('')}</div>`, '#extras-wrap');
  return r;
}

// ---------------------------------------------------------------- arranging
let layout = null, editing = false, built = '';

/** Saved order first; new widgets go at the end. */
function arrange(reg) {
  const saved = (layout || app.data.layout || {}).all, used = new Set(), out = [];
  for (const w of Array.isArray(saved) ? saved : []) if (!used.has(w.id)) { used.add(w.id); out.push({ id: w.id, size: SIZES[w.size] ? w.size : 'm' }); }
  for (const [id, w] of Object.entries(reg)) if (!used.has(id)) out.push({ id, size: w.size });
  return out;
}
function keep(list) { layout = { all: list }; save(); renderBoard(); }

/** First-fit packing, then widgets stretch into leftover gaps so no page has holes. */
function pack(items, cols, reg) {
  const grid = [], free = (x, y) => !grid[y]?.[x];
  const take = p => { for (let y = p.y; y < p.y + p.h; y++) for (let x = p.x; x < p.x + p.w; x++) (grid[y] ||= [])[x] = true; };
  const placed = items.map(it => {
    const live = reg[it.id].cls === 'live', w = live ? cols : Math.min(SIZES[it.size][0], cols), h = live ? 1 : SIZES[it.size][1];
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
  const tall = placed.find(p => reg[p.id].cls === 'live');
  const tracks = Array.from({ length: rows }, (_, y) => tall?.y === y ? 'auto' : `${ROW()}px`).join(' ');
  return { placed, tracks };
}

function save() {
  app.data.layout = layout;
  if (!app.data.demo) app.api('/api/layout', { method: 'POST', body: { layout } }).catch(e => app.toast(e.message));
}

export function renderBoard() {
  if (!app?.data) return;
  flightCard.draw();
  $('#add-flight').hidden = !!app.data.flights?.length;
  const reg = registry(), cols = innerWidth >= 1000 ? 4 : 2;
  const { placed, tracks } = pack(arrange(reg).filter(w => reg[w.id]), cols, reg);
  const key = JSON.stringify([cols, editing, placed, tracks]);
  if (key !== built) {
    built = key;
    const cal = $('#cal-card'), board = $('#board');
    if (cal.closest('#board')) $('#store').append(cal); // keep the live calendar safe while the board is redrawn
    board.style.cssText = `grid-template-columns:repeat(${cols},minmax(0,1fr));grid-template-rows:${tracks};gap:${GAP}px`;
    board.innerHTML = placed.map(p => `
      <article class="widget ${reg[p.id].cls}" data-w="${p.id}" style="grid-area:${p.y + 1}/${p.x + 1}/span ${p.h}/span ${p.w}"><button class="w-head" type="button"></button><div class="w-body" ${editing ? 'inert' : ''}></div>
      ${editing ? `<div class="w-tools"><button type="button" class="grip" aria-label="Move. Drag, or use the arrow keys">Drag</button>${reg[p.id].cls === 'live' ? '' : `<button type="button" class="ghost" data-size>${SIZES[p.size][2]}</button>`}</div>` : ''}</article>`).join('');
  }
  for (const el of document.querySelectorAll('.widget')) {
    if (el.classList.contains('live')) { const b = el.querySelector('.w-body'); if (!b.firstChild) b.append($('#cal-card')); continue; }
    const w = reg[el.dataset.w], head = el.querySelector('.w-head'), body = el.querySelector('.w-body');
    const title = `<b>${w.title}</b><i>Open</i>`, html = w.html();
    if (head._html !== title) head.innerHTML = head._html = title;
    if (body._html === html) continue;
    const top = body.querySelector('.w-scroll')?.scrollTop || 0, left = body.querySelector('.shelf')?.scrollLeft || 0;
    body.innerHTML = body._html = html;
    const sc = body.querySelector('.w-scroll'); if (sc) sc.scrollTop = top;
    const sh = body.querySelector('.shelf'); if (sh) sh.scrollLeft = left;
  }
  $('#arrange').textContent = editing ? 'Done' : 'Rearrange';
  $('#arrange-reset').hidden = !editing;
  document.body.classList.toggle('arranging', editing);
}

// ---------------------------------------------------------------- opening a widget in full
let home = null;
function putBack() { if (home) { home.mark.replaceWith(home.node); home = null; } $('#sheet-body').replaceChildren(); }
function openSheet(id, w = registry()[id]) {
  const body = $('#sheet-body');
  if (!w || $('#sheet').open) return;
  if (w.sheet === '#cal-card') { // already on the board: go to it
    const el = $('.widget.live');
    return el.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }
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
function move(id, index) {
  const next = arrange(registry()), [item] = next.splice(next.findIndex(w => w.id === id), 1);
  next.splice(index, 0, item);
  keep(next);
}

export function initBoard(a) {
  app = a;
  const board = $('#board'), sheet = $('#sheet');
  flightCard = initFlights(app);
  $('#add-flight').onclick = () => { flightCard.add(); openSheet('flight', { title: 'Add a flight', sheet: '#flight-card' }); };
  addEventListener('resize', renderBoard);
  $('#arrange').onclick = () => { editing = !editing; renderBoard(); };
  $('#arrange-reset').onclick = () => { if (confirm('Put every widget back where it started?')) { layout = {}; save(); renderBoard(); } };

  board.addEventListener('click', e => {
    const el = e.target.closest('.widget');
    if (!el) return;
    if (editing) {
      if (!e.target.closest('[data-size]')) return;
      const next = arrange(registry()), it = next.find(w => w.id === el.dataset.w), keys = Object.keys(SIZES);
      it.size = keys[(keys.indexOf(it.size) + 1) % keys.length];
      keep(next);
      $(`[data-w="${el.dataset.w}"] [data-size]`)?.focus();
      return;
    }
    const flip = e.target.closest('[data-flip]');
    if (flip) { at[flip.dataset.flip] += Number(flip.dataset.by); renderBoard(); $(`[data-flip="${flip.dataset.flip}"][data-by="${flip.dataset.by}"]`)?.focus(); return; }
    if (el.classList.contains('live')) return;
    if (e.target.closest('.w-head') || !e.target.closest('a, button, input, form, label, select, .check-item')) openSheet(el.dataset.w);
  });
  // drag by the grip; drop on another widget to take its place
  board.addEventListener('pointerdown', e => {
    const grip = e.target.closest('.grip');
    if (!grip || e.button) return;
    const el = grip.closest('.widget'), x0 = e.clientX, y0 = e.clientY + scrollY;
    let over = null, last = e;
    e.preventDefault(); grip.focus(); grip.setPointerCapture(e.pointerId); el.classList.add('dragging');
    // near the top or bottom edge, keep scrolling so a widget can travel the whole board
    const roll = setInterval(() => { const v = last.clientY < 90 ? -14 : last.clientY > innerHeight - 70 ? 14 : 0; if (v) { scrollBy(0, v); onMove(last); } }, 16);
    const onMove = ev => {
      last = ev;
      el.style.translate = `${ev.clientX - x0}px ${ev.clientY + scrollY - y0}px`;
      const hit = document.elementsFromPoint(ev.clientX, ev.clientY).map(n => n.closest('.widget')).find(n => n && n !== el) || null;
      if (hit !== over) { over?.classList.remove('over'); hit?.classList.add('over'); over = hit; }
    };
    const end = ev => {
      clearInterval(roll);
      grip.removeEventListener('pointermove', onMove); grip.removeEventListener('pointerup', end); grip.removeEventListener('pointercancel', end);
      el.classList.remove('dragging'); el.style.translate = ''; over?.classList.remove('over');
      if (ev.type !== 'pointerup' || !over) return;
      move(el.dataset.w, arrange(registry()).findIndex(w => w.id === over.dataset.w));
    };
    grip.addEventListener('pointermove', onMove); grip.addEventListener('pointerup', end); grip.addEventListener('pointercancel', end);
  });
  board.addEventListener('keydown', e => {
    const by = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
    if (!by || !e.target.matches('.grip')) return;
    e.preventDefault();
    const id = e.target.closest('.widget').dataset.w, shown = [...board.querySelectorAll('.widget')].map(w => w.dataset.w);
    const swap = shown[shown.indexOf(id) + by];
    if (!swap) return;
    move(id, arrange(registry()).findIndex(w => w.id === swap));
    $(`[data-w="${id}"] .grip`)?.focus();
  });

  $('#sheet-close').onclick = () => sheet.close();
  sheet.addEventListener('click', e => { if (e.target === sheet) sheet.close(); });
  sheet.addEventListener('close', () => { if (sheet.open) return; putBack(); document.body.append($('#toast')); renderBoard(); });
  setInterval(renderBoard, 60 * 1000);
}
