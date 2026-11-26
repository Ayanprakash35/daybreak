// Outlook mail + calendar via Microsoft Graph. Works for personal (outlook.com /
// hotmail) and work/school accounts. Uses PKCE so no client secret is required.
import crypto from 'node:crypto';
import { env } from './config.js';
import { tokens } from './store.js';
import { fetchJSON } from './http.js';

const AUTH = 'https://login.microsoftonline.com/common/oauth2/v2.0';
const SCOPES = 'offline_access openid email User.Read Mail.Read Calendars.Read';
const verifiers = new Map();

export const microsoft = {
  configured: () => !!env.msId,
  connected: () => !!tokens.get('microsoft')?.refresh_token,
  account: () => tokens.get('microsoft')?.email || '',

  authUrl(redirectUri, stateParam, hint = '') {
    const verifier = crypto.randomBytes(32).toString('base64url');
    verifiers.set(stateParam, verifier);
    const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
    const p = new URLSearchParams({
      client_id: env.msId, response_type: 'code', redirect_uri: redirectUri, response_mode: 'query',
      scope: SCOPES, state: stateParam, code_challenge: challenge, code_challenge_method: 'S256', prompt: 'select_account',
      ...(hint ? { login_hint: hint } : {}),
    });
    return `${AUTH}/authorize?${p}`;
  },

  async exchange(code, redirectUri, stateParam) {
    const body = new URLSearchParams({
      client_id: env.msId, grant_type: 'authorization_code', code, redirect_uri: redirectUri,
      code_verifier: verifiers.get(stateParam) || '', scope: SCOPES,
    });
    if (env.msSecret) body.set('client_secret', env.msSecret);
    verifiers.delete(stateParam);
    const t = await fetchJSON(`${AUTH}/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
    let email = '';
    try { const me = await fetchJSON('https://graph.microsoft.com/v1.0/me', { headers: { Authorization: `Bearer ${t.access_token}` } }); email = me.mail || me.userPrincipalName; } catch {}
    tokens.set('microsoft', { access_token: t.access_token, refresh_token: t.refresh_token, expires_at: Date.now() + t.expires_in * 1000, email });
  },

  disconnect() { tokens.set('microsoft', null); },
};

async function accessToken() {
  const t = tokens.get('microsoft');
  if (!t?.refresh_token) throw new Error('Outlook not connected');
  if (t.access_token && t.expires_at > Date.now() + 60000) return t.access_token;
  const body = new URLSearchParams({ client_id: env.msId, grant_type: 'refresh_token', refresh_token: t.refresh_token, scope: SCOPES });
  if (env.msSecret) body.set('client_secret', env.msSecret);
  const r = await fetchJSON(`${AUTH}/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body })
    .catch(e => { if (/invalid_grant/i.test(e.message)) throw new Error('Outlook sign-in expired — reconnect Outlook'); throw e; });
  tokens.set('microsoft', { ...t, access_token: r.access_token, refresh_token: r.refresh_token || t.refresh_token, expires_at: Date.now() + r.expires_in * 1000 });
  return r.access_token;
}

async function graph(pathAndQuery, extraHeaders = {}) {
  return fetchJSON(`https://graph.microsoft.com/v1.0${pathAndQuery}`, { headers: { Authorization: `Bearer ${await accessToken()}`, ...extraHeaders } });
}

export async function outlookSince(since) {
  const p = new URLSearchParams({
    $filter: `receivedDateTime ge ${since.toISOString()}`,
    $select: 'id,subject,from,bodyPreview,receivedDateTime,webLink,isRead,importance,inferenceClassification,flag',
    $orderby: 'receivedDateTime desc',
    $top: '60',
  });
  const r = await graph(`/me/mailFolders/inbox/messages?${p}`);
  return (r.value || []).map(m => ({
    provider: 'outlook',
    id: m.id,
    from: m.from?.emailAddress?.name || m.from?.emailAddress?.address || '',
    fromEmail: m.from?.emailAddress?.address || '',
    subject: m.subject || '(no subject)',
    snippet: (m.bodyPreview || '').slice(0, 300),
    date: m.receivedDateTime,
    unread: !m.isRead,
    important: m.importance === 'high' || m.flag?.flagStatus === 'flagged',
    bulk: m.inferenceClassification === 'other',
    updates: false,
    link: m.webLink,
  }));
}

export async function outlookCalendarToday() {
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const end = new Date(start); end.setDate(end.getDate() + 1);
  const p = new URLSearchParams({
    startDateTime: start.toISOString(), endDateTime: end.toISOString(),
    $select: 'id,subject,start,end,isAllDay,location,onlineMeeting,webLink,attendees,bodyPreview,isCancelled',
    $orderby: 'start/dateTime', $top: '30',
  });
  const r = await graph(`/me/calendarView?${p}`, { Prefer: `outlook.timezone="UTC"` });
  return (r.value || []).filter(e => !e.isCancelled).map(e => ({
    provider: 'outlook',
    id: e.id,
    title: e.subject || '(busy)',
    start: e.isAllDay ? e.start.dateTime.slice(0, 10) : e.start.dateTime + 'Z',
    end: e.isAllDay ? e.end.dateTime.slice(0, 10) : e.end.dateTime + 'Z',
    allDay: e.isAllDay,
    location: e.location?.displayName || '',
    meet: e.onlineMeeting?.joinUrl || '',
    attendees: (e.attendees || []).map(a => a.emailAddress?.name || a.emailAddress?.address).slice(0, 8),
    description: (e.bodyPreview || '').slice(0, 300),
    link: e.webLink,
  }));
}
