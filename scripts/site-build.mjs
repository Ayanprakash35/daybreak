// Builds the public website into data/site, and with --deploy puts it on your Cloudflare account.
//   node scripts/site-build.mjs --deploy daybreak.example.com
// Nothing personal goes in: only public/, lib/ and site/ are used, never config.json, .env or data/.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { build } from 'esbuild';
import { ROOT } from '../lib/config.js';

const at = (...p) => path.join(ROOT, ...p), dir = at('data/site'), dist = path.join(dir, 'dist'), shim = f => at('site/shims', f);
const i = process.argv.indexOf('--deploy'), domain = i > 0 ? process.argv[i + 1] : '';
fs.rmSync(dist, { recursive: true, force: true }); fs.mkdirSync(dist, { recursive: true });

const PAGE = ['app.js', 'widgets.js', 'flight.js', 'track.js', 'theme.js', 'styles.css', 'favicon.svg', 'icon-180.png', 'icon-512.png', 'manifest.webmanifest'];
for (const f of PAGE) fs.copyFileSync(at('public', f), path.join(dist, f));
fs.copyFileSync(at('site/_headers'), path.join(dist, '_headers'));
fs.writeFileSync(path.join(dist, 'styles.css'), fs.readFileSync(at('public/styles.css'), 'utf8') + fs.readFileSync(at('site/setup.css'), 'utf8'));
fs.writeFileSync(path.join(dist, 'index.html'), fs.readFileSync(at('public/index.html'), 'utf8')
  .replace('<title>Morning Brief</title>', '<title>Daybreak: your morning brief</title>\n  <meta name="daybreak-site" content="1">\n  <meta name="description" content="One page each morning with your to-dos, calendar, weather, news and sport. Free, with no account.">')
  .replace(/\s*<meta name="robots"[^>]*>/, ''));
fs.writeFileSync(path.join(dist, 'sw.js'), fs.readFileSync(at('public/sw.js'), 'utf8').replace(/'daybreak-\d+'/, "'daybreak-site-1'").replace(/addAll\(\[.*?\]\)/, "addAll(['/', '/styles.css', '/theme.js', '/app.js', '/widgets.js', '/flight.js', '/track.js', '/site.js', '/favicon.svg'])").replace("'/sync/'", "'/get'"));

const alias = { 'node:fs': 'fs.js', 'node:path': 'path.js', 'node:crypto': 'crypto.js', 'node:url': 'misc.js', 'node:os': 'misc.js', 'node:child_process': 'misc.js' };
await build({
  entryPoints: [at('site/main.js')], outfile: path.join(dist, 'site.js'), bundle: true, format: 'esm', platform: 'browser', target: 'es2022', minify: true, legalComments: 'none',
  inject: [shim('globals.js')], logLevel: 'warning',
  plugins: [{ name: 'browser', setup(b) {
    b.onResolve({ filter: /^node:/ }, a => alias[a.path] ? { path: shim(alias[a.path]) } : a.importer.includes('node_modules') ? { path: shim('misc.js') } : { errors: [{ text: `No browser version of ${a.path}` }] });
    b.onResolve({ filter: /\/(lms|applemail)\.js$/ }, () => ({ path: shim('mac-only.js') }));
  } }],
});
console.log(`Built ${dist} (${Math.round(fs.statSync(path.join(dist, 'site.js')).size / 1024)} KB of script)`);

fs.copyFileSync(at('site/worker.js'), path.join(dir, 'worker.js'));
fs.writeFileSync(path.join(dir, 'wrangler.toml'), `name = "daybreak-site"\nmain = "worker.js"\ncompatibility_date = "2026-06-01"\nworkers_dev = false\npreview_urls = false\n${domain ? `routes = [{ pattern = "${domain}", custom_domain = true }]\n` : ''}\n[assets]\ndirectory = "dist"\nbinding = "ASSETS"\nrun_worker_first = ["/get"]\n\n[[ratelimits]]\nname = "LIMIT"\nnamespace_id = "4242"\nsimple = { limit = 300, period = 60 }\n`);
if (domain) execFileSync('npx', ['wrangler', 'deploy'], { cwd: dir, stdio: 'inherit', env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });
