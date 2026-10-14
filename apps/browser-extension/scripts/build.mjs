// Budowa rozszerzenia: esbuild (iife, bez eval) + manifest z wersji pakietu + paczka ZIP.
//   node scripts/build.mjs                       → dist/ (rdzeń produkcyjny)
//   node scripts/build.mjs --pack                → dist/ + out/danaco-too-extension-<wersja>.zip
//   node scripts/build.mjs --e2e --core-origin=http://127.0.0.1:18491 → dist-e2e/ (atrapa rdzenia, tylko testy)
import { build } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipDirectory } from './zip.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = resolve(root, '..', '..');
const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const option = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;

const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const e2e = flag('e2e');
const coreOrigin = option('core-origin', 'https://too.danaco-group.pl');
const outDir = join(root, e2e ? 'dist-e2e' : 'dist');

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

await build({
  entryPoints: { background: join(root, 'src/background.ts'), sidepanel: join(root, 'src/sidepanel.ts') },
  outdir: outDir,
  bundle: true,
  format: 'iife',
  target: 'chrome137',
  platform: 'browser',
  minify: !e2e,
  sourcemap: false,
  legalComments: 'none',
  define: { __CORE_ORIGIN__: JSON.stringify(coreOrigin), __E2E__: String(e2e) },
  logLevel: 'warning',
});

for (const file of ['sidepanel.html', 'sidepanel.css']) cpSync(join(root, 'src', file), join(outDir, file));
const tokens = join(repoRoot, 'packages/typescript/design-tokens/dist/too.css');
cpSync(tokens, join(outDir, 'too.css'));
cpSync(join(root, 'public/icons'), join(outDir, 'icons'), { recursive: true });

const wsOrigin = coreOrigin.replace(/^http/, 'ws');
const connect = e2e
  ? `'self' ${coreOrigin} ${wsOrigin} http://127.0.0.1:* ws://127.0.0.1:*`
  : `'self' ${coreOrigin} ${wsOrigin}`;
const icons = { 16: 'icons/icon-16.png', 32: 'icons/icon-32.png', 48: 'icons/icon-48.png', 128: 'icons/icon-128.png' };
const manifest = {
  manifest_version: 3,
  name: 'Danaco Too',
  version: pkg.version,
  description: 'Asystent Danaco Too w panelu bocznym przeglądarki: rozmowa, streszczenie strony, pomoc w poczcie.',
  minimum_chrome_version: '137',
  icons,
  action: { default_title: 'Otwórz Danaco Too', default_icon: icons },
  background: { service_worker: 'background.js' },
  side_panel: { default_path: 'sidepanel.html' },
  permissions: ['activeTab', 'sidePanel', 'storage', 'contextMenus', 'scripting'],
  host_permissions: e2e ? ['http://127.0.0.1/*'] : [`${coreOrigin}/*`],
  content_security_policy: {
    extension_pages:
      `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src ${connect}; ` +
      `base-uri 'none'; form-action 'none'; object-src 'none'`,
  },
};
writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

if (flag('pack')) {
  const packDir = join(root, 'out');
  mkdirSync(packDir, { recursive: true });
  const target = join(packDir, `danaco-too-extension-${pkg.version}.zip`);
  const size = zipDirectory(outDir, target);
  console.log(`paczka: ${target} (${(size / 1024).toFixed(1)} KB)`);
  if (size > 500 * 1024) throw new Error('Paczka przekracza 500 KB.');
}
console.log(`zbudowano ${outDir}${existsSync(outDir) && statSync(outDir).isDirectory() ? '' : ''}`);
