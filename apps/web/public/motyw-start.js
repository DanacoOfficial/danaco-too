/* Ustawia motyw i rozmiar tekstu przed pierwszym malowaniem (bez błysku jasnego tła). Domyślnie ciemny. */
(function () {
  var wybor = null;
  try { wybor = localStorage.getItem('too-motyw'); } catch (e) { /* brak magazynu */ }
  var motyw = 'dark';
  if (wybor === 'light') motyw = 'light';
  else if (wybor === 'system' && window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches) motyw = 'light';
  document.documentElement.setAttribute('data-theme', motyw);
})();
