// mobile/scripts/prepare-www.mjs
// Builds mobile/www — the web files packed inside the Android app — from the
// website's own files (index.html, root.css, ADMIN/, USER/). The website is
// never changed by this script. In the app copy only:
//   • app-shell.js is loaded first on every page (server address, back
//     button, file sharing, status bar) and app.css last (safe areas);
//   • the server address baked in at build time (env SERVER_URL, optional)
//     and the app version are written into app-shell.js.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const mobile = resolve(here, '..');
const site = resolve(mobile, '..');
const www = join(mobile, 'www');
const pkg = JSON.parse(readFileSync(join(mobile, 'package.json'), 'utf8'));

const defaultServer = (process.env.SERVER_URL || '').trim().replace(/\/+$/, '');
if (defaultServer && !/^https?:\/\/[^\s/]+/i.test(defaultServer)) {
  console.error(`SERVER_URL must start with http:// or https:// (got "${defaultServer}")`);
  process.exit(1);
}
const version = process.env.APP_VERSION || pkg.version;
// Phone notifications need Firebase's google-services.json inside the app.
// GitHub writes it from the GOOGLE_SERVICES_JSON secret; locally, put the file
// at mobile/google-services.json (never commit it). Without it the app is
// built with notifications switched off (asking Firebase would crash it).
const pushBuild = existsSync(join(mobile, 'google-services.json'));

rmSync(www, { recursive: true, force: true });
mkdirSync(www, { recursive: true });

const copy = (from, to = from) => {
  const src = join(site, from);
  if (!existsSync(src)) { console.error(`Missing ${src}`); process.exit(1); }
  cpSync(src, join(www, to), {
    recursive: true,
    filter: (p) => !/(^|[\\/])(__pycache__|\.DS_Store|Thumbs\.db)$/.test(p),
  });
};
copy('index.html');
copy('root.css');
copy('ADMIN');
copy('USER');

const shell = readFileSync(join(mobile, 'src', 'app-shell.js'), 'utf8')
  .replace("'__TMS_DEFAULT_SERVER__'", JSON.stringify(defaultServer))
  .replace("'__TMS_APP_VERSION__'", JSON.stringify(version))
  .replace("'__TMS_PUSH_BUILD__'", JSON.stringify(pushBuild ? 'yes' : 'no'));
writeFileSync(join(www, 'app-shell.js'), shell);
cpSync(join(mobile, 'src', 'app.css'), join(www, 'app.css'));

function inject(rel, prefix) {
  const file = join(www, rel);
  let html = readFileSync(file, 'utf8');
  if (!/<head[^>]*>/i.test(html) || !/<\/head>/i.test(html)) { console.error(`${rel}: no <head>`); process.exit(1); }
  html = html.replace(/<head([^>]*)>/i, `<head$1>\n<script src="${prefix}app-shell.js"></script>`);
  html = html.replace(/<\/head>/i, `<link rel="stylesheet" href="${prefix}app.css">\n</head>`);
  writeFileSync(file, html);
}
inject('index.html', '');
inject('ADMIN/index.html', '../');
inject('USER/index.html', '../');

console.log(`www ready · version ${version} · default server ${defaultServer || '(asked on first open)'} · phone notifications ${pushBuild ? 'ON' : 'off (no google-services.json)'}`);
