// Small fetch + RSS/Atom helpers. No dependencies.

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Daybreak/1.0';

export async function fetchText(url, { headers = {}, timeout = 15000 } = {}) {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, ...headers },
    signal: AbortSignal.timeout(timeout),
    redirect: 'follow',
  });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${new URL(url).host}`);
  return res.text();
}

export async function fetchJSON(url, { headers = {}, method = 'GET', body, timeout = 20000 } = {}) {
  const res = await fetch(url, {
    method,
    headers: { 'User-Agent': UA, Accept: 'application/json', ...headers },
    body,
    signal: AbortSignal.timeout(timeout),
  });
  const text = await res.text();
  let data;
  try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
  if (!res.ok) {
    const msg = data?.error?.message || data?.error_description || data?.error || text.slice(0, 200);
    const err = new Error(`${res.status}: ${typeof msg === 'string' ? msg : JSON.stringify(msg)}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“' };

export function decode(s = '') {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
}

export function stripTags(s = '') {
  return decode(decode(s)).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function tag(block, name) {
  const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i'));
  return m ? decode(m[1]).trim() : '';
}

function attr(block, name, attribute) {
  const m = block.match(new RegExp(`<${name}\\s[^>]*?${attribute}="([^"]+)"`, 'i'));
  return m ? decode(m[1]) : '';
}

/** Parse RSS 2.0 or Atom into a flat list of items. */
export function parseFeed(xml) {
  const items = [];
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  for (const b of blocks) {
    let link = tag(b, 'link') || attr(b, 'link', 'href');
    // Bing News wraps links in a click tracker; unwrap the real URL.
    if (/bing\.com\/news\/apiclick/.test(link)) {
      try { link = new URL(link).searchParams.get('url') || link; } catch {}
    }
    let image =
      attr(b, 'media:thumbnail', 'url') ||
      attr(b, 'media:content', 'url') ||
      (/<enclosure[^>]+type="image/i.test(b) ? attr(b, 'enclosure', 'url') : '') ||
      tag(b, 'News:Image');
    // Bing News sometimes gives a host-relative thumbnail ("/th?id=…").
    if (image && image.startsWith('/th?')) image = 'https://www.bing.com' + image;
    if (image && /bing\.com\/th\?/.test(image)) image += '&w=640&h=360&c=14';
    // BBC thumbnails come at 240px; ask for a sharper one.
    image = image.replace('/ace/standard/240/', '/ace/standard/800/').replace(/^http:/, 'https:');
    const descRaw = tag(b, 'description') || tag(b, 'summary') || tag(b, 'media:description') || tag(b, 'content');
    if (!image) {
      const im = decode(descRaw).match(/<img[^>]+src="([^"]+)"/i);
      if (im) image = im[1];
    }
    items.push({
      title: stripTags(tag(b, 'title')),
      link: link.trim(),
      summary: stripTags(descRaw).slice(0, 400),
      published: tag(b, 'pubDate') || tag(b, 'published') || tag(b, 'updated') || tag(b, 'dc:date'),
      source: stripTags(tag(b, 'News:Source') || tag(b, 'source')),
      image,
      // YouTube Atom extras
      videoId: tag(b, 'yt:videoId'),
      channelId: tag(b, 'yt:channelId'),
      author: stripTags(tag(b, 'name')),
    });
  }
  return items;
}

const ogCache = new Map();

/** Best-effort og:image lookup for articles whose feed carries no picture. */
export async function ogImage(url) {
  if (!url) return '';
  if (ogCache.has(url)) return ogCache.get(url);
  let img = '';
  try {
    const html = (await fetchText(url, { timeout: 8000 })).slice(0, 200000);
    const m =
      html.match(/<meta[^>]+property=["']og:image(?::secure_url)?["'][^>]+content=["']([^"']+)/i) ||
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i) ||
      html.match(/<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)/i);
    if (m) img = new URL(decode(m[1]), url).href;
  } catch {}
  ogCache.set(url, img);
  return img;
}

export async function mapLimit(list, limit, fn) {
  const out = new Array(list.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, list.length) }, async () => {
    while (i < list.length) {
      const idx = i++;
      try { out[idx] = await fn(list[idx], idx); } catch (e) { out[idx] = undefined; }
    }
  });
  await Promise.all(workers);
  return out;
}

export function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}
