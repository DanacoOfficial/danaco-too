/* Ustawia motyw przed pierwszym malowaniem (bez błysku jasnego tła). */
(function () {
  var motyw = null;
  try { motyw = localStorage.getItem('too-motyw'); } catch (e) { /* brak magazynu */ }
  if (motyw !== 'light' && motyw !== 'dark') {
    motyw = window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  document.documentElement.setAttribute('data-theme', motyw);
})();
