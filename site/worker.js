// The public website's only server code: a small relay for news feeds, which browsers can't read directly.
// It keeps nothing, never sees anyone's keys, mail or settings, and only passes on feeds, not whole pages.
const MAX = 2_000_000, UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Daybreak/1.0';
const JSON_OK = /^https:\/\/(www\.bing\.com\/HPImageArchive\.aspx\?|api\.adsb\.lol\/v2\/callsign\/|opendata\.adsb\.fi\/api\/v2\/callsign\/|api\.jolpi\.ca\/ergast\/f1\/current\/)/;
const reply = (text, status = 200, type = 'text/plain') => new Response(text, { status, headers: { 'Content-Type': `${type}; charset=utf-8`, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Cache-Control': status === 200 ? 'public, max-age=600' : 'no-store' } });

/** Public https addresses by name only: no IPs, ports, sign-ins, or this site itself. */
export function allowed(raw, self) {
  let u; try { u = new URL(raw); } catch { return null; }
  const h = u.hostname.toLowerCase(), own = self.split('.').slice(-2).join('.');
  if (u.protocol !== 'https:' || u.port || u.username || u.password || raw.length > 1500) return null;
  if (!/^([a-z0-9-]+\.)+[a-z][a-z0-9-]*$/.test(h) || /\.(local|localhost|internal|lan|home|arpa|test|workers\.dev)$/.test(h)) return null;
  return h === own || h.endsWith('.' + own) ? null : u;
}

async function get(u, self) {
  for (let i = 0; i < 5; i++) {
    const r = await fetch(u.href, { redirect: 'manual', headers: { 'User-Agent': JSON_OK.test(u) ? 'Daybreak/1.0' : UA, Accept: 'application/rss+xml, application/atom+xml, application/xml, text/html;q=0.8, */*;q=0.5', 'Accept-Language': 'en' }, signal: AbortSignal.timeout(10000) });
    if (r.status < 300 || r.status >= 400) return r;
    const to = r.headers.get('Location'); r.body?.cancel();
    if (!to || !(u = allowed(new URL(to, u).href, self))) return null;
  }
  return null;
}

async function read(r) {
  const rd = r.body.getReader(), dec = new TextDecoder(); let s = '', n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) return s + dec.decode(); n += value.length; s += dec.decode(value, { stream: true }); if (n > MAX) { rd.cancel(); return s; } }
}

async function relay(req, env, ctx, url) {
  if (req.method !== 'GET' || req.headers.get('Sec-Fetch-Site') !== 'same-origin') return reply('Only for the Daybreak page', 403);
  const u = allowed(url.searchParams.get('u') || '', url.hostname);
  if (!u) return reply('That address can’t be used', 400);
  if (env.LIMIT && !(await env.LIMIT.limit({ key: req.headers.get('CF-Connecting-IP') || '?' })).success) return reply('Too many requests. Wait a minute.', 429);
  const key = new Request(`${url.origin}/get?u=${encodeURIComponent(u.href)}`), hit = await caches.default.match(key);
  if (hit) return hit;
  let r; try { r = await get(u, url.hostname); } catch { r = null; }
  if (!r) return reply('No answer from that site', 502);
  if (!r.ok) { r.body?.cancel(); return reply(`${u.hostname} said ${r.status}`, r.status === 404 ? 404 : 502); }
  const text = await read(r), start = text.slice(0, 2000);
  let out;
  if (JSON_OK.test(u.href)) out = reply(text, 200, 'application/json');
  else if (/<(rss|feed|rdf:RDF)[\s>]/i.test(start)) out = reply(text);
  else { // a web page: only its preview picture and, on YouTube, the channel it belongs to
    const meta = (text.match(/<meta\b[^>]*>/gi) || []).filter(m => /(og:image|og:title|twitter:image)["']/i.test(m)).slice(0, 8);
    const ch = u.hostname.endsWith('youtube.com') && text.match(/(?:"externalId":"|channel_id=)(UC[\w-]{22})/)?.[1];
    out = reply(meta.join('\n') + (ch ? `\n<meta name="channel" content="${ch}">` : ''));
  }
  ctx.waitUntil(caches.default.put(key, out.clone()));
  return out;
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (url.pathname !== '/get') return env.ASSETS.fetch(req);
    try { return await relay(req, env, ctx, url); } catch (e) { console.error(e.message); return reply('Something went wrong', 500); }
  },
};
