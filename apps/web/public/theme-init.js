// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/public/theme-init.js
// Responsibility:   Implements theme-init.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
/* Ustawia motyw i rozmiar tekstu przed pierwszym malowaniem (bez błysku jasnego tła). Domyślnie ciemny. */
(function () {
  var choice = null;
  try { choice = localStorage.getItem('too-theme'); } catch (e) { /* brak magazynu */ }
  var theme = 'dark';
  if (choice === 'light') theme = 'light';
  else if (choice === 'system' && window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches) theme = 'light';
  document.documentElement.setAttribute('data-theme', theme);
})();

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
