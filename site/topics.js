// Ready-made sections people can tick in setup. Same shape as config.json's sections.
import { DEFAULT_CONFIG } from '../lib/config.js';
const known = id => DEFAULT_CONFIG.sections.find(s => s.id === id), bbc = p => ({ rss: `https://feeds.bbci.co.uk/${p}/rss.xml` });
export const TOPICS = [
  { id: 'world', title: 'World', kicker: 'News', sources: [bbc('news/world'), { rss: 'https://www.theguardian.com/world/rss' }, { rss: 'https://feeds.npr.org/1004/rss.xml' }] },
  { id: 'tech', title: 'Technology', kicker: 'Tech · AI', focus: 'Lead with technology and AI.', sources: [bbc('news/technology'), { rss: 'https://www.theverge.com/rss/index.xml' }, { rss: 'https://feeds.arstechnica.com/arstechnica/index' }, { search: 'artificial intelligence' }] },
  { id: 'business', title: 'Business', kicker: 'Markets · Economy', sources: [bbc('news/business'), { rss: 'https://www.economist.com/finance-and-economics/rss.xml' }, { rss: 'https://www.theguardian.com/uk/business/rss' }] },
  { id: 'science', title: 'Science', kicker: 'Discovery', sources: [bbc('news/science_and_environment'), { rss: 'https://www.sciencedaily.com/rss/top/science.xml' }, { rss: 'https://www.theguardian.com/science/rss' }] },
  { id: 'health', title: 'Health', kicker: 'Wellbeing', sources: [bbc('news/health'), { rss: 'https://www.theguardian.com/society/health/rss' }] },
  { id: 'culture', title: 'Film, TV and music', kicker: 'Culture', sources: [bbc('news/entertainment_and_arts'), { rss: 'https://www.theguardian.com/uk/culture/rss' }] },
  { id: 'games', title: 'Games', kicker: 'Play', sources: [{ rss: 'https://www.theguardian.com/games/rss' }, { rss: 'https://www.eurogamer.net/feed' }, { search: 'video games' }] },
  known('india'),
  { id: 'uk', title: 'United Kingdom', kicker: 'National', sources: [bbc('news/uk'), { rss: 'https://www.theguardian.com/uk-news/rss' }] },
  { id: 'us', title: 'United States', kicker: 'National', sources: [bbc('news/world/us_and_canada'), { rss: 'https://feeds.npr.org/1003/rss.xml' }] },
  known('f1'), known('tennis'),
  { id: 'football', title: 'Football', kicker: 'Sport', sport: true, sources: [bbc('sport/football'), { rss: 'https://www.theguardian.com/football/rss' }] },
  { id: 'cricket', title: 'Cricket', kicker: 'Sport', sport: true, sources: [bbc('sport/cricket'), { rss: 'https://www.theguardian.com/sport/cricket/rss' }] },
  { id: 'basketball', title: 'Basketball', kicker: 'Sport', sport: true, sources: [bbc('sport/basketball'), { rss: 'https://www.espn.com/espn/rss/nba/news' }] },
  known('lego'),
];
export const LOCAL = { id: 'local', title: 'Local', kicker: 'Near you', local: true, sources: [] };
export const FIRST = ['world', 'tech', 'business'];

/** "Chess" becomes a news search; an https address is read as a feed. "Name = https://…" names it. */
export function custom(line) {
  const m = line.match(/^(?:(.+?)\s*=\s*)?(https:\/\/\S+)$/), title = (m ? m[1] || new URL(m[2]).hostname.replace(/^www\./, '') : line).slice(0, 60);
  return { id: 'own-' + title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 40), title, kicker: 'Your topic', custom: line, sources: [m ? { rss: m[2] } : { search: line.slice(0, 100) }] };
}
