// Your flights: kept in data/flights.json (git-ignored), tracked while airborne with
// open ADS-B position data (adsb.lol, adsb.fi). Only the callsign is ever sent out.
import crypto from 'node:crypto';
import { readJSON, writeJSON, calendar } from './store.js';
import { fetchJSON } from './http.js';
import { AIRPORTS, HOUR, clean, follow, trackable } from '../public/track.js';
export { AIRPORTS };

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
    if (!trackable(f, now)) continue;
    let track;
    try { track = { ...follow(f, await locate(f.callsign), now), checkedAt: new Date(now).toISOString(), error: '' }; }
    catch (e) { track = { ...(f.track || {}), checkedAt: new Date(now).toISOString(), error: e.message.slice(0, 120) }; }
    const list = flights.all(), cur = list.find(x => x.id === f.id); // it may have been edited meanwhile
    if (cur && cur.departsAt === f.departsAt && cur.callsign === f.callsign) { cur.track = track; flights.save(list); }
  }
}
