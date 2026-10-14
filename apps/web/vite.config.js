// Konfiguracja budowy klienta webowego Danaco Too (statyczny katalog dist/, bez frameworka).
export default {
  base: '/',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: false,
    cssMinify: true,
    assetsInlineLimit: 0,
  },
};
