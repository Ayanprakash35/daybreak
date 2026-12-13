// News + sport sections, YouTube uploads and weather. All public sources.
import { fetchText, fetchJSON, parseFeed, ogImage, mapLimit, hostOf } from './http.js';
import { google, youtubeSubscriptions, youtubeVideoDetails } from './google.js';
import { readJSON, writeJSON } from './store.js';

const SOURCE_NAMES = {
  'bbc.co.uk': 'BBC', 'bbc.com': 'BBC', 'timesofindia.indiatimes.com': 'Times of India', 'thehindu.com': 'The Hindu',
  'economist.com': 'The Economist', 'brickfanatics.com': 'Brick Fanatics', 'thebrickfan.com': 'The Brick Fan', 'brothers-brick.com': 'The Brothers Brick', 'brickset.com': 'Brickset', 'espn.com': 'ESPN', 'formula1.com': 'Formula1.com', 'reuters.com': 'Reuters',
};

function sourceName(item) {
  if (item.source) return item.source;
  const h = hostOf(item.link);
  return SOURCE_NAMES[h] || Object.entries(SOURCE_NAMES).find(([k]) => h.endsWith(k))?.[1] || h;
}

function bingUrl(q, market) {
  return `https://www.bing.com/news/search?q=${encodeURIComponent(q)}&format=rss&mkt=${market}`;
}

function normTitle(t) { return t.toLowerCase().replace(/[^a-z0-9 ]/g, '').split(' ').filter(w => w.length > 3).slice(0, 8).join(' '); }

/** Fetch one section's sources, keep recent items, de-dupe, fill missing images. */
export async function fetchSection(section, cfg, { hours = 36 } = {}) {
  const sources = [...section.sources];
  if (section.local) {
    if (!section.city) return { items: [], error: 'Set your city to get local news' };
    sources.push({ search: `${section.city} news` }, { search: section.city });
  }
  const errors = [];
  const lists = await Promise.all(sources.map(async s => {
    const url = s.rss || bingUrl(s.search, cfg.market || 'en-in');
    try { return parseFeed(await fetchText(url)); } catch (e) { errors.push(`${hostOf(url)}: ${e.message}`); return []; }
  }));
  const cutoff = Date.now() - (section.sport ? 72 : hours) * 3600e3;
  const seen = new Set();
  const items = [];
  // interleave sources so one feed can't crowd out the others
  for (let i = 0; i < 40; i++) {
    for (const list of lists) {
      const it = list[i];
      if (!it || !it.title || !it.link) continue;
      const t = Date.parse(it.published);
      if (t && t < cutoff) continue;
      if (/\/(live|video|av|sounds|programmes)\//.test(it.link) && !it.summary) continue;
      const key = normTitle(it.title);
      if (seen.has(key)) continue;
      seen.add(key);
      items.push({ ...it, source: sourceName(it), published: t ? new Date(t).toISOString() : null });
    }
  }
  const top = items.slice(0, 14);
  await mapLimit(top.filter(i => !i.image).slice(0, 8), 4, async it => { it.image = await ogImage(it.link); });
  return { items: top, error: items.length ? '' : errors.join('; ') };
}

// ---- YouTube -------------------------------------------------------------
const SUBS_CACHE_HOURS = 24;

export async function fetchYouTube(cfg, since) {
  let channels = (cfg.youtube.channels || []).map(c => (typeof c === 'string' ? { id: c, title: '' } : c));
  let note = '';
  if (cfg.youtube.useSubscriptions && google.connected()) {
    const cache = readJSON('yt-subs.json', null);
    if (cache && Date.now() - cache.at < SUBS_CACHE_HOURS * 3600e3) channels = [...channels, ...cache.channels];
    else {
      const subs = await youtubeSubscriptions();
      writeJSON('yt-subs.json', { at: Date.now(), channels: subs });
      channels = [...channels, ...subs];
    }
  } else if (!channels.length) {
    return { items: [], error: 'Connect Google to see new videos from your subscriptions' };
  }
  const uniq = [...new Map(channels.map(c => [c.id, c])).values()];
  const lists = await mapLimit(uniq, 12, async c =>
    parseFeed(await fetchText(`https://www.youtube.com/feeds/videos.xml?channel_id=${c.id}`, { timeout: 10000 }))
      .map(v => ({ ...v, channelTitle: c.title || v.author, channelThumb: c.thumb || '' })));
  // Everything from roughly yesterday morning on, so nothing posted overnight is missed.
  const cutoff = Math.min(since.getTime(), Date.now() - 36 * 3600e3);
  let vids = lists.flat().filter(Boolean).filter(v => v.videoId && Date.parse(v.published) > cutoff);
  vids.sort((a, b) => Date.parse(b.published) - Date.parse(a.published));
  vids = vids.slice(0, 80);
  if (google.connected() && vids.length) {
    try {
      const d = await youtubeVideoDetails(vids.map(v => v.videoId));
      vids = vids.map(v => ({ ...v, ...(d[v.videoId] || {}) }));
    } catch (e) { note = `Durations unavailable: ${e.message}`; }
  }
  const items = vids
    .filter(v => cfg.youtube.includeShorts || !(v.duration && v.duration <= 180) && !/#shorts/i.test(v.title))
    .filter(v => v.live !== 'upcoming')
    .slice(0, cfg.youtube.maxVideos)
    .map(v => ({
      id: v.videoId,
      title: v.title,
      channel: v.channelTitle,
      channelThumb: v.channelThumb,
      link: `https://www.youtube.com/watch?v=${v.videoId}`,
      image: `https://i.ytimg.com/vi/${v.videoId}/mqdefault.jpg`,
      published: new Date(Date.parse(v.published)).toISOString(),
      duration: v.duration || null,
      views: v.views || null,
      description: (v.description || v.summary || '').slice(0, 240),
    }));
  return { items, error: note, channels: uniq.length };
}

// ---- Weather (Open-Meteo, no key) --------------------------------------
const WMO = {
  0: ['Clear', '☀️'], 1: ['Mostly clear', '🌤️'], 2: ['Partly cloudy', '⛅'], 3: ['Overcast', '☁️'], 45: ['Fog', '🌫️'], 48: ['Fog', '🌫️'],
  51: ['Light drizzle', '🌦️'], 53: ['Drizzle', '🌦️'], 55: ['Heavy drizzle', '🌧️'], 61: ['Light rain', '🌦️'], 63: ['Rain', '🌧️'], 65: ['Heavy rain', '🌧️'],
  71: ['Light snow', '🌨️'], 73: ['Snow', '🌨️'], 75: ['Heavy snow', '❄️'], 80: ['Showers', '🌦️'], 81: ['Showers', '🌧️'], 82: ['Violent showers', '⛈️'],
  95: ['Thunderstorm', '⛈️'], 96: ['Thunderstorm', '⛈️'], 99: ['Thunderstorm', '⛈️'],
};

/** "Bengaluru, Varanasi" -> ['Bengaluru', 'Varanasi'] */
export function citiesOf(cfg) {
  return String(cfg.city || '').split(/[,;\n]/).map(s => s.trim()).filter(Boolean).slice(0, 4);
}

export async function fetchWeather(cfg) {
  const cities = citiesOf(cfg);
  if (!cities.length) return null;
  const out = await Promise.all(cities.map(c => cityWeather(c, cfg).catch(e => ({ place: c, error: e.message }))));
  return Object.assign(out, { items: out });
}

async function cityWeather(city, cfg) {
  const cache = readJSON('geo.json', {});
  let geo = cache[city];
  if (!geo) {
    const g = await fetchJSON(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1`);
    const r = g.results?.[0];
    if (!r) throw new Error(`Couldn't find ${city}`);
    geo = { lat: r.latitude, lon: r.longitude, label: [r.name, r.admin1].filter(Boolean).join(', ') };
    const now = readJSON('geo.json', {}); // another city may have been added meanwhile
    writeJSON('geo.json', { ...(now.city ? {} : now), [city]: geo });
  }
  const unit = cfg.units === 'fahrenheit' ? '&temperature_unit=fahrenheit' : '';
  const w = await fetchJSON(`https://api.open-meteo.com/v1/forecast?latitude=${geo.lat}&longitude=${geo.lon}&current=temperature_2m,weather_code,apparent_temperature&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code,sunrise,sunset&timezone=auto&forecast_days=1${unit}`);
  const code = w.current?.weather_code ?? w.daily?.weather_code?.[0];
  const [text, icon] = WMO[code] || ['—', '🌡️'];
  return {
    place: geo.label, text, icon,
    temp: Math.round(w.current?.temperature_2m), feels: Math.round(w.current?.apparent_temperature),
    high: Math.round(w.daily?.temperature_2m_max?.[0]), low: Math.round(w.daily?.temperature_2m_min?.[0]),
    rain: w.daily?.precipitation_probability_max?.[0] ?? null,
    sunrise: w.daily?.sunrise?.[0], sunset: w.daily?.sunset?.[0],
    unit: cfg.units === 'fahrenheit' ? '°F' : '°C',
  };
}

// ---- Videos for one section (e.g. LEGO) --------------------------------------
// section.videos = { channels: ['UC…'], excludeChannels: ['UC…'], matchSubscriptions: ['lego', 'brick'], max: 6 }
// Pulls recent uploads from the listed channels plus any of your subscriptions
// whose name matches, skipping Shorts and non-Latin-script titles.
export async function fetchSectionVideos(spec, since) {
  const subs = readJSON('yt-subs.json', null)?.channels || (google.connected() ? await youtubeSubscriptions() : []);
  const words = (spec.matchSubscriptions || []).map(w => w.toLowerCase());
  const channels = new Map((spec.channels || []).map(id => [id, { id, title: '' }]));
  for (const c of subs) if (words.some(w => c.title.toLowerCase().includes(w))) channels.set(c.id, c);
  for (const id of spec.excludeChannels || []) channels.delete(id); // e.g. the official LEGO channel
  const lists = await mapLimit([...channels.values()], 8, async c =>
    parseFeed(await fetchText(`https://www.youtube.com/feeds/videos.xml?channel_id=${c.id}`, { timeout: 10000 }))
      .map(v => ({ ...v, channelTitle: c.title || v.author })));
  const cutoff = Math.min(since.getTime(), Date.now() - 48 * 3600e3);
  let vids = lists.flat().filter(Boolean)
    .filter(v => v.videoId && Date.parse(v.published) > cutoff)
    .filter(v => !/#shorts?\b/i.test(v.title) && !/[぀-ヿ一-鿿가-힯Ѐ-ӿ]/.test(v.title));
  if (google.connected() && vids.length) {
    try {
      const d = await youtubeVideoDetails(vids.map(v => v.videoId));
      vids = vids.map(v => ({ ...v, ...(d[v.videoId] || {}) })).filter(v => !(v.duration && v.duration <= 180) && v.live !== 'upcoming');
    } catch {}
  }
  vids.sort((a, b) => Date.parse(b.published) - Date.parse(a.published));
  return vids.slice(0, spec.max || 6).map(v => ({
    id: v.videoId, title: v.title, channel: v.channelTitle,
    link: `https://www.youtube.com/watch?v=${v.videoId}`,
    image: `https://i.ytimg.com/vi/${v.videoId}/mqdefault.jpg`,
    published: new Date(Date.parse(v.published)).toISOString(), duration: v.duration || null,
  }));
}
