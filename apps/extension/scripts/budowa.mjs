// Budowa rozszerzenia dla dwóch celów: esbuild (iife, bez eval) + manifest + statyczne zasoby + paczki ZIP.
//   node scripts/budowa.mjs                                   → dist/chromium, dist/firefox (rdzeń produkcyjny)
//   node scripts/budowa.mjs --pakuj                           → + out/danaco-too-{chromium,firefox}-<wersja>.zip
//   node scripts/budowa.mjs --e2e --rdzen=http://127.0.0.1:N  → dist-e2e/{chromium,firefox} (atrapa rdzenia, tylko testy)
import { build } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { zbudujManifest, RDZEN_PRODUKCYJNY } from './manifest.mjs';
import { zipDirectory } from './zip.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const option = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;

const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const e2e = flag('e2e');
const rdzen = option('rdzen', RDZEN_PRODUKCYJNY).replace(/\/$/, '');
if (!e2e && rdzen !== RDZEN_PRODUKCYJNY) throw new Error('Inny adres rdzenia dozwolony wyłącznie w kompilacji --e2e.');
const baza = join(root, e2e ? 'dist-e2e' : 'dist');
const LIMIT_PACZKI = 500 * 1024;

const ikony = readFileSync(join(root, 'src/wyglad/ikony.svg'), 'utf8')
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace('<svg xmlns="http://www.w3.org/2000/svg">', '<svg xmlns="http://www.w3.org/2000/svg" class="zestaw-ikon" aria-hidden="true" focusable="false">')
  .trim();

rmSync(baza, { recursive: true, force: true });
for (const cel of ['chromium', 'firefox']) {
  const wyjscie = join(baza, cel);
  mkdirSync(wyjscie, { recursive: true });
  await build({
    entryPoints: { tlo: join(root, 'src/tlo.ts'), panel: join(root, 'src/panel.ts'), okienko: join(root, 'src/okienko.ts'), zgoda: join(root, 'src/zgoda.ts'), tresc: join(root, 'src/tresc.ts') },
    outdir: wyjscie,
    bundle: true,
    format: 'iife',
    target: cel === 'firefox' ? 'firefox128' : 'chrome137',
    platform: 'browser',
    minify: !e2e,
    sourcemap: false,
    legalComments: 'none',
    tsconfig: join(root, 'tsconfig.json'),
    define: { __RDZEN__: JSON.stringify(rdzen), __E2E__: String(e2e), __CEL__: JSON.stringify(cel) },
    logLevel: 'warning',
  });
  // zestaw ikon wstawiony do stron (bez zewnętrznego <use href>, który CSP mogłaby zablokować)
  for (const strona of ['panel.html', 'okienko.html', 'zgoda.html']) {
    const html = readFileSync(join(root, 'src', strona), 'utf8').replace('<!--IKONY-->', ikony);
    writeFileSync(join(wyjscie, strona), html);
  }
  mkdirSync(join(wyjscie, 'wyglad'), { recursive: true });
  for (const plik of ['tokeny.css', 'rozszerzenie.css', 'sygnet.svg']) cpSync(join(root, 'src/wyglad', plik), join(wyjscie, 'wyglad', plik));
  cpSync(join(root, 'src/wyglad/fonty'), join(wyjscie, 'wyglad/fonty'), { recursive: true });
  cpSync(join(root, 'public/ikony'), join(wyjscie, 'ikony'), { recursive: true });
  writeFileSync(join(wyjscie, 'manifest.json'), JSON.stringify(zbudujManifest(cel, { wersja: pkg.version, rdzen, e2e }), null, 2) + '\n');

  if (flag('pakuj') && !e2e) {
    const katalogPaczek = join(root, 'out');
    mkdirSync(katalogPaczek, { recursive: true });
    const paczka = join(katalogPaczek, `danaco-too-${cel}-${pkg.version}.zip`);
    const rozmiar = zipDirectory(wyjscie, paczka);
    console.log(`paczka: ${paczka} (${(rozmiar / 1024).toFixed(1)} KB)`);
    if (rozmiar > LIMIT_PACZKI) throw new Error(`Paczka ${cel} przekracza 500 KB.`);
  }
  console.log(`zbudowano ${wyjscie}`);
}
