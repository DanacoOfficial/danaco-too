// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/vite.config.js
// Responsibility:   Implements vite.config.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
// Konfiguracja budowy klienta webowego Danaco Too (statyczny katalog, bez frameworka).
// Aplikacja działa pod /app/ (base), a witryna produktu zajmuje / — wytwór aplikacji trafia do dist/app/,
// witrynę i pliki publiczne w dist/ składa tools/build-site.mjs (polecenie `npm run build` łączy oba kroki).
export default {
  base: '/app/',
  // Pliki publiczne (kroje, ikony, logo, strony /pobierz/) kopiuje do katalogu głównego budowa witryny; aplikacja
  // odwołuje się do nich adresami bezwzględnymi (/too-icons.svg, /fonts/…), więc nie są powielane w dist/app/.
  publicDir: false,
  build: {
    outDir: 'dist/app',
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: false,
    cssMinify: true,
    assetsInlineLimit: 0,
  },
};

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
