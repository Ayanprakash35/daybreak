// Mail you never want in the brief. Matching mail is dropped before the AI
// sees it, so it can't turn into to-dos or recaps either.
//
// config.json → mail:
//   ignoreSenders  — addresses or domains ("discord.com", "alerts@hdfcbank.net")
//   ignoreNames    — words in the sender's name ("Discord", "Bank")
//   ignoreSubjects — phrases in the subject line ("OTP", "account statement")

export const DEFAULT_MAIL_RULES = {
  ignoreSenders: [
    'discord.com', 'discordapp.com',
    'hdfcbank.net', 'hdfcbank.com', 'icicibank.com', 'sbi.co.in', 'onlinesbi.com', 'axisbank.com',
    'kotak.com', 'kotakbank.com', 'yesbank.in', 'idfcfirstbank.com', 'indusind.com', 'bankofbaroda.com',
    'pnb.co.in', 'canarabank.com', 'aubank.in', 'federalbank.co.in', 'paytmbank.com',
  ],
  ignoreNames: ['discord', 'bank'],
  ignoreSubjects: [
    'otp', 'one time password', 'account statement', 'e-statement', 'transaction alert',
    'debited', 'credited', 'credit card', 'debit card', 'upi', 'emi ',
  ],
};

export function mailRules(cfg) {
  const m = cfg.mail || {};
  return {
    ignoreSenders: (m.ignoreSenders ?? DEFAULT_MAIL_RULES.ignoreSenders).map(s => s.toLowerCase().trim()).filter(Boolean),
    ignoreNames: (m.ignoreNames ?? DEFAULT_MAIL_RULES.ignoreNames).map(s => s.toLowerCase().trim()).filter(Boolean),
    ignoreSubjects: (m.ignoreSubjects ?? DEFAULT_MAIL_RULES.ignoreSubjects).map(s => s.toLowerCase()).filter(s => s.trim()),
    hidePromotions: m.hidePromotions !== false,
  };
}

/** Returns the rule that hides this mail, or '' if it's relevant. */
export function ignoredBy(mail, rules) {
  if (rules.hidePromotions && mail.promotion) return 'Gmail Promotions';
  const email = String(mail.fromEmail || mail.from || '').toLowerCase();
  const domain = email.split('@')[1] || '';
  const name = String(mail.from || '').toLowerCase();
  const subject = ` ${String(mail.subject || '').toLowerCase()} `;
  for (const s of rules.ignoreSenders) {
    if (email === s || domain === s || domain.endsWith('.' + s)) return `sender ${s}`;
  }
  for (const w of rules.ignoreNames) {
    if (new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(name)) return `name "${w}"`;
  }
  for (const p of rules.ignoreSubjects) {
    const t = p.trim();
    const re = new RegExp(`(^|[^a-z0-9])${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`);
    if (re.test(subject)) return `subject "${t}"`;
  }
  return '';
}
