// The setup page: shown on a first visit, and from "Set up" afterwards.
import { api, details, saveDetails } from './main.js';
import { TOPICS, LOCAL } from './topics.js';
import { AI, models } from './ai-providers.js';
import { home, signIn } from './accounts.js';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const out = (u, t) => `<a href="${u}" target="_blank" rel="noopener">${t}</a>`;

/** Resolves true once saved, false if closed. */
export function openSetup(first, section = '') {
  const d = details(), el = document.createElement('div');
  el.className = 'setup'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'setup-h');
  const part = (id, title, sum, html, open) => `<details ${open || section === id ? 'open' : ''} data-part="${id}"><summary><b>${title}</b><span>${sum}</span></summary><div class="part">${html}</div></details>`;
  const on = id => d.topics.includes(id) ? 'checked' : '';
  const acct = (id, name) => d.accounts[id] ? `<p class="ok">${esc(d.accounts[id])} <button class="ghost small" type="button" data-out="${id}">Sign out</button></p>` : `<button type="button" class="ghost" data-in="${id}">Save and sign in to ${name}</button>`;
  el.innerHTML = `<form autocomplete="off" novalidate>
    <h1 id="setup-h">${first ? 'Morning <em>Brief</em>' : 'Set <em>up</em>'}</h1>
    <p class="intro">${first ? `One page each morning: your to-dos, calendar, weather, news and sport. It’s free, and there’s no account. ${out('/?sample', 'See a sample day')}` : 'Change anything here, then save.'}</p>
    <div class="two"><label>Your name <input name="name" maxlength="40" value="${esc(d.name)}" autocomplete="given-name"></label>
      <label>Your city, or a few <input name="city" maxlength="100" placeholder="Lisbon, Toronto" value="${esc(d.city)}"></label></div>
    <fieldset class="units"><legend>Temperature</legend>${[['celsius', '°C'], ['fahrenheit', '°F']].map(([v, t]) => `<label><input type="radio" name="units" value="${v}" ${d.units === v ? 'checked' : ''}> ${t}</label>`).join('')}</fieldset>
    <fieldset class="topics"><legend>What do you want to read?</legend>${[...TOPICS, { ...LOCAL, title: 'Local news for my city' }].map(t => `<label><input type="checkbox" name="topic" value="${t.id}" ${on(t.id)}><span>${esc(t.title)}</span></label>`).join('')}</fieldset>
    <label>Anything else? One topic or news feed per line <textarea name="own" rows="2" placeholder="Chess&#10;Space = https://example.com/feed">${esc(d.own)}</textarea></label>
    <h2>Extras <small>All optional. Add them now or later.</small></h2>
    ${part('youtube', 'YouTube', d.channels ? `${d.channels.split('\n').length} channels` : 'New videos from channels you choose', `<label>Channels, one per line <textarea name="channels" rows="4" placeholder="@veritasium&#10;https://www.youtube.com/@NASA">${esc(d.channels)}</textarea></label>
      <label class="inline"><input type="checkbox" name="subscriptions" ${d.subscriptions ? 'checked' : ''}> Also use my subscriptions, if I sign in to Google below</label>`)}
    ${part('ai', 'AI editor', d.service ? AI[d.service].name : 'Writes your to-dos, summaries and mail notes', `<p>Uses your own key, and the AI company bills you for what it uses, usually once a day. Your key is sent only to them. If you connect mail, they also receive parts of your emails to summarise.</p>
      <label>Service <select name="service">${Object.entries(AI).map(([k, a]) => `<option value="${k}" ${k === d.service ? 'selected' : ''}>${a.name}</option>`).join('')}</select></label>
      <div class="ai-more"><label>API key <input name="key" type="password" autocomplete="off" spellcheck="false" value="${esc(d.key)}"></label><p class="get"></p>
      <button class="ghost" type="button" data-check>Check key</button> <span class="ai-said" role="status"></span>
      <label>Model <select name="model">${d.model ? `<option selected>${esc(d.model)}</option>` : '<option value="">Check your key first</option>'}</select></label></div>`)}
    ${part('google', 'Gmail, Google Calendar and subscriptions', d.accounts.google || 'Needs about ten minutes, once', `${d.accounts.google ? '' : `<p>Google only lets an app read mail if it’s registered, so you register your own. It’s free and only you use it.</p><ol>
      <li>In ${out('https://console.cloud.google.com/projectcreate', 'Google Cloud')}, create a project.</li>
      <li>Switch on ${out('https://console.cloud.google.com/apis/library/gmail.googleapis.com', 'Gmail')}, ${out('https://console.cloud.google.com/apis/library/calendar-json.googleapis.com', 'Calendar')} and ${out('https://console.cloud.google.com/apis/library/youtube.googleapis.com', 'YouTube Data')}.</li>
      <li>Open ${out('https://console.cloud.google.com/auth/overview', 'Google Auth Platform')}, choose External, and add your own address under Audience, Test users.</li>
      <li>Under Clients, create a Web application. Add <code>${esc(location.origin)}</code> as a JavaScript origin and <code>${esc(home())}</code> as a redirect URI.</li>
      <li>Copy the client ID here. You don’t need the client secret.</li></ol>`}
      <label>Google client ID <input name="google" spellcheck="false" placeholder="….apps.googleusercontent.com" value="${esc(d.google)}"></label>${acct('google', 'Google')}<p class="fine">Read-only. Google’s sign-in lasts an hour, so Daybreak renews it when it writes a new edition.</p>`)}
    ${part('microsoft', 'Outlook mail and calendar', d.accounts.microsoft || 'Needs about five minutes, once', `${d.accounts.microsoft ? '' : `<ol><li>In ${out('https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade', 'Microsoft Entra')}, choose New registration.</li>
      <li>Allow accounts in any organisation and personal accounts.</li><li>For the redirect, choose Single-page application and enter <code>${esc(home())}</code>.</li><li>Copy the Application (client) ID here.</li></ol>`}
      <label>Microsoft client ID <input name="microsoft" spellcheck="false" value="${esc(d.microsoft)}"></label>${acct('microsoft', 'Microsoft')}<p class="fine">Read-only. Some schools and companies block this.</p>`)}
    ${part('school', 'Schoolwork', d.school ? 'On' : 'Off', `<label class="inline"><input type="checkbox" name="school" ${d.school ? 'checked' : ''}> Show a list for assignments, tests and due dates</label>`)}
    <p class="privacy">Your details, keys and to-dos are saved in this browser, not on this website. Anyone who can use this browser can open them, so skip the extras on a shared computer. The website fetches news for you and doesn’t keep it. ${out('https://github.com/Ayanprakash35/daybreak', 'Read the code')}</p>
    <div class="bar"><p class="said" role="alert"></p>${first ? '' : '<button class="ghost" type="button" data-close>Close</button>'}<button type="submit">${first ? 'Make my first edition' : 'Save'}</button></div></form>`;
  const f = el.querySelector('form'), $ = s => el.querySelector(s), said = t => { $('.said').textContent = t; };
  const read = () => ({ name: f.elements.name.value, city: f.city.value, units: f.units.value, topics: [...f.querySelectorAll('[name=topic]:checked')].map(x => x.value), own: f.own.value, channels: f.channels.value, subscriptions: f.subscriptions.checked, service: f.service.value, key: f.key.value.trim(), model: f.model.value, google: f.google.value, microsoft: f.microsoft.value, school: f.school.checked });
  const service = () => { const a = AI[f.service.value]; $('.ai-more').hidden = !f.service.value; $('.get').innerHTML = a.keys ? `Get one from ${out(a.keys, a.name)}.` : ''; };
  service();
  return new Promise(done => {
    const before = document.activeElement;
    const close = v => { el.remove(); document.body.classList.remove('locked'); removeEventListener('keydown', onKey); before?.focus?.(); done(v); };
    const onKey = e => { if (e.key === 'Escape' && !first) close(false); };
    const save = async () => { said('Saving…'); const b = [...f.querySelectorAll('.bar button, [data-in]')]; b.forEach(x => { x.disabled = true; }); try { await saveDetails(read()); return true; } catch (e) { said(e.message); return false; } finally { b.forEach(x => { x.disabled = false; }); } };
    f.service.onchange = () => { f.key.value = ''; f.model.innerHTML = '<option value="">Check your key first</option>'; $('.ai-said').textContent = ''; service(); };
    f.onsubmit = async e => { e.preventDefault(); if (await save()) close(true); };
    el.onclick = async e => {
      const b = e.target.closest('button'); if (!b) return;
      if ('close' in b.dataset) close(false);
      if ('check' in b.dataset) {
        if (!f.key.value.trim()) { $('.ai-said').textContent = 'Paste your key first.'; return f.key.focus(); }
        b.disabled = true; $('.ai-said').textContent = 'Checking…';
        try { const had = f.model.value, list = await models(f.service.value, f.key.value.trim()); f.model.innerHTML = `<option value="">Choose a model</option>${list.map(m => `<option ${m === had ? 'selected' : ''}>${esc(m)}</option>`).join('')}`; $('.ai-said').textContent = 'That key works.'; }
        catch (err) { $('.ai-said').textContent = err.message; }
        b.disabled = false;
      }
      if (b.dataset.in) {
        if (!f[b.dataset.in].value.trim()) { said('Paste the client ID first.'); return f[b.dataset.in].focus(); }
        if (await save()) signIn(b.dataset.in);
      }
      if (b.dataset.out) { await api(`/api/disconnect/${b.dataset.out}`, { method: 'POST' }); b.closest('.ok').textContent = 'Signed out'; }
    };
    addEventListener('keydown', onKey);
    document.body.classList.add('locked'); document.body.append(el);
    (section ? $(`[data-part="${section}"] summary`) : first ? null : f.elements.name)?.focus();
    if (section) $(`[data-part="${section}"]`).scrollIntoView({ block: 'center' });
  });
}
