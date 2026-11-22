// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Konfiguracja budowy klienta webowego Danaco Too (statyczny katalog, bez frameworka).
// Aplikacja działa pod /app/ (base), a witryna produktu zajmuje / — wytwór aplikacji trafia do dist/app/,
// witrynę i pliki publiczne w dist/ składa tools/zbuduj-witryne.mjs (polecenie `npm run build` łączy oba kroki).
export default {
  base: '/app/',
  // Pliki publiczne (kroje, ikony, logo, strony /pobierz/) kopiuje do katalogu głównego budowa witryny; aplikacja
  // odwołuje się do nich adresami bezwzględnymi (/too-ikony.svg, /fonty/…), więc nie są powielane w dist/app/.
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
