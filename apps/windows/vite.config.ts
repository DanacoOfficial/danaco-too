// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
import { defineConfig, type Plugin } from 'vite';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const tutaj = path.dirname(fileURLToPath(import.meta.url));
const kontrakt = path.resolve(tutaj, '../../packages/typescript/contract/index.ts');
const zrodlaWeb = path.resolve(tutaj, '../web/src');

/**
 * Okno główne to klient webowy apps/web. Dwa jego moduły mają w aplikacji Windows własne odpowiedniki:
 * podpis (klucz w Menedżerze poświadczeń zamiast WebCrypto) i ekran parowania (treść dla komputera).
 * Wtyczka podmienia je wyłącznie dla importów z apps/web/src; pliki z src/platform importują oryginały wprost.
 */
const PODMIANY: Record<string, string> = {
  [path.join(zrodlaWeb, 'core/signature.ts')]: path.resolve(tutaj, 'src/platform/signature.ts'),
  [path.join(zrodlaWeb, 'ui/screen-pairing.ts')]: path.resolve(tutaj, 'src/platform/screen-pairing.ts'),
};

function podmianaModulowWeb(): Plugin {
  return {
    name: 'podmiana-modulow-web',
    enforce: 'pre',
    async resolveId(zrodlo, importujacy, opcje) {
      if (!importujacy || !path.normalize(importujacy).startsWith(zrodlaWeb + path.sep)) return null;
      const wynik = await this.resolve(zrodlo, importujacy, { ...opcje, skipSelf: true });
      return wynik && PODMIANY[path.normalize(wynik.id)] ? PODMIANY[path.normalize(wynik.id)] : null;
    },
  };
}

export default defineConfig({
  root: '.',
  base: '/',
  // Zasoby statyczne klienta webowego (fonty, ikony, logo, theme-init.js) — wspólne z apps/web.
  publicDir: path.resolve(tutaj, '../web/public'),
  plugins: [podmianaModulowWeb()],
  resolve: { alias: { '@danaco-too/contract': kontrakt } },
  server: { fs: { allow: [path.resolve(tutaj, '../..')] } },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    assetsInlineLimit: 0,
    rollupOptions: {
      input: { index: 'index.html', assistant: 'assistant.html', toolbox: 'toolbox.html' },
    },
  },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});
