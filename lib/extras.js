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

const UA = { 'User-Agent': 'Daybreak/1.0 (personal morning brief)' };

/** Bing's photo of the day — used as the masthead background. */
export async function photoOfTheDay(market = 'en-IN') {
  const d = await fetchJSON(`https://www.bing.com/HPImageArchive.aspx?format=js&idx=0&n=1&mkt=${market}`);
  const i = d.images?.[0];
  if (!i) return null;
  const base = 'https://www.bing.com' + i.urlbase;
  return {
    image: `${base}_1920x1080.jpg`,
    imageSmall: `${base}_1280x720.jpg`,
    title: i.title || '',
    caption: (i.copyright || '').replace(/\s*\(©[^)]*\)\s*$/, ''),
    credit: (i.copyright || '').match(/\(©\s*([^)]*)\)/)?.[1] || '',
    link: i.copyrightlink || '',
  };
}

/** Next F1 race with session times, plus the top of the drivers' table. */
export async function f1Weekend() {
  const [next, standings] = await Promise.all([
    fetchJSON('https://api.jolpi.ca/ergast/f1/current/next.json'),
    fetchJSON('https://api.jolpi.ca/ergast/f1/current/driverStandings.json').catch(() => null),
  ]);
  const r = next.MRData?.RaceTable?.Races?.[0];
  if (!r) return null;
  const at = s => (s?.date ? new Date(`${s.date}T${s.time || '00:00:00Z'}`).toISOString() : null);
  const sessions = [
    ['Practice 1', r.FirstPractice], ['Practice 2', r.SecondPractice], ['Practice 3', r.ThirdPractice],
    ['Sprint Quali', r.SprintQualifying], ['Sprint', r.Sprint], ['Qualifying', r.Qualifying], ['Race', { date: r.date, time: r.time }],
  ].filter(([, s]) => s?.date).map(([name, s]) => ({ name, at: at(s) }));
  const table = standings?.MRData?.StandingsTable?.StandingsLists?.[0];
  return {
    round: Number(r.round), season: r.season, name: r.raceName,
    circuit: r.Circuit?.circuitName, locality: r.Circuit?.Location?.locality, country: r.Circuit?.Location?.country,
    raceAt: at({ date: r.date, time: r.time }), sessions,
    standingsRound: table?.round ? Number(table.round) : null,
    standings: (table?.DriverStandings || []).slice(0, 5).map(x => ({
      pos: Number(x.position), name: `${x.Driver.givenName} ${x.Driver.familyName}`, code: x.Driver.code,
      team: x.Constructors?.[0]?.name || '', points: Number(x.points),
    })),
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
