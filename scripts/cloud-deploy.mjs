// Puts the phone and iPad copy on your own Cloudflare account (free plan), or updates it.
//   npx wrangler login && node scripts/cloud-deploy.mjs
// Only the page's code is uploaded here. Your brief goes up later, sealed, once you set a passphrase.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { ROOT, DATA } from '../lib/config.js';
import { readJSON, writeJSON } from '../lib/store.js';
import { hash, randomB64 } from '../public/crypt.js';

const dir = path.join(DATA, 'cloud'), dist = path.join(dir, 'dist');
const only = process.argv.includes('--build-only');
const c = readJSON('cloud.json', {});
// a name nobody can guess from yours; it also becomes the address
c.project ||= `daybreak-${crypto.randomBytes(4).toString('hex')}`;
c.admin ||= randomB64(32);

fs.rmSync(dist, { recursive: true, force: true });
fs.cpSync(path.join(ROOT, 'public'), dist, { recursive: true, filter: f => path.relative(path.join(ROOT, 'public'), f).split(path.sep)[0] !== 'photos' }); // photos only ever go up sealed
fs.copyFileSync(path.join(ROOT, 'cloud/worker.js'), path.join(dir, 'worker.js'));
for (const f of ['_headers', 'robots.txt']) fs.copyFileSync(path.join(ROOT, 'cloud', f), path.join(dist, f));

const wr = (...a) => execFileSync('npx', ['wrangler', ...a], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });
const toml = () => fs.writeFileSync(path.join(dir, 'wrangler.toml'), `name = "${c.project}"\nmain = "worker.js"\ncompatibility_date = "2026-06-01"\nworkers_dev = true\npreview_urls = false\n\n[assets]\ndirectory = "dist"\nbinding = "ASSETS"\nrun_worker_first = ["/sync/*"]\n\n[[d1_databases]]\nbinding = "DB"\ndatabase_name = "${c.project}"\ndatabase_id = "${c.database || 'local'}"\n`);
const sql = async () => { const f = path.join(dir, 'setup.sql'); fs.writeFileSync(f, fs.readFileSync(path.join(ROOT, 'cloud/schema.sql'), 'utf8') + `INSERT OR REPLACE INTO meta VALUES ('admin', '${await hash(c.admin)}');\n`); return f; };
toml();
const setup = await sql();
if (only) { writeJSON('cloud.json', c, { secret: true }); process.exit(0); }

const find = () => JSON.parse(wr('d1', 'list', '--json')).find(d => d.name === c.project)?.uuid;
writeJSON('cloud.json', c, { secret: true });
if (!c.database) {
  if (!find()) wr('d1', 'create', c.project);
  c.database = find();
  toml();
}
wr('d1', 'execute', c.project, '--remote', '--yes', '--command', fs.readFileSync(setup, 'utf8').replace(/^--.*$/gm, '').replace(/\n+/g, ' ').trim()); // --file needs an upload host some networks block
c.url = wr('deploy').match(/https:\/\/[\w.-]+\.workers\.dev/)?.[0] || c.url;
if (!c.url) throw new Error('Deployed, but Cloudflare gave no workers.dev address. Turn one on under Workers in the dashboard and run this again.');
writeJSON('cloud.json', { ...readJSON('cloud.json', {}), ...c }, { secret: true });
console.log(`\nReady at ${c.url}\nNow open http://localhost:4242, scroll to Phone and iPad, and choose a passphrase.`);
