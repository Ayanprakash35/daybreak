import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA } from './config.js';

function file(name) { return path.join(DATA, name); }

export function readJSON(name, fallback) {
  try { return JSON.parse(fs.readFileSync(file(name), 'utf8')); } catch { return fallback; }
}

export function writeJSON(name, value, { secret = false } = {}) {
  const p = file(name);
  fs.writeFileSync(p + '.tmp', JSON.stringify(value, null, 2), { mode: secret ? 0o600 : 0o644 });
  fs.renameSync(p + '.tmp', p);
}

// ---- OAuth tokens -------------------------------------------------------
export const tokens = {
  get(provider) { return readJSON('tokens.json', {})[provider] || null; },
  set(provider, value) {
    const all = readJSON('tokens.json', {});
    if (value) all[provider] = value; else delete all[provider];
    writeJSON('tokens.json', all, { secret: true });
  },
};

// ---- Run state ------------------------------------------------------------
export const state = {
  get() { return readJSON('state.json', { edition: 0, lastBriefAt: null }); },
  set(patch) { writeJSON('state.json', { ...state.get(), ...patch }); },
};

// ---- Checklist ------------------------------------------------------------
export function localDate(d = new Date()) {
  return d.toLocaleDateString('en-CA'); // YYYY-MM-DD in local time
}

const KEEP_DAYS = 7;

function daysBetween(a, b) {
  return Math.round((new Date(b) - new Date(a)) / 86400000);
}

export const tasks = {
  all() { return readJSON('tasks.json', []); },
  save(list) { writeJSON('tasks.json', list); },

  /** What the page shows: open items, plus anything ticked off today. */
  visible() {
    const today = localDate();
    return tasks.all()
      .filter(t => !t.dismissed)
      .filter(t => !t.done || (t.doneAt && localDate(new Date(t.doneAt)) === today))
      .map(t => ({ ...t, carriedDays: t.done ? 0 : Math.max(0, daysBetween(t.created, today)) }))
      .sort((a, b) => (a.done - b.done) || (rank(a.priority) - rank(b.priority)) || (a.order ?? 0) - (b.order ?? 0));
  },

  add(item) {
    const list = tasks.all();
    const t = {
      id: item.id || crypto.randomUUID().slice(0, 8),
      text: item.text,
      detail: item.detail || '',
      source: item.source || 'you',
      link: item.link || '',
      priority: item.priority || 'normal',
      created: localDate(),
      done: false,
      doneAt: null,
      order: list.length,
    };
    list.push(t);
    tasks.save(list);
    return t;
  },

  update(id, patch) {
    const list = tasks.all();
    const t = list.find(x => x.id === id);
    if (!t) return null;
    Object.assign(t, patch);
    if ('done' in patch) t.doneAt = patch.done ? new Date().toISOString() : null;
    tasks.save(list);
    return t;
  },

  remove(id) {
    tasks.save(tasks.all().map(t => (t.id === id ? { ...t, dismissed: true } : t)));
  },

  /** Merge freshly generated to-dos. Same text+source = same item, so re-runs don't duplicate. */
  mergeGenerated(items) {
    const list = tasks.all();
    const today = localDate();
    // drop stale generated items nobody touched
    const kept = list.filter(t => t.source === 'you' || t.done || daysBetween(t.created, today) <= KEEP_DAYS);
    let order = kept.length;
    for (const it of items) {
      const id = 'g' + crypto.createHash('sha1').update((it.source || '') + '|' + it.text.toLowerCase()).digest('hex').slice(0, 10);
      const existing = kept.find(t => t.id === id);
      if (existing) {
        Object.assign(existing, { detail: it.detail || existing.detail, link: it.link || existing.link, priority: it.priority || existing.priority });
      } else {
        kept.push({ id, text: it.text, detail: it.detail || '', source: it.source || 'other', link: it.link || '',
          priority: it.priority || 'normal', created: today, done: false, doneAt: null, order: order++ });
      }
    }
    tasks.save(kept);
  },
};

function rank(p) { return p === 'high' ? 0 : p === 'low' ? 2 : 1; }

// ---- School work (LMS items + your own IAs, EEs, tests...) ---------------
export const school = {
  get() { return readJSON('school.json', { manual: [], lmsDone: [], lms: [], lmsAt: null, lmsError: '' }); },
  save(s) { writeJSON('school.json', s); },

  list() {
    const s = school.get();
    const today = localDate();
    const lms = (s.lms || []).map(i => ({ ...i, origin: 'lms', done: s.lmsDone.includes(i.id) }));
    const manual = (s.manual || []).filter(i => !i.dismissed).map(i => ({ ...i, origin: 'you' }));
    return [...manual, ...lms]
      .filter(i => !i.done || (i.doneAt && localDate(new Date(i.doneAt)) === today))
      .sort((a, b) => (a.done - b.done) || String(a.due || '9999').localeCompare(String(b.due || '9999')));
  },

  add(item) {
    const s = school.get();
    const it = {
      id: 'm' + crypto.randomUUID().slice(0, 8),
      title: String(item.title || '').slice(0, 200),
      subject: String(item.subject || '').slice(0, 80),
      kind: String(item.kind || 'Task').slice(0, 30),
      due: item.due || null,
      notes: String(item.notes || '').slice(0, 500),
      done: false, doneAt: null, created: localDate(),
    };
    s.manual.push(it);
    school.save(s);
    return it;
  },

  update(id, patch) {
    const s = school.get();
    if (id.startsWith('m')) {
      const it = s.manual.find(x => x.id === id);
      if (!it) return null;
      for (const k of ['title', 'subject', 'kind', 'due', 'notes', 'done']) if (k in patch) it[k] = patch[k];
      if ('done' in patch) it.doneAt = patch.done ? new Date().toISOString() : null;
    } else {
      s.lmsDone = s.lmsDone.filter(x => x !== id);
      if (patch.done) s.lmsDone.push(id);
    }
    school.save(s);
    return true;
  },

  remove(id) {
    const s = school.get();
    s.manual = s.manual.map(i => (i.id === id ? { ...i, dismissed: true } : i));
    school.save(s);
  },

  setLms(items, error = '') {
    const s = school.get();
    if (items) { s.lms = items; s.lmsAt = new Date().toISOString(); }
    s.lmsError = error;
    school.save(s);
  },
};
