// The flight panel: a boarding-pass strip on the board, and the full ticket when you open it.
const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const ZONE = 'Asia/Kolkata'; // ticket times are local to the airport
const ms = iso => Date.parse(iso);
const clock = t => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone: ZONE });
const day = t => new Date(t).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', timeZone: ZONE });
const sameDay = (a, b) => day(a) === day(b);
const span = x => { const d = Math.floor(x / DAY), h = Math.floor(x % DAY / HOUR), m = Math.floor(x % HOUR / MIN); return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`; };
const PLANE = 'M11-.6 3.3-1.5L-1-8.5H-3.4L-1.200-1.600-6.200-1.300-8.200-3.900H-10L-8.800 0-10 3.900H-8.200L-6.200 1.300-1.200 1.600-3.400 8.500H-1L3.300 1.500 11 .6Q12 0 11-.6Z';

/** The moments that matter before a flight. Cut-offs are IndiGo's for flights within India. */
function steps(f) {
  const d = ms(f.departsAt), indigo = f.number.startsWith('6E');
  return [
    indigo && ['Web check-in opens', d - 48 * HOUR],
    ['Be at the airport', d - 2 * HOUR],
    indigo && ['Bag drop closes', d - 60 * MIN],
    indigo && ['Boarding gate closes', d - 25 * MIN],
    ['Departs', d], ['Lands', f.track?.eta && !f.track.landedAt ? ms(f.track.eta) : ms(f.arrivesAt)],
  ].filter(Boolean).map(([name, at]) => ({ name, at }));
}

/** Where the flight stands right now, in words. Never claims more than the tracker has seen. */
function status(f, now = Date.now()) {
  const t = f.track || {}, dep = ms(f.departsAt), arr = ms(f.arrivesAt);
  if (t.landedAt) return { phase: 'landed', big: 'Landed', small: `${t.landedGuess ? 'around' : 'at'} ${clock(t.landedAt)}`, note: `Welcome to ${f.toCity}.` };
  if (t.airborne) {
    const old = now - ms(t.seenAt) > 5 * MIN, eta = t.eta ? ms(t.eta) : arr;
    return { phase: 'air', big: eta > now ? span(eta - now) : 'Any minute', small: 'to landing', note: old ? `Last seen at ${clock(t.seenAt)}, ${t.leftKm} km to go.` : `${t.altFt.toLocaleString()} ft, ${t.kmh} km/h, ${t.leftKm} km to go.` };
  }
  if (now < dep) return { phase: 'before', big: span(dep - now), small: 'to your flight', note: '' };
  if (now < arr + HOUR) return { phase: 'quiet', big: 'Due out', small: clock(dep), note: t.error ? 'Live tracking isn’t answering right now.' : 'No live signal yet. It may still be at the gate.' };
  return { phase: 'quiet', big: 'Due in', small: clock(arr), note: 'No live signal was picked up for this flight.' };
}

function route(f, st) {
  const p = st.phase === 'landed' ? 1 : st.phase === 'air' ? f.track.progress || 0 : 0;
  const x = 12 + 276 * p, y = 44 - 4 * 32 * p * (1 - p), lean = Math.atan2(-4 * 32 * (1 - 2 * p), 276) * 180 / Math.PI;
  return `<svg class="fl-arc" viewBox="0 0 300 58" role="img" aria-label="${st.phase === 'landed' ? 'Landed' : st.phase === 'air' ? `${Math.round(p * 100)}% of the way` : 'Not departed yet'}">
    <path class="all" d="M12 44Q150-20 288 44"/><path class="done" ${p ? "" : `visibility="hidden"`} d="M12 44Q150-20 288 44" pathLength="100" style="stroke-dasharray:${(p * 100).toFixed(1)} 100"/>
    <circle cx="12" cy="44" r="3"/><circle cx="288" cy="44" r="3"/><g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${lean.toFixed(1)})"><path class="plane" d="${PLANE}"/></g></svg>`;
}

export function flightStrip(f, esc) {
  const now = Date.now(), st = status(f, now), all = steps(f), next = all.find(s => s.at > now);
  const when = s => sameDay(s.at, now) ? clock(s.at) : sameDay(s.at, ms(f.departsAt)) && st.phase === 'before' ? clock(s.at) : `${day(s.at)}, ${clock(s.at)}`;
  const left = t => t ? `<span><small>${t[0]}</small><b>${esc(t[1])}</b></span>` : '';
  return `<div class="pass"><div class="fl-main">
      <div class="fl-route"><div><b>${esc(f.from)}</b><strong>${clock(ms(f.departsAt))}</strong><small>${esc(f.fromCity)}</small></div>${route(f, st)}<div><b>${esc(f.to)}</b><strong>${clock(ms(f.arrivesAt))}</strong><small>${esc(f.toCity)}</small></div></div>
      <div class="fl-facts">${[['Date', day(ms(f.departsAt))], f.terminal && ['Terminal', f.terminal], f.gate && ['Gate', f.gate], f.seat && ['Seat', f.seat], f.checkinKg && ['Bags', `${f.checkinKg} kg + ${f.cabinKg || 7} kg cabin`]].map(left).join('')}</div></div>
    <ol class="fl-steps">${all.filter(s => s.name !== 'Departs' && s.name !== 'Lands').map(s => `<li class="${s.at <= now ? 'past' : s === next ? 'next' : ''}"><span>${s.name}</span><b>${when(s)}</b></li>`).join('')}</ol>
    <div class="fl-stub"><p class="fl-count">${st.big}</p><p>${st.small}</p>${st.note ? `<p class="w-note">${esc(st.note)}</p>` : next ? `<p class="w-note">Next: ${next.name.toLowerCase()} in ${span(next.at - now)}</p>` : ''}</div></div>`;
}

const FIELDS = [['number', 'Flight', 'text', '6E 123', 1], ['date', 'Date', 'date', '', 1], ['from', 'From', 'text', 'BLR', 1], ['to', 'To', 'text', 'DEL', 1], ['dep', 'Departs', 'time', '', 1], ['arr', 'Arrives', 'time', '', 1],
  ['terminal', 'Terminal', 'text', '1'], ['gate', 'Gate', 'text', ''], ['seat', 'Seat', 'text', '12A'], ['pnr', 'PNR', 'text', ''], ['checkinKg', 'Check-in kg', 'number', '15'], ['cabinKg', 'Cabin kg', 'number', '7'], ['callsign', 'Radio callsign', 'text', 'worked out for you']];

/** The full ticket, plus the form to add or correct one. */
export function initFlights(app) {
  const card = document.querySelector('#flight-card'), esc = app.esc;
  let form = null; // null: closed, '': new flight, id: editing
  const list = () => app.data?.flights || [];
  function ticket(f) {
    const now = Date.now(), st = status(f, now), all = steps(f), next = all.find(s => s.at > now), num = f.number.replace(' ', '');
    const t = f.track || {};
    return `<article class="fl-full"><header><div><h3>${esc(f.fromCity)} to ${esc(f.toCity)}</h3><p>${esc(f.airline)} ${esc(f.number)}${f.aircraft ? `, ${esc(f.aircraft)}` : ''}</p></div><div class="fl-now"><b>${st.big}</b> <span>${st.small}</span></div></header>
      ${st.note ? `<p class="fl-note">${esc(st.note)}</p>` : ''}
      <ol class="fl-list">${all.map(s => `<li class="${s.at <= now ? 'past' : s === next ? 'next' : ''}"><span>${s.name}</span><b>${day(s.at)}, ${clock(s.at)}</b><em>${s.at > now ? `in ${span(s.at - now)}` : 'passed'}</em></li>`).join('')}</ol>
      <dl>${[['Terminal', f.terminal], ['Gate', f.gate || 'Not added yet'], ['Seat', f.seat], ['PNR', f.pnr], ['Check-in bag', f.checkinKg && `${f.checkinKg} kg`], ['Cabin bag', f.cabinKg && `${f.cabinKg} kg`], ['Aircraft', t.reg]].filter(x => x[1]).map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
      <p class="fl-links">${f.number.startsWith('6E') ? '<a href="https://www.goindigo.in/web-check-in.html" target="_blank" rel="noopener">Web check-in</a><a href="https://www.goindigo.in/check-flight-status.html" target="_blank" rel="noopener">IndiGo flight status</a>' : ''}<a href="https://www.flightradar24.com/data/flights/${encodeURIComponent(num.toLowerCase())}" target="_blank" rel="noopener">Live map</a><button class="ghost small" type="button" data-fl-edit="${esc(f.id)}">Edit</button></p>
      <p class="hint">Live tracking starts 45 minutes before departure and follows the plane once it is in the air. It can’t see delays or gate changes, so check IndiGo’s status before you leave.</p></article>`;
  }
  function draw() {
    const f = form ? list().find(x => x.id === form) || {} : {};
    card.innerHTML = `${list().map(ticket).join('')}${form === null ? '<button class="ghost small" type="button" data-fl-edit="">+ Add a flight</button>' : `
      <form class="fl-form" autocomplete="off"><h3>${form ? 'Edit flight' : 'Add a flight'}</h3><div>${FIELDS.map(([n, l, type, ph, must]) => `<label>${l}<input name="${n}" type="${type}" placeholder="${ph}" value="${esc(f[n] || '')}" ${must ? 'required' : ''}></label>`).join('')}</div>
      <p><button type="submit">${form ? 'Save' : 'Add'}</button><button class="ghost" type="button" data-fl-cancel>Cancel</button>${form ? '<button class="ghost" type="button" data-fl-delete>Delete</button>' : ''}</p></form>`}`;
  }
  async function change(fn, done) {
    if (app.data.demo) return app.toast('This is the demo, so flights are not saved');
    try { await fn(); const b = await app.api('/api/brief'); app.data.flights = b.flights; app.data.calendar = b.calendar; form = null; draw(); app.changed(); app.toast(done); } catch (e) { app.toast(e.message); }
  }
  card.addEventListener('click', e => {
    const ed = e.target.closest('[data-fl-edit]');
    if (ed) { form = ed.dataset.flEdit; draw(); card.querySelector('form').scrollIntoView({ block: 'nearest' }); card.querySelector('input').focus({ preventScroll: true }); }
    if (e.target.closest('[data-fl-cancel]')) { form = null; draw(); }
    if (e.target.closest('[data-fl-delete]') && confirm('Delete this flight and its calendar entry?')) change(() => app.api(`/api/flights/${form}`, { method: 'DELETE' }), 'Flight deleted');
  });
  card.addEventListener('submit', e => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target));
    change(() => app.api(form ? `/api/flights/${form}` : '/api/flights', { method: form ? 'PATCH' : 'POST', body }), form ? 'Flight saved' : 'Flight added, and it’s on your calendar');
  });
  // while one is about to leave or in the air, ask the server where it is every minute
  setInterval(async () => {
    if (!list().length) return;
    const busy = list().some(f => Date.now() > ms(f.departsAt) - HOUR);
    if (busy && !app.data.demo) app.data.flights = await app.api('/api/flights').catch(() => list());
    if (form === null) draw();
    app.changed(true);
  }, MIN);
  return { draw: () => { if (form === null) draw(); }, add: () => { form = ''; draw(); } };
}
