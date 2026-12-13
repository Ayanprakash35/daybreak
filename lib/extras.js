// The fun bits: photo of the day, F1 weekend, hourly weather, Wikipedia's
// picture of the day and on this day. All free, no keys.
import { fetchJSON } from './http.js';
import { readJSON } from './store.js';

/** Cut at the last full stop before `max` characters, so text never ends mid-sentence. */
function wholeSentences(t, max) {
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const end = cut.lastIndexOf('. ');
  return end > 40 ? cut.slice(0, end + 1) : cut.replace(/\s+\S*$/, '') + '…';
}

const UA = { 'User-Agent': 'Daybreak/1.0 (personal morning brief)' }; // the F1 and Wikipedia services want a plain name, not a browser's

// Bing's photo archive, sorted by time of day so the masthead can follow the clock.
const MARKETS = ['en-IN', 'en-US', 'en-GB', 'en-AU', 'en-CA', 'en-NZ']; // English captions only
const EVENING = /\b(night|nights|nighttime|sunset|dusk|twilight|stars?|starry|milky way|aurora|northern lights|moon(lit|rise)?|lanterns?|fireworks?|evening|after dark|illuminat\w*|lights)\b/i;
const MORNING = /\b(sunrise|dawn|morning|mist|misty|fog|foggy|frost\w*|dew|daybreak)\b/i;

function bingPhoto(i) {
  const base = 'https://www.bing.com' + i.urlbase;
  return {
    id: i.urlbase, date: i.startdate,
    image: `${base}_1920x1080.jpg`, imageSmall: `${base}_1280x720.jpg`,
    title: /^info$/i.test(i.title || '') ? '' : (i.title || ''),
    caption: (i.copyright || '').replace(/\s*\(©[^)]*\)\s*$/, ''),
    credit: (i.copyright || '').match(/\(©\s*([^)]*)\)/)?.[1] || '',
    link: i.copyrightlink || '',
  };
}

/** Today's photo plus one picked for the morning, afternoon and evening. */
export async function photoOfTheDay(market = 'en-IN') {
  const pages = await Promise.all(MARKETS.flatMap(m => [0, 7].map(idx =>
    fetchJSON(`https://www.bing.com/HPImageArchive.aspx?format=js&idx=${idx}&n=8&mkt=${m}`).then(d => d.images || []).catch(() => []))));
  const seen = new Map(); // same photo across regions: keep the first (en-IN first) copy
  for (const i of pages.flat()) { const k = (i.urlbase || '').replace(/_[A-Z]{2}-[A-Z]{2}\d+$/, ''); if (k && !seen.has(k)) seen.set(k, i); }
  const all = [...seen.values()]
    .sort((a, b) => b.startdate.localeCompare(a.startdate));
  if (!all.length) return null;
  const today = (pages[MARKETS.indexOf(market) * 2]?.[0]) || all[0];
  const text = i => `${i.title} ${i.copyright}`;
  const isEve = i => EVENING.test(text(i)), isMorn = i => MORNING.test(text(i));
  const pick = (test, avoid = []) => all.find(i => test(i) && !avoid.includes(i.urlbase));
  const evening = pick(isEve) || today;
  const morning = (!isEve(today) && isMorn(today) && today) || pick(i => isMorn(i) && !isEve(i), [evening.urlbase]) || (!isEve(today) ? today : pick(i => !isEve(i), [evening.urlbase])) || today;
  const afternoon = (!isEve(today) && today.urlbase !== morning.urlbase && today) || pick(i => !isEve(i) && !isMorn(i), [morning.urlbase, evening.urlbase]) || pick(i => !isEve(i), [morning.urlbase]) || today;
  return { ...bingPhoto(today), byTime: { morning: bingPhoto(morning), afternoon: bingPhoto(afternoon), evening: bingPhoto(evening) } };
}

/** Next F1 race with session times, plus the top of the drivers' table. */
export async function f1Weekend() {
  const [next, standings] = await Promise.all([
    fetchJSON('https://api.jolpi.ca/ergast/f1/current/next.json', { headers: UA }),
    fetchJSON('https://api.jolpi.ca/ergast/f1/current/driverStandings.json', { headers: UA }).catch(() => null),
  ]);
  const r = next.MRData?.RaceTable?.Races?.[0];
  const table = standings?.MRData?.StandingsTable?.StandingsLists?.[0];
  const top = (table?.DriverStandings || []).slice(0, 5).map(x => ({
    pos: Number(x.position), name: `${x.Driver.givenName} ${x.Driver.familyName}`, code: x.Driver.code,
    team: x.Constructors?.[0]?.name || '', points: Number(x.points),
  }));
  if (!r) return top.length ? { season: table.season, sessions: [], standings: top, standingsRound: Number(table.round) } : null; // off-season
  const at = s => (s?.date ? new Date(`${s.date}T${s.time || '00:00:00Z'}`).toISOString() : null);
  const sessions = [
    ['Practice 1', r.FirstPractice], ['Practice 2', r.SecondPractice], ['Practice 3', r.ThirdPractice],
    ['Sprint Quali', r.SprintQualifying], ['Sprint', r.Sprint], ['Qualifying', r.Qualifying], ['Race', { date: r.date, time: r.time }],
  ].filter(([, s]) => s?.date).map(([name, s]) => ({ name, at: at(s) }));
  return {
    round: Number(r.round), season: r.season, name: r.raceName,
    circuit: r.Circuit?.circuitName, locality: r.Circuit?.Location?.locality, country: r.Circuit?.Location?.country,
    raceAt: at({ date: r.date, time: r.time }), sessions,
    standingsRound: table?.round ? Number(table.round) : null,
    standings: top,
    link: r.url,
  };
}

/** Hourly forecast for the first city (from now until midnight). */
export async function hourlyWeather(cfg) {
  const geo = readJSON('geo.json', {});
  const city = String(cfg.city || '').split(/[,;\n]/)[0].trim();
  const g = geo[city];
  if (!g) return null;
  const d = await fetchJSON(`https://api.open-meteo.com/v1/forecast?latitude=${g.lat}&longitude=${g.lon}&hourly=temperature_2m,weather_code,precipitation_probability&forecast_days=2&timezone=auto${cfg.units === 'fahrenheit' ? '&temperature_unit=fahrenheit' : ''}`);
  const h = d.hourly;
  const nowHour = new Date().getHours();
  const today = new Date().toLocaleDateString('en-CA');
  const out = [];
  for (let i = 0; i < h.time.length; i++) {
    const [date, time] = h.time[i].split('T');
    const hour = Number(time.slice(0, 2));
    // From 6am (or now, if later) for the next 18 hours, every 2 hours.
    if ((date === today && hour >= Math.max(6, nowHour)) || date > today) {
      out.push({ time: h.time[i], hour, temp: Math.round(h.temperature_2m[i]), code: h.weather_code[i], rain: h.precipitation_probability[i] });
    }
  }
  return { city, hours: out.filter((_, i) => i % 2 === 0).slice(0, 9) };
}

/** Wikipedia's featured feed: picture of the day, on this day, did you know. */
export async function wikipediaToday() {
  const now = new Date();
  const y = now.getFullYear(), m = String(now.getMonth() + 1).padStart(2, '0'), d = String(now.getDate()).padStart(2, '0');
  const f = await fetchJSON(`https://api.wikimedia.org/feed/v1/wikipedia/en/featured/${y}/${m}/${d}`, { headers: UA });
  const strip = s => String(s || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  const potd = f.image ? {
    title: wholeSentences(strip(f.image.description?.text || f.image.title?.replace(/^File:|\.\w+$/g, '')), 240),
    image: f.image.thumbnail?.source || f.image.image?.source,
    full: f.image.image?.source,
    credit: strip(f.image.artist?.text).slice(0, 80),
    link: f.image.file_page,
  } : null;
  const onThisDay = (f.onthisday || [])
    .map(e => ({ year: e.year, text: strip(e.text), image: e.pages?.find(p => p.thumbnail)?.thumbnail?.source || '', link: e.pages?.[0]?.content_urls?.desktop?.page || '' }))
    .sort((a, b) => (b.image ? 1 : 0) - (a.image ? 1 : 0))
    .slice(0, 4)
    .sort((a, b) => b.year - a.year);
  return { potd, onThisDay };
}
