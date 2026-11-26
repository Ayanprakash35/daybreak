import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA = path.join(ROOT, 'data');
fs.mkdirSync(DATA, { recursive: true });

// Secrets live in .env (GOOGLE_CLIENT_ID, MS_CLIENT_ID, ANTHROPIC_API_KEY ...)
try { process.loadEnvFile(path.join(ROOT, '.env')); } catch {}

const CONFIG_FILE = path.join(ROOT, 'config.json');

// Every news / sports section is a list of sources. A source is either an RSS
// feed ({ rss }) or a Bing News search ({ search }) — both carry images.
export const DEFAULT_CONFIG = {
  port: 4242,
  briefTime: '07:00',
  autoOpen: true,           // open the edition in your default browser each morning
  name: '',
  accounts: { google: '', school: '' },
  appleMailFallback: true,
  lms: { agentDir: '~/induslms-agent' },
  city: '',
  units: 'celsius',
  market: 'en-in',
  sections: [
    { id: 'world', title: 'World', kicker: 'Global', sources: [
      { rss: 'https://feeds.bbci.co.uk/news/world/rss.xml' },
      { search: 'world news' },
    ] },
    { id: 'india', title: 'India', kicker: 'National', sources: [
      { rss: 'https://feeds.bbci.co.uk/news/world/asia/india/rss.xml' },
      { rss: 'https://timesofindia.indiatimes.com/rssfeedstopstories.cms' },
      { rss: 'https://www.thehindu.com/news/national/feeder/default.rss' },
    ] },
    { id: 'local', title: 'Local', kicker: 'Around you', local: true, sources: [] },
    { id: 'economy', title: 'Economy & Markets', kicker: 'Money', sources: [
      { rss: 'https://feeds.bbci.co.uk/news/business/rss.xml' },
      { rss: 'https://www.thehindu.com/business/Economy/feeder/default.rss' },
      { rss: 'https://www.economist.com/finance-and-economics/rss.xml' },
    ] },
    { id: 'tennis', title: 'Tennis', kicker: 'Sport', sport: true, sources: [
      { rss: 'https://feeds.bbci.co.uk/sport/tennis/rss.xml' },
      { rss: 'https://www.espn.com/espn/rss/tennis/news' },
    ] },
    { id: 'f1', title: 'Formula 1', kicker: 'Sport', sport: true, sources: [
      { rss: 'https://feeds.bbci.co.uk/sport/formula1/rss.xml' },
      { rss: 'https://www.formula1.com/en/latest/all.xml' },
    ] },
  ],
  youtube: { useSubscriptions: true, channels: [], includeShorts: false, maxVideos: 24 },
  // provider: "auto" uses Claude if ANTHROPIC_API_KEY is set, otherwise OpenCode Go if OPENCODE_API_KEY is set.
  ai: { enabled: true, provider: 'auto', model: 'claude-opus-5-5', opencodeModel: 'deepseek-v4.1-flash', opencodeEffort: 'max' },
};

export function loadConfig() {
  let user = {};
  try { user = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')); } catch {}
  const cfg = { ...DEFAULT_CONFIG, ...user };
  cfg.youtube = { ...DEFAULT_CONFIG.youtube, ...(user.youtube || {}) };
  cfg.ai = { ...DEFAULT_CONFIG.ai, ...(user.ai || {}) };
  if (!Array.isArray(cfg.sections)) cfg.sections = DEFAULT_CONFIG.sections;
  return cfg;
}

export function saveConfig(patch) {
  const cfg = { ...loadConfig(), ...patch };
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2));
  return cfg;
}

if (!fs.existsSync(CONFIG_FILE)) saveConfig({});

export const env = {
  get googleId() { return process.env.GOOGLE_CLIENT_ID || ''; },
  get googleSecret() { return process.env.GOOGLE_CLIENT_SECRET || ''; },
  get msId() { return process.env.MS_CLIENT_ID || ''; },
  get msSecret() { return process.env.MS_CLIENT_SECRET || ''; },
};
