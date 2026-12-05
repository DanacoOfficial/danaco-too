// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/windows/vite.config.ts
// Responsibility:   Implements vite.config.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
import { defineConfig, type Plugin } from 'vite';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const contract = path.resolve(here, '../../packages/typescript/contract/index.ts');
const webSources = path.resolve(here, '../web/src');

/**
 * Okno główne to klient webowy apps/web. Dwa jego moduły mają w aplikacji Windows własne odpowiedniki:
 * podpis (klucz w Menedżerze poświadczeń zamiast WebCrypto) i ekran parowania (treść dla komputera).
 * Wtyczka podmienia je wyłącznie dla importów z apps/web/src; pliki z src/platform importują oryginały wprost.
 */
const SUBSTITUTIONS: Record<string, string> = {
  [path.join(webSources, 'core/signature.ts')]: path.resolve(here, 'src/platform/signature.ts'),
  [path.join(webSources, 'ui/screen-pairing.ts')]: path.resolve(here, 'src/platform/screen-pairing.ts'),
};

function webModuleSubstitution(): Plugin {
  return {
    name: 'web-module-substitution',
    enforce: 'pre',
    async resolveId(source, importing, options) {
      if (!importing || !path.normalize(importing).startsWith(webSources + path.sep)) return null;
      const result = await this.resolve(source, importing, { ...options, skipSelf: true });
      return result && SUBSTITUTIONS[path.normalize(result.id)] ? SUBSTITUTIONS[path.normalize(result.id)] : null;
    },
  };
}

export default defineConfig({
  root: '.',
  base: '/',
  // Zasoby statyczne klienta webowego (fonty, ikony, logo, theme-init.js) — wspólne z apps/web.
  publicDir: path.resolve(here, '../web/public'),
  plugins: [webModuleSubstitution()],
  resolve: { alias: { '@danaco-too/contract': contract } },
  server: { fs: { allow: [path.resolve(here, '../..')] } },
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

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
