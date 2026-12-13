// Gmail, Google Calendar and YouTube subscriptions via one Google OAuth login.
import crypto from 'node:crypto';
import { env } from './config.js';
import { tokens } from './store.js';
import { fetchJSON } from './http.js';

const SCOPES = [
  'openid', 'email',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/calendar.readonly',
  'https://www.googleapis.com/auth/youtube.readonly',
];

export const google = {
  configured: () => !!(env.googleId && env.googleSecret),
  // in a browser (the website) Google gives an hour-long token and nothing to renew it with
  connected: () => !!(tokens.get('google')?.refresh_token || tokens.get('google')?.browser),
  account: () => tokens.get('google')?.email || '',

  authUrl(redirectUri, stateParam, hint = '') {
    const p = new URLSearchParams({
      ...(hint ? { login_hint: hint } : {}),
      client_id: env.googleId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: SCOPES.join(' '),
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: 'true',
      state: stateParam,
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${p}`;
  },

  async exchange(code, redirectUri) {
    const t = await fetchJSON('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code, client_id: env.googleId, client_secret: env.googleSecret, redirect_uri: redirectUri, grant_type: 'authorization_code' }),
    });
    let email = '';
    try { email = JSON.parse(Buffer.from(t.id_token.split('.')[1], 'base64url')).email; } catch {}
    tokens.set('google', { access_token: t.access_token, refresh_token: t.refresh_token, expires_at: Date.now() + t.expires_in * 1000, email });
  },

  disconnect() { tokens.set('google', null); },
};

async function accessToken() {
  const t = tokens.get('google');
  if (!t?.refresh_token && !t?.browser) throw new Error('Google not connected');
  if (t.access_token && t.expires_at > Date.now() + 60000) return t.access_token;
  if (t.browser) throw new Error('Google sign-in ran out. Sign in again');
  const r = await fetchJSON('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.googleId, client_secret: env.googleSecret, refresh_token: t.refresh_token, grant_type: 'refresh_token' }),
  }).catch(e => {
    if (/invalid_grant/i.test(e.message)) throw new Error('Google sign-in expired — reconnect Google');
    throw e;
  });
  tokens.set('google', { ...t, access_token: r.access_token, expires_at: Date.now() + r.expires_in * 1000 });
  return r.access_token;
}

/** Gmail API for the signed-in user: gmailApi('/messages/ID?format=full'). */
export async function gmailApi(pathAndQuery) {
  return api(`https://gmail.googleapis.com/gmail/v1/users/me${pathAndQuery}`);
}

async function api(url) {
  return fetchJSON(url, { headers: { Authorization: `Bearer ${await accessToken()}` } })
    .catch(e => { if (e.status === 401) e.message = 'Google didn’t accept the sign-in. Sign in again'; throw e; });
}

// ---- Gmail -------------------------------------------------------------
export async function gmailSince(since) {
  const after = Math.floor(since.getTime() / 1000);
  // promos and social never crowd real mail out of the window
  const q = encodeURIComponent(`in:inbox after:${after} -in:chats -category:promotions -category:social`);
  const list = await api(`https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${q}&maxResults=100`);
  const ids = (list.messages || []).map(m => m.id);
  const headers = ['From', 'Subject', 'Date', 'List-Unsubscribe', 'List-Id'].map(h => `metadataHeaders=${h}`).join('&');
  const msgs = await Promise.all(ids.map(id =>
    api(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=metadata&${headers}`).catch(() => null)));
  return msgs.filter(Boolean).map(m => {
    const h = Object.fromEntries((m.payload?.headers || []).map(x => [x.name.toLowerCase(), x.value]));
    const labels = m.labelIds || [];
    return {
      provider: 'gmail',
      id: m.id,
      threadId: m.threadId,
      from: cleanFrom(h.from),
      fromEmail: (h.from || '').match(/<([^>]+)>/)?.[1] || h.from || '',
      subject: h.subject || '(no subject)',
      snippet: decodeSnippet(m.snippet || ''),
      date: new Date(Number(m.internalDate)).toISOString(),
      unread: labels.includes('UNREAD'),
      important: labels.includes('IMPORTANT') || labels.includes('STARRED'),
      bulk: !!(h['list-unsubscribe'] || h['list-id']) || labels.some(l => ['CATEGORY_PROMOTIONS', 'CATEGORY_SOCIAL', 'CATEGORY_FORUMS'].includes(l)),
      updates: labels.includes('CATEGORY_UPDATES'),
      promotion: labels.includes('CATEGORY_PROMOTIONS'),
      social: labels.includes('CATEGORY_SOCIAL') || labels.includes('CATEGORY_FORUMS'),
      link: `https://mail.google.com/mail/u/${encodeURIComponent(google.account() || '0')}/#all/${m.threadId}`,
    };
  });
}

// ---- Calendar ----------------------------------------------------------
export async function gcalToday() { return gcalRange(1); }

/** Events from the start of today through the next `days` days. */
export async function gcalRange(days) {
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const end = new Date(start); end.setDate(end.getDate() + days);
  const p = new URLSearchParams({ timeMin: start.toISOString(), timeMax: end.toISOString(), singleEvents: 'true', orderBy: 'startTime', maxResults: '250' });
  const r = await api(`https://www.googleapis.com/calendar/v3/calendars/primary/events?${p}`);
  return (r.items || []).filter(e => e.status !== 'cancelled').map(e => ({
    provider: 'google',
    id: e.id,
    title: e.summary || '(busy)',
    start: e.start?.dateTime || e.start?.date,
    end: e.end?.dateTime || e.end?.date,
    allDay: !e.start?.dateTime,
    location: e.location || '',
    meet: e.hangoutLink || e.conferenceData?.entryPoints?.find(x => x.entryPointType === 'video')?.uri || '',
    attendees: (e.attendees || []).filter(a => !a.self).map(a => a.displayName || a.email).slice(0, 8),
    description: (e.description || '').replace(/<[^>]+>/g, ' ').slice(0, 300),
    link: e.htmlLink,
  }));
}

// ---- YouTube subscriptions --------------------------------------------
export async function youtubeSubscriptions() {
  const channels = [];
  let pageToken = '';
  for (let i = 0; i < 10; i++) {
    const r = await api(`https://www.googleapis.com/youtube/v3/subscriptions?part=snippet&mine=true&maxResults=50&order=relevance${pageToken ? `&pageToken=${pageToken}` : ''}`);
    for (const s of r.items || []) channels.push({ id: s.snippet.resourceId.channelId, title: s.snippet.title, thumb: s.snippet.thumbnails?.default?.url });
    if (!r.nextPageToken) break;
    pageToken = r.nextPageToken;
  }
  return channels;
}

export async function youtubeVideoDetails(ids) {
  const out = {};
  for (let i = 0; i < ids.length; i += 50) {
    const r = await api(`https://www.googleapis.com/youtube/v3/videos?part=contentDetails,statistics,snippet&id=${ids.slice(i, i + 50).join(',')}`);
    for (const v of r.items || []) {
      out[v.id] = {
        duration: isoDuration(v.contentDetails?.duration),
        views: Number(v.statistics?.viewCount || 0),
        live: v.snippet?.liveBroadcastContent,
        description: (v.snippet?.description || '').slice(0, 300),
      };
    }
  }
  return out;
}

function isoDuration(s = '') {
  const m = s.match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!m) return 0;
  return (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0);
}

function cleanFrom(f = '') {
  return f.replace(/<[^>]+>/, '').replace(/"/g, '').trim() || f;
}

function decodeSnippet(s) {
  return s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}

export function newState() { return crypto.randomBytes(12).toString('hex'); }
