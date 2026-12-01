// Fallback mail source: read an account's inbox straight from Apple Mail
// (macOS only, no sign-in needed). Used for the school account when the
// Microsoft sign-in isn't set up.
import { execFile } from 'node:child_process';

const SCRIPT = `
function run(argv) {
  const [email, sinceMs, limit] = [argv[0], Number(argv[1]), Number(argv[2])];
  const Mail = Application('Mail');
  const acc = Mail.accounts().find(a => a.emailAddresses().map(e => e.toLowerCase()).includes(email.toLowerCase()));
  if (!acc) return JSON.stringify({ error: 'No Apple Mail account for ' + email });
  let box = null;
  for (const n of ['Inbox', 'INBOX']) { try { const b = acc.mailboxes.byName(n); b.name(); box = b; break; } catch (e) {} }
  if (!box) return JSON.stringify({ error: 'No inbox in Apple Mail for ' + email });
  const msgs = box.messages.whose({ dateReceived: { _greaterThan: new Date(sinceMs) } });
  const n = Math.min(msgs.length, limit);
  const subj = msgs.subject(), from = msgs.sender(), dates = msgs.dateReceived(), read = msgs.readStatus(), flagged = msgs.flaggedStatus(), ids = msgs.id();
  const out = [];
  for (let i = 0; i < n; i++) {
    let snippet = '';
    try { snippet = (msgs[i].content() || '').replace(/\\s+/g, ' ').slice(0, 1500); } catch (e) {}
    out.push({ id: ids[i], subject: subj[i], from: from[i], date: dates[i], read: read[i], flagged: flagged[i], snippet });
  }
  let newest = null;
  try { newest = box.messages[0].dateReceived(); } catch (e) {}
  return JSON.stringify({ items: out, newest });
}`;

function readMail(email, since, limit) {
  return new Promise((resolve, reject) => {
    if (process.platform !== 'darwin') return reject(new Error('Apple Mail is macOS only'));
    execFile('osascript', ['-l', 'JavaScript', '-e', SCRIPT, email, String(since.getTime()), String(limit)],
      { timeout: 60000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
        if (err) return reject(new Error((stderr || err.message).trim().slice(0, 200)));
        let r;
        try { r = JSON.parse(stdout); } catch { return reject(new Error('Unreadable Apple Mail output')); }
        if (r.error) return reject(new Error(r.error));
        const items = r.items.map(m => ({
          provider: 'outlook',
          via: 'Apple Mail',
          id: String(m.id),
          from: (m.from || '').replace(/<[^>]+>/, '').replace(/"/g, '').trim(),
          fromEmail: (m.from || '').match(/<([^>]+)>/)?.[1] || '',
          subject: m.subject || '(no subject)',
          snippet: (m.snippet || '').slice(0, 280),
          body: m.snippet || '',
          date: m.date,
          unread: !m.read,
          important: !!m.flagged,
          bulk: /no-?reply|newsletter|digest|notification/i.test(m.from || ''),
          updates: false,
          link: `message://%3c${encodeURIComponent(String(m.id))}%3e`,
        }));
        const stale = r.newest && (Date.now() - new Date(r.newest).getTime()) > 3 * 86400000;
        resolve({ items, warning: stale ? `Apple Mail hasn't synced since ${new Date(r.newest).toDateString()}` : '' });
      });
  });
}

// ---- keep Mail out of sight ----------------------------------------------------
// Talking to Mail through osascript launches it in front if it isn't running.
// So: if it's already open, just read it. If not, start it hidden in the
// background (no window, no focus change), give it a moment to fetch new mail,
// read, and quit it again.
const sh = (cmd, args, timeout = 20000) => new Promise(res =>
  execFile(cmd, args, { timeout }, (err, stdout) => res({ ok: !err, out: String(stdout || '').trim() })));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const mailRunning = async () => (await sh('pgrep', ['-x', 'Mail'])).ok;

export async function appleMailSince(email, since, limit = 40) {
  if (process.platform !== 'darwin') throw new Error('Apple Mail is macOS only');
  if (await mailRunning()) return readMail(email, since, limit);
  await sh('open', ['-g', '-j', '-a', 'Mail']); // -g: don't bring to front, -j: launch hidden
  try {
    for (let i = 0; i < 20 && !(await mailRunning()); i++) await sleep(500);
    await sleep(3000);
    await sh('osascript', ['-l', 'JavaScript', '-e', "Application('Mail').checkForNewMail()"]);
    await sleep(Number(process.env.DAYBREAK_MAIL_SYNC_MS || 20000)); // let it download what arrived overnight
    return await readMail(email, since, limit);
  } finally {
    await sh('osascript', ['-e', 'tell application "Mail" to quit']);
  }
}
