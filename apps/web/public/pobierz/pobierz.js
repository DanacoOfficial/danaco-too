// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Strony pobierania Danaco Too: wersje, rozmiary i sumy SHA-256 z manifestu /releases/latest.json (podpisanego minisign).
// Elementy: [data-plik="<przedrostek>"] — odnośnik do pliku, [data-sha="<przedrostek>"], [data-rozmiar], [data-wersja], #tabela-sum.
// Bez JavaScriptu działają odnośniki statyczne (bieżąca wersja wpisana w HTML) i manifest pod /releases/latest.json.
(() => {
  'use strict';
  const PRZEDROSTKI = {
    apk: /^danaco-too-[\d.]+\.apk$/,
    windows: /^Danaco-Too_[\d.]+_x64-setup\.exe$/,
    msi: /^Danaco-Too_[\d.]+_x64_pl-PL\.msi$/,
    rozszerzenie: /^danaco-too-extension-[\d.]+\.zip$/,
    firefox: /^danaco-too-extension-firefox-[\d.]+\.zip$/,
    web: /^danaco-too-web-[\d.]+\.zip$/,
  };
  const mb = (b) => `${(b / 1048576).toLocaleString('pl-PL', { maximumFractionDigits: 1 })} MB`;
  const kb = (b) => (b < 1048576 ? `${Math.round(b / 1024).toLocaleString('pl-PL')} KB` : mb(b));
  fetch('/releases/latest.json', { cache: 'no-cache' })
    .then((o) => (o.ok ? o.json() : Promise.reject(new Error(String(o.status)))))
    .then((m) => {
      document.querySelectorAll('[data-wersja]').forEach((el) => { el.textContent = m.wersja; });
      const tabela = document.getElementById('tabela-sum');
      for (const p of m.pliki || []) {
        const klucz = Object.keys(PRZEDROSTKI).find((k) => PRZEDROSTKI[k].test(p.plik));
        if (klucz) {
          document.querySelectorAll(`[data-plik="${klucz}"]`).forEach((a) => { a.href = `/releases/${p.plik}`; a.dataset.pobierane = p.plik; });
          document.querySelectorAll(`[data-sha="${klucz}"]`).forEach((el) => { el.textContent = p.sha256; });
          document.querySelectorAll(`[data-rozmiar="${klucz}"]`).forEach((el) => { el.textContent = kb(p.rozmiar); });
        }
        if (tabela) {
          const w = tabela.insertRow();
          const a = document.createElement('a');
          a.href = `/releases/${p.plik}`;
          a.textContent = p.plik;
          w.insertCell().append(a);
          w.insertCell().textContent = p.nazwa;
          w.insertCell().textContent = kb(p.rozmiar);
          const c = document.createElement('code');
          c.textContent = p.sha256;
          w.insertCell().append(c);
          const pod = document.createElement('a');
          pod.href = `/releases/${p.plik}.minisig`;
          pod.textContent = 'minisig';
          w.insertCell().append(pod);
        }
      }
    })
    .catch(() => {
      document.querySelectorAll('[data-blad-manifestu]').forEach((el) => { el.hidden = false; });
    });
  const klucz = document.getElementById('klucz-publiczny');
  if (klucz) {
    fetch('/releases/danaco-too-minisign.pub', { cache: 'no-cache' })
      .then((o) => (o.ok ? o.text() : Promise.reject(new Error(String(o.status)))))
      .then((t) => { klucz.textContent = t.trim(); })
      .catch(() => undefined);
  }
})();
