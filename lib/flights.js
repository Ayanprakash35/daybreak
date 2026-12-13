// Your flights: kept in data/flights.json (git-ignored), tracked while airborne with
// open ADS-B position data (adsb.lol, adsb.fi). Only the callsign is ever sent out.
import crypto from 'node:crypto';
import { readJSON, writeJSON, calendar } from './store.js';
import { fetchJSON } from './http.js';

// Times on a ticket are local to the airport. All of these are on Indian time.
const ZONE = '+05:30';
export const AIRPORTS = {
  BLR: ['Bengaluru', 13.1979, 77.7063], VNS: ['Varanasi', 25.4524, 82.8593], DEL: ['Delhi', 28.5562, 77.1], BOM: ['Mumbai', 19.0887, 72.8679],
  HYD: ['Hyderabad', 17.2313, 78.4299], MAA: ['Chennai', 12.99, 80.1693], CCU: ['Kolkata', 22.6547, 88.4467], GOI: ['Goa Dabolim', 15.3808, 73.8314],
  GOX: ['Goa Mopa', 15.7443, 73.8606], COK: ['Kochi', 10.152, 76.4019], PNQ: ['Pune', 18.5821, 73.9197], AMD: ['Ahmedabad', 23.0772, 72.6347],
  LKO: ['Lucknow', 26.7606, 80.8893], JAI: ['Jaipur', 26.8242, 75.8122], PAT: ['Patna', 25.5913, 85.088], GAU: ['Guwahati', 26.1061, 91.5859],
  BBI: ['Bhubaneswar', 20.2444, 85.8178], IXC: ['Chandigarh', 30.6735, 76.7885], SXR: ['Srinagar', 33.9871, 74.7742], TRV: ['Thiruvananthapuram', 8.4821, 76.9201],
  IXE: ['Mangaluru', 12.9613, 74.8901], IXB: ['Bagdogra', 26.6812, 88.3286], AYJ: ['Ayodhya', 26.7478, 82.1522], GOP: ['Gorakhpur', 26.7397, 83.4497],
  IXD: ['Prayagraj', 25.4401, 81.7339], NAG: ['Nagpur', 21.0922, 79.0472], IDR: ['Indore', 22.7218, 75.8011], CJB: ['Coimbatore', 11.03, 77.0434],
};
const AIRLINES = { '6E': ['IndiGo', 'IGO'], AI: ['Air India', 'AIC'], IX: ['Air India Express', 'AXB'], QP: ['Akasa Air', 'AKJ'], SG: ['SpiceJet', 'SEJ'] };
const MIN = 60000, HOUR = 60 * MIN;
const bad = m => Object.assign(new Error(m), { code: 400 });

const rad = d => d * Math.PI / 180;
export function km(a, b) {
  const h = Math.sin(rad(b[0] - a[0]) / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(rad(b[1] - a[1]) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
const spot = code => AIRPORTS[code].slice(1);

/** Which ticket details a form or request may set. */
function clean(b) {
  const s = (v, n) => String(v ?? '').trim().slice(0, n);
  const number = s(b.number, 8).toUpperCase().replace(/[\s-]/g, '');
  const m = number.match(/^([A-Z0-9]{2})(\d{1,4})$/);
  if (!m) throw bad('Flight number should look like 6E 123');
  const from = s(b.from, 3).toUpperCase(), to = s(b.to, 3).toUpperCase();
  for (const c of [from, to]) if (!AIRPORTS[c]) throw bad(`Unknown airport ${c || '(empty)'}. Use a code like BLR, VNS or DEL`);
  if (from === to) throw bad('From and To are the same airport');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date || '')) throw bad('Pick a date');
  for (const k of ['dep', 'arr']) if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(b[k] || '')) throw bad('Times should look like 12:40');
  const departs = Date.parse(`${b.date}T${b.dep}:00${ZONE}`);
  let arrives = Date.parse(`${b.date}T${b.arr}:00${ZONE}`);
  if (arrives <= departs) arrives += 24 * HOUR; // lands after midnight
  return {
    number: `${m[1]} ${m[2]}`, airline: AIRLINES[m[1]]?.[0] || m[1],
    callsign: s(b.callsign, 8).toUpperCase().replace(/\W/g, '') || (AIRLINES[m[1]] ? AIRLINES[m[1]][1] + m[2] : ''),
    from, to, date: b.date, dep: b.dep, arr: b.arr,
    departsAt: new Date(departs).toISOString(), arrivesAt: new Date(arrives).toISOString(),
    terminal: s(b.terminal, 4), gate: s(b.gate, 6), seat: s(b.seat, 4).toUpperCase(), pnr: s(b.pnr, 8).toUpperCase(),
    cabinKg: s(b.cabinKg, 3), checkinKg: s(b.checkinKg, 3), aircraft: s(b.aircraft, 20),
  };
}

// The calendar entry never carries the booking reference: the calendar goes to the AI editor.
function toCalendar(f) {
  const entry = { title: `Flight to ${AIRPORTS[f.to][0]} (${f.number})`, date: f.date, start: f.dep, end: f.arr > f.dep ? f.arr : '23:59', reporting: '', kind: 'Personal', location: `${AIRPORTS[f.from][0]} airport${f.terminal ? `, Terminal ${f.terminal}` : ''}`, notes: f.seat ? `Seat ${f.seat}` : '' };
  const ev = (f.calendarId && calendar.update(f.calendarId, entry)) || calendar.add(entry);
  return ev.id;
}

export const flights = {
  all() { return readJSON('flights.json', []); },
  save(list) { writeJSON('flights.json', list, { secret: true }); },
  /** What the page shows: anything not yet 12 hours past landing, soonest first. */
  visible() {
    return flights.all().filter(f => Date.now() < Date.parse(f.arrivesAt) + 12 * HOUR)
      .sort((a, b) => a.departsAt.localeCompare(b.departsAt))
      .map(f => ({ ...f, fromCity: AIRPORTS[f.from][0], toCity: AIRPORTS[f.to][0] }));
  },
  add(b) {
    const f = clean(b), list = flights.all();
    const old = list.find(x => x.number === f.number && x.date === f.date);
    if (old) return flights.update(old.id, b);
    f.id = 'f' + crypto.randomUUID().slice(0, 8);
    f.calendarId = toCalendar(f);
    flights.save([...list, f]);
    return f;
  },
  update(id, patch) {
    const list = flights.all(), f = list.find(x => x.id === id);
    if (!f) return null;
    const next = clean({ ...f, ...patch, callsign: patch.callsign ?? (patch.number && patch.number !== f.number ? '' : f.callsign) });
    if (next.departsAt !== f.departsAt || next.callsign !== f.callsign) delete f.track;
    Object.assign(f, next);
    f.calendarId = toCalendar(f);
    flights.save(list);
    return f;
  },
  remove(id) {
    const list = flights.all(), f = list.find(x => x.id === id);
    if (f?.calendarId) calendar.remove(f.calendarId);
    flights.save(list.filter(x => x.id !== id));
  },
};

/** Fold one position report into what we know about the flight. Pure, so it can be tested. */
export function follow(f, ac, now = Date.now()) {
  const t = { ...(f.track || {}) }, A = spot(f.from), B = spot(f.to);
  if (t.landedAt) return t;
  const ground = ac?.alt_baro === 'ground';
  const pos = ac && Number.isFinite(ac.lat) && Number.isFinite(ac.lon) ? [ac.lat, ac.lon] : null;
  if (pos) {
    const left = km(pos, B), gone = km(A, pos), total = km(A, B);
    // the same callsign can fly another leg the same day: ignore it if it is nowhere near this route
    if (gone + left > total * 1.35 + 60) return t;
    const kmh = Math.round((ac.gs || 0) * 1.852);
    if (!ground && !t.tookOffAt) {
      // first heard well into the flight? then we did not see it leave
      if (gone < 80) t.tookOffAt = new Date(now).toISOString();
      else t.airborne = true;
    }
    if (!ground) t.airborne = true;
    Object.assign(t, { seenAt: new Date(now).toISOString(), lat: pos[0], lon: pos[1], ground, kmh, altFt: ground ? 0 : Math.round(ac.alt_baro || ac.alt_geom || 0),
      leftKm: Math.round(left), progress: Math.max(0, Math.min(1, gone / (gone + left))), reg: ac.r || t.reg || '' });
    // remaining distance at the current speed, plus ten minutes for the approach
    if (!ground && kmh > 350) t.eta = new Date(now + left / kmh * HOUR + 10 * MIN).toISOString();
    if (ground && t.airborne && left < 12) { t.landedAt = new Date(now).toISOString(); t.progress = 1; }
  } else if (t.airborne && t.leftKm < 60 && t.altFt < 8000 && now - Date.parse(t.seenAt) > 12 * MIN) {
    // low over the destination and then silent: receivers rarely hear the runway itself
    t.landedAt = new Date(Date.parse(t.seenAt) + 5 * MIN).toISOString(); t.landedGuess = true; t.progress = 1;
  }
  return t;
}

const SOURCES = [c => `https://api.adsb.lol/v2/callsign/${c}`, c => `https://opendata.adsb.fi/api/v2/callsign/${c}`];
async function locate(callsign) {
  let err;
  for (const url of SOURCES) {
    try {
      const ac = ((await fetchJSON(url(encodeURIComponent(callsign)), { timeout: 10000 })).ac || []).find(a => Number.isFinite(a.lat));
      if (ac) return ac;
      err = null;
    } catch (e) { err = e; }
  }
  if (err) throw err;
  return null;
}

/** Called every minute. Only asks while a flight is about to leave, in the air, or just due. */
export async function trackFlights(now = Date.now()) {
  for (const f of flights.all()) {
    const start = Date.parse(f.departsAt) - 45 * MIN, end = Date.parse(f.arrivesAt) + 6 * HOUR;
    if (!f.callsign || f.track?.landedAt || now < start || now > end) continue;
    let track;
    try { track = { ...follow(f, await locate(f.callsign), now), checkedAt: new Date(now).toISOString(), error: '' }; }
    catch (e) { track = { ...(f.track || {}), checkedAt: new Date(now).toISOString(), error: e.message.slice(0, 120) }; }
    const list = flights.all(), cur = list.find(x => x.id === f.id); // it may have been edited meanwhile
    if (cur && cur.departsAt === f.departsAt && cur.callsign === f.callsign) { cur.track = track; flights.save(list); }
  }
}
