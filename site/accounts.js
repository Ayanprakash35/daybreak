// Signing in to Google and Microsoft from the browser, with the visitor's own client ID.
// The sign-in goes straight between this browser and them; this website has no part in it.
import { tokens } from '../lib/store.js';
import { google } from '../lib/google.js';
import { microsoft } from '../lib/microsoft.js';
import { fetchJSON } from '../lib/http.js';

export const home = () => location.origin + '/';
const b64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
const rand = () => b64(crypto.getRandomValues(new Uint8Array(32)));
const trip = { get() { try { return JSON.parse(sessionStorage.getItem('daybreak-trip')); } catch { return null; } }, set(v) { v ? sessionStorage.setItem('daybreak-trip', JSON.stringify(v)) : sessionStorage.removeItem('daybreak-trip'); } };
const MS = 'https://login.microsoftonline.com/common/oauth2/v2.0', MS_SCOPE = 'offline_access openid email User.Read Mail.Read Calendars.Read';

/** Leaves the page to sign in. `quiet` renews an earlier sign-in without showing anything. */
export async function signIn(who, quiet = false) {
  const t = { who, quiet, state: rand(), verifier: rand() };
  trip.set(t);
  const hint = tokens.get(who)?.email;
  if (who === 'google') {
    const u = new URL(google.authUrl(home(), t.state, hint));
    u.searchParams.set('response_type', 'token'); u.searchParams.delete('access_type');
    u.searchParams.set('prompt', quiet ? 'none' : 'consent');
    location.assign(u);
  } else {
    const challenge = b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t.verifier)));
    location.assign(`${MS}/authorize?${new URLSearchParams({ client_id: process.env.MS_CLIENT_ID, response_type: 'code', redirect_uri: home(), response_mode: 'fragment', scope: MS_SCOPE, state: t.state, code_challenge: challenge, code_challenge_method: 'S256', prompt: quiet ? 'none' : 'select_account', ...(hint ? { login_hint: hint } : {}) })}`);
  }
  return new Promise(() => {}); // the page is on its way out
}

/** Back from signing in? Returns { who, quiet, error } or null. */
export async function finish() {
  const q = new URLSearchParams(location.hash.slice(1)), state = q.get('state');
  if (!state) return null;
  history.replaceState(null, '', '/');
  const t = trip.get(); trip.set(null);
  if (!t || t.state !== state) return { error: 'That sign-in didn’t start here. Try again.' };
  if (q.get('error')) return { ...t, error: (q.get('error_description') || q.get('error')).slice(0, 200) };
  try {
    if (t.who === 'google') {
      const tok = { browser: true, access_token: q.get('access_token'), expires_at: Date.now() + Number(q.get('expires_in')) * 1000 };
      const me = await fetchJSON('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: `Bearer ${tok.access_token}` } }).catch(() => ({}));
      tokens.set('google', { ...tok, email: me.email || '' });
    } else {
      const r = await fetchJSON(`${MS}/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: process.env.MS_CLIENT_ID, grant_type: 'authorization_code', code: q.get('code'), redirect_uri: home(), code_verifier: t.verifier, scope: MS_SCOPE }) });
      const me = await fetchJSON('https://graph.microsoft.com/v1.0/me', { headers: { Authorization: `Bearer ${r.access_token}` } }).catch(() => ({}));
      tokens.set('microsoft', { access_token: r.access_token, refresh_token: r.refresh_token, expires_at: Date.now() + r.expires_in * 1000, at: Date.now(), email: me.mail || me.userPrincipalName || '' });
    }
    return t;
  } catch (e) { return { ...t, error: e.message }; }
}

/** An account whose sign-in has run out. Google's lasts an hour, Microsoft's a day. */
export function expired() {
  const g = tokens.get('google'), m = tokens.get('microsoft');
  if (google.connected() && g.browser && g.expires_at < Date.now() + 120000) return 'google';
  if (microsoft.connected() && m.at && m.at < Date.now() - 23 * 3600e3) return 'microsoft';
  return null;
}
