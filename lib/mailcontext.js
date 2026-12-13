// Gives the editor the context a person would look up before acting on an email:
// the whole message, whether you already replied, related mail anywhere in the
// mailbox (Sent included), what attachments actually contain, and what you
// promised people recently. All Gmail API calls — no AI is used here.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { google, gmailApi as rawGmailApi } from './google.js';

// Gmail allows ~15k quota units per user per minute; keep to 4 requests at a time,
// cache every response for the run, and back off once on a rate-limit error.
let active = 0; const waiting = [];
const cache = new Map();
async function gmailApi(p) {
  if (cache.has(p)) return cache.get(p);
  while (active >= 4) await new Promise(r => waiting.push(r));
  active++;
  try {
    const run = () => rawGmailApi(p);
    let r;
    try { r = await run(); }
    catch (e) { if (e.status === 429 || /quota|rate/i.test(e.message)) { await new Promise(t => setTimeout(t, 15000)); r = await run(); } else throw e; }
    cache.set(p, r);
    return r;
  } finally { active--; waiting.shift()?.(); }
}

const BODY_CHARS = 1200;
const ATTACH_CHARS = 900;
const MAX_CANDIDATES = 10;
const STOP = new Set('the and for with from your you this that have will about please re fw fwd reg update reminder regarding dear team hello hi new your our are was were has had into onto over under what when where which who how all any can could would should just more most some such than then them they their there these those very also only into out off per via day days week weeks today tomorrow monday tuesday wednesday thursday friday saturday sunday'.split(' '));
const COMMON_CAPS = new Set(['I', 'AM', 'PM', 'OK', 'FW', 'FWD', 'RE', 'USA', 'UK', 'IST', 'UTC', 'GMT', 'PS', 'CC', 'BCC', 'ID', 'FAQ', 'PDF', 'URL', 'IT', 'TV', 'A', 'AN', 'NO', 'DM', 'ETA', 'FYI', 'ASAP', 'LINK', 'HTTP', 'HTTPS', 'WWW', 'COM']);

const b64 = s => Buffer.from(String(s || '').replace(/-/g, '+').replace(/_/g, '/'), 'base64');
const clean = t => String(t || '').replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();

function htmlToText(h) {
  return clean(String(h)
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|tr|h\d)>/gi, '\n').replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;|&rsquo;/g, "'").replace(/&quot;|&ldquo;|&rdquo;/g, '"'));
}

/** Drop quoted history ("On … wrote:", "> …") so only the new part of a message counts. */
function stripQuoted(t) {
  const lines = String(t).split('\n');
  const out = [];
  for (const l of lines) {
    if (/^On .{6,120}wrote:\s*$/.test(l.trim()) || /^-{2,}\s*Original Message/i.test(l) || /^From: .+/.test(l.trim()) && out.length > 3) break;
    if (/^>/.test(l.trim())) continue;
    out.push(l);
  }
  return clean(out.join('\n'));
}

function walkParts(p, acc) {
  if (!p) return acc;
  if (p.filename && p.body?.attachmentId) acc.attachments.push({ filename: p.filename, mimeType: p.mimeType, size: p.body.size, id: p.body.attachmentId });
  else if (p.mimeType === 'text/plain' && p.body?.data && !acc.plain) acc.plain = b64(p.body.data).toString('utf8');
  else if (p.mimeType === 'text/html' && p.body?.data && !acc.html) acc.html = b64(p.body.data).toString('utf8');
  for (const c of p.parts || []) walkParts(c, acc);
  return acc;
}

const header = (m, name) => (m.payload?.headers || []).find(h => h.name.toLowerCase() === name)?.value || '';
const addr = s => (String(s || '').match(/<([^>]+)>/)?.[1] || String(s || '')).toLowerCase().trim();
const nameOf = s => String(s || '').replace(/<[^>]+>/, '').replace(/"/g, '').trim() || addr(s);

async function fullMessage(id) {
  const m = await gmailApi(`/messages/${id}?format=full`);
  const parts = walkParts(m.payload, { plain: '', html: '', attachments: [] });
  const body = stripQuoted(parts.plain ? clean(parts.plain) : htmlToText(parts.html || m.snippet || ''));
  return {
    id: m.id, threadId: m.threadId, date: new Date(Number(m.internalDate)).toISOString(),
    from: header(m, 'from'), to: header(m, 'to'), cc: header(m, 'cc'), subject: header(m, 'subject'),
    body, attachments: parts.attachments, labels: m.labelIds || [],
    listMail: !!(header(m, 'list-unsubscribe') || header(m, 'list-id')) || (m.labelIds || []).some(l => /CATEGORY_(PROMOTIONS|SOCIAL|FORUMS)/.test(l)),
  };
}

async function threadInfo(threadId, me) {
  const t = await gmailApi(`/threads/${threadId}?format=metadata&metadataHeaders=From&metadataHeaders=Date`);
  const msgs = (t.messages || []).map(m => ({ from: addr(header(m, 'from')), at: new Date(Number(m.internalDate)).toISOString() }));
  const last = msgs.at(-1);
  return { messages: msgs.length, youReplied: msgs.some(x => x.from === me), lastFromYou: !!last && last.from === me, lastAt: last?.at };
}

async function search(q, max = 5) {
  const r = await gmailApi(`/messages?q=${encodeURIComponent(q)}&maxResults=${max}`);
  return (r.messages || []).map(x => x.id);
}

// ---- attachments -----------------------------------------------------------
const run = (cmd, args) => new Promise(res => execFile(cmd, args, { timeout: 20000, maxBuffer: 16 * 1024 * 1024 }, (e, out) => res(e ? '' : String(out))));

function xmlText(x) { return String(x).replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'"); }

/** First sheet of an .xlsx as tab-separated rows (macOS `unzip`, no extra packages). */
async function xlsxText(file) {
  const shared = await run('unzip', ['-p', file, 'xl/sharedStrings.xml']);
  const strings = [...shared.matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => xmlText(m[1]));
  const sheet = await run('unzip', ['-p', file, 'xl/worksheets/sheet1.xml']);
  const rows = [...sheet.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].map(r =>
    [...r[1].matchAll(/<c([^>]*)>(?:<f>[\s\S]*?<\/f>)?(?:<v>([\s\S]*?)<\/v>|<is>([\s\S]*?)<\/is>)?<\/c>/g)].map(c => {
      if (/t="s"/.test(c[1])) return strings[Number(c[2])] ?? '';
      return xmlText(c[2] ?? c[3] ?? '');
    }).filter(v => v !== '').join('\t')).filter(Boolean);
  return rows.join('\n');
}

const READABLE = /\.(xlsx|csv|tsv|txt|md|docx|doc|rtf|html?|pdf|pptx)$/i;

/** PDF text through macOS PDFKit (JavaScript for Automation) — no extra installs. */
async function pdfText(file) {
  const js = `ObjC.import('PDFKit'); function run(a){ const d = $.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(a[0])); return d.isNil() ? '' : ObjC.unwrap(d.string); }`;
  return run('osascript', ['-l', 'JavaScript', '-e', js, file]);
}

/** Slide text from a .pptx. */
async function pptxText(file) {
  const list = await run('unzip', ['-Z1', file]);
  const slides = list.split('\n').filter(f => /^ppt\/slides\/slide\d+\.xml$/.test(f)).sort((a, b) => Number(a.match(/\d+/)) - Number(b.match(/\d+/))).slice(0, 15);
  const out = [];
  for (const s of slides) out.push(xmlText((await run('unzip', ['-p', file, s])).replace(/<\/a:p>/g, '\n')).replace(/[ \t]+/g, ' ').trim());
  return out.filter(Boolean).map((t, i) => `[slide ${i + 1}] ${t}`).join('\n');
}

async function attachmentText(messageId, att) {
  if (!READABLE.test(att.filename) || att.size > 4 * 1024 * 1024) return '';
  const r = await gmailApi(`/messages/${messageId}/attachments/${att.id}`);
  const buf = b64(r.data);
  const ext = att.filename.split('.').pop().toLowerCase();
  if (['csv', 'tsv', 'txt', 'md'].includes(ext)) return clean(buf.toString('utf8')).slice(0, ATTACH_CHARS);
  if (process.platform === 'web') return ''; // the rest needs macOS tools
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'daybreak-att-'));
  const file = path.join(dir, `a.${ext}`);
  try {
    fs.writeFileSync(file, buf);
    let text = '';
    if (ext === 'xlsx') text = await xlsxText(file);
    else if (ext === 'pdf') text = await pdfText(file);
    else if (ext === 'pptx') text = await pptxText(file);
    else text = await run('textutil', ['-convert', 'txt', '-stdout', file]); // docx, doc, rtf, html
    return clean(text).slice(0, ATTACH_CHARS);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

// ---- finding related mail ------------------------------------------------------
const SHORT_WORDS = new Set('WHAT HAS THE YOU NOW NEW ALL OUR ARE FOR AND NOT GET OFF YES WHO WHY HOW CAN WILL ITS ONE TWO DAY HER HIS THEY THIS THAT WITH FROM YOUR HAVE BEEN JUST ONLY ALSO MORE SOME DONE SENT HERE OPEN FREE SALE NEXT LAST BEST GOOD HELP INFO NOTE READ VIEW MAIL TEAM DEAR'.split(' '));
const PUBLIC_MAIL = /(^|\.)(gmail|googlemail|yahoo|outlook|hotmail|live|icloud|me|proton|protonmail)\.(com|in|co\.uk)$/i;
const AUTOMATED = /(no-?reply|do-?not-?reply|notifications?|alerts?|mailer|updates?|news(letter)?|digest|info|hello|support|accounts?|security|billing|receipts?)@/i;
const AUTOMATED_DOMAINS = /(^|\.)(github\.com|google\.com|discord\.com|linkedin\.com|famapp\.in|medium\.com|spotify\.com|apple\.com|amazon\.(in|com)|paytm\.com|swiggy\.in|zomato\.com)$/i;

const domainOf = e => String(e || '').split('@')[1]?.toLowerCase() || '';
export function isAutomated(fromEmail) {
  const e = String(fromEmail || '').toLowerCase();
  return AUTOMATED.test(e) || AUTOMATED_DOMAINS.test(domainOf(e));
}

/** Real acronyms (BOM, JMT, IoT, PCB) and distinctive subject words. */
export function keywordsFor(subject, body) {
  const text = `${subject}\n${String(body).slice(0, 2000)}`;
  const acr = (text.match(/\b(?:[A-Z]{2,4}|[A-Z][a-z]?[A-Z]{1,3})s?\b/g) || [])
    .map(w => w.replace(/s$/, ''))
    .filter(w => w.length >= 2 && w.length <= 4 && !COMMON_CAPS.has(w.toUpperCase()) && !SHORT_WORDS.has(w.toUpperCase()));
  const counts = acr.reduce((m, w) => m.set(w.toUpperCase(), (m.get(w.toUpperCase()) || 0) + 1), new Map());
  const acronyms = [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a)).slice(0, 2);
  const subj = String(subject).replace(/^((re|fw|fwd)\s*:\s*)+/gi, '').replace(/\b(recap|reminder|update|reg|regarding|important|urgent)\b/gi, '');
  const words = subj.split(/[^A-Za-z0-9-]+/).filter(w => w.length > 3 && /^[A-Z]/.test(w) && !STOP.has(w.toLowerCase()) && !/^\d/.test(w)).slice(0, 2);
  return { acronyms, words };
}

async function relatedMail(m, body, me, days) {
  const { acronyms, words } = keywordsFor(m.subject, body);
  const dom = domainOf(m.fromEmail);
  const base = `in:anywhere newer_than:${days}d -in:spam -in:trash -category:promotions -category:social`;
  const queries = [
    ...acronyms.map(a => `${base} ${a}`),
    words.length ? `${base} ${words.map(w => `"${w}"`).join(' ')}` : '',
    dom && !PUBLIC_MAIL.test(dom) ? `${base} (from:${dom} OR to:${dom})` : '',
  ].filter(Boolean).slice(0, 3);
  const ids = [...new Set((await Promise.all(queries.map(q => search(q, 5).catch(() => [])))).flat())];
  const found = (await Promise.all(ids.map(id => fullMessage(id).catch(() => null)))).filter(Boolean)
    .filter(r => r.id !== m.id && r.threadId !== m.threadId)
    .map(r => ({ r, fromYou: addr(r.from) === me, sameOrg: dom && (domainOf(addr(r.from)) === dom || r.to.toLowerCase().includes(dom)) }))
    .filter(x => x.fromYou || x.sameOrg || !x.r.listMail); // never newsletters
  found.sort((a, b) => (b.fromYou - a.fromYou) || ((b.r.attachments.length > 0) - (a.r.attachments.length > 0)) || (b.sameOrg - a.sameOrg) || b.r.date.localeCompare(a.r.date));
  return { terms: [...acronyms, ...words, ...(dom && !PUBLIC_MAIL.test(dom) ? [dom] : [])], found: found.slice(0, 4).map(x => x.r) };
}

/**
 * Enrich the most relevant new mail with context. `mails` are the edition's
 * mail items (Gmail and school). Returns { byRef, sent }.
 */
/** Domains you've written to in the last 90 days: list mail from these is worth reading. */
async function correspondentDomains(me) {
  const ids = await search('in:sent newer_than:90d', 100).catch(() => []);
  const out = new Set();
  await Promise.all(ids.slice(0, 60).map(async id => {
    const m = await gmailApi(`/messages/${id}?format=metadata&metadataHeaders=To&metadataHeaders=Cc`).catch(() => null);
    for (const a of [header(m || {}, 'to'), header(m || {}, 'cc')].join(',').split(',')) {
      const d = domainOf(addr(a));
      if (d && !PUBLIC_MAIL.test(d) && addr(a) !== me) out.add(d);
    }
  }));
  return out;
}

export async function buildMailContext(mails, { days = 60 } = {}) {
  cache.clear();
  if (!google.connected()) return { byRef: {}, sent: [], openLoops: [], newsletterRefs: [] };
  const me = (google.account() || '').toLowerCase();
  const known = await correspondentDomains(me);
  const fromKnown = m => known.has(domainOf(m.fromEmail));
  // a newsletter: list mail from an organisation you've never written to
  const newsletterRefs = mails.filter(m => m.provider === 'gmail' && m.bulk && !fromKnown(m)).map(m => m.ref);
  const candidates = mails.filter(m => !m.promotion && !m.social && !newsletterRefs.includes(m.ref))
    .sort((a, b) => isAutomated(a.fromEmail) - isAutomated(b.fromEmail) || (fromKnown(b) - fromKnown(a)))
    .slice(0, MAX_CANDIDATES);
  const seenRelated = new Set();
  const attachCache = new Map();
  const byRef = {};

  const readAttachments = async (msg) => {
    const out = [];
    for (const a of msg.attachments.slice(0, 3)) {
      const key = `${a.filename}|${a.size}`;
      if (!attachCache.has(key)) attachCache.set(key, await attachmentText(msg.id, a).catch(() => ''));
      out.push({ name: a.filename, text: attachCache.get(key) || undefined });
    }
    return out;
  };

  await Promise.all(candidates.map(async m => {
    try {
      const ctx = {};
      let subject = m.subject, body = m.snippet || '';
      if (m.provider === 'gmail') {
        const full = await fullMessage(m.id);
        body = full.body;
        const toMe = [full.to, full.cc].join(',').toLowerCase();
        ctx.body = body.slice(0, BODY_CHARS);
        ctx.to = nameOf(full.to.split(',')[0]) + (full.to.split(',').length > 1 ? ` +${full.to.split(',').length - 1}` : '');
        ctx.addressedToYouDirectly = full.to.toLowerCase().includes(me);
        ctx.ccOnly = !ctx.addressedToYouDirectly && toMe.includes(me);
        ctx.thread = await threadInfo(full.threadId, me).catch(() => null);
        if (full.attachments.length) ctx.attachments = await readAttachments(full);
        seenRelated.add(full.threadId);
      } else {
        ctx.body = String(m.body || m.snippet || '').slice(0, BODY_CHARS);
      }
      // related mail anywhere in the mailbox (including what you sent) — not for automated notices
      if (!isAutomated(m.fromEmail)) {
        const { terms, found } = await relatedMail(m, body, me, days);
        ctx.searchedFor = terms;
        const related = [];
        for (const r of found) {
          related.push({
            at: r.date.slice(0, 10), from: addr(r.from) === me ? 'you' : nameOf(r.from), to: nameOf(r.to.split(',')[0]),
            subject: r.subject, gist: r.body.slice(0, 260),
            ...(r.attachments.length ? { attachments: await readAttachments(r) } : {}),
          });
        }
        if (related.length) ctx.related = related;
      } else ctx.automated = true;
      byRef[m.ref] = ctx;
    } catch (e) {
      console.error('[mail-context]', m.subject, e.message);
    }
  }));

  // what you sent recently — promises and follow-ups the editor can hold you to
  let sent = [];
  try {
    const ids = await search('in:sent newer_than:21d', 12);
    sent = (await Promise.all(ids.map(id => fullMessage(id).catch(() => null)))).filter(Boolean).map(s => ({
      at: s.date.slice(0, 10), to: nameOf(s.to.split(',')[0]), subject: s.subject, said: s.body.slice(0, 280),
      ...(s.attachments.length ? { attachments: s.attachments.map(a => a.filename) } : {}),
    }));
  } catch (e) { console.error('[mail-context] sent', e.message); }

  // open loops: important/personal mail from the last 10 days that isn't new today,
  // so things promised earlier ("approval on Monday/Tuesday") can be followed up
  let openLoops = [];
  try {
    const newIds = new Set(mails.map(m => m.id));
    const ids = (await search('in:inbox newer_than:10d (is:important OR category:personal) -category:promotions -category:social', 25)).filter(id => !newIds.has(id));
    const msgs = (await Promise.all(ids.map(id => fullMessage(id).catch(() => null)))).filter(Boolean)
      .filter(r => !r.listMail || known.has(domainOf(addr(r.from))))
      .filter(r => !isAutomated(addr(r.from)))
      .slice(0, 6);
    openLoops = await Promise.all(msgs.map(async r => {
      const item = { at: r.date.slice(0, 10), from: addr(r.from) === me ? 'you' : nameOf(r.from), subject: r.subject, gist: r.body.slice(0, 600) };
      const t = await threadInfo(r.threadId, me).catch(() => null);
      if (t) item.youReplied = t.youReplied;
      const rel = await relatedMail({ id: r.id, threadId: r.threadId, subject: r.subject, fromEmail: addr(r.from) }, r.body, me, days).catch(() => ({ found: [] }));
      const related = [];
      for (const x of rel.found.slice(0, 3)) related.push({ at: x.date.slice(0, 10), from: addr(x.from) === me ? 'you' : nameOf(x.from), to: nameOf(x.to.split(',')[0]), subject: x.subject, ...(x.attachments.length ? { attachments: await readAttachments(x) } : {}) });
      if (related.length) item.related = related;
      return item;
    }));
  } catch (e) { console.error('[mail-context] open loops', e.message); }

  return { byRef, sent, openLoops, newsletterRefs };
}
