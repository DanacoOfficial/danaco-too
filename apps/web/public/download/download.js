// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Strony pobierania Danaco Too: wersje, rozmiary i sumy SHA-256 z manifestu /releases/latest.json (podpisanego minisign).
// Elementy: [data-plik="<przedrostek>"] — odnośnik do pliku, [data-sha="<przedrostek>"], [data-rozmiar], [data-wersja], #tabela-sum.
// Bez JavaScriptu działają odnośniki statyczne (bieżąca wersja wpisana w HTML) i manifest pod /releases/latest.json.
(() => {
  'use strict';
  const PREFIXES = {
    apk: /^danaco-too-[\d.]+\.apk$/,
    windows: /^Danaco-Too_[\d.]+_x64-setup\.exe$/,
    msi: /^Danaco-Too_[\d.]+_x64_pl-PL\.msi$/,
    extension: /^danaco-too-extension-[\d.]+\.zip$/,
    firefox: /^danaco-too-extension-firefox-[\d.]+\.zip$/,
    web: /^danaco-too-web-[\d.]+\.zip$/,
  };
  const mb = (b) => `${(b / 1048576).toLocaleString('pl-PL', { maximumFractionDigits: 1 })} MB`;
  const kb = (b) => (b < 1048576 ? `${Math.round(b / 1024).toLocaleString('pl-PL')} KB` : mb(b));
  fetch('/releases/latest.json', { cache: 'no-cache' })
    .then((o) => (o.ok ? o.json() : Promise.reject(new Error(String(o.status)))))
    .then((m) => {
      document.querySelectorAll('[data-wersja]').forEach((el) => { el.textContent = m.version; });
      const table = document.getElementById('tabela-sum');
      for (const p of m.files || []) {
        const key = Object.keys(PREFIXES).find((k) => PREFIXES[k].test(p.file));
        if (key) {
          document.querySelectorAll(`[data-plik="${key}"]`).forEach((a) => { a.href = `/releases/${p.file}`; a.dataset.downloaded = p.file; });
          document.querySelectorAll(`[data-sha="${key}"]`).forEach((el) => { el.textContent = p.sha256; });
          document.querySelectorAll(`[data-rozmiar="${key}"]`).forEach((el) => { el.textContent = kb(p.size); });
        }
        if (table) {
          const w = table.insertRow();
          const a = document.createElement('a');
          a.href = `/releases/${p.file}`;
          a.textContent = p.file;
          w.insertCell().append(a);
          w.insertCell().textContent = p.name;
          w.insertCell().textContent = kb(p.size);
          const c = document.createElement('code');
          c.textContent = p.sha256;
          w.insertCell().append(c);
          const pod = document.createElement('a');
          pod.href = `/releases/${p.file}.minisig`;
          pod.textContent = 'minisig';
          w.insertCell().append(pod);
        }
      }
    })
    .catch(() => {
      document.querySelectorAll('[data-blad-manifestu]').forEach((el) => { el.hidden = false; });
    });
  const key = document.getElementById('klucz-publiczny');
  if (key) {
    fetch('/releases/danaco-too-minisign.pub', { cache: 'no-cache' })
      .then((o) => (o.ok ? o.text() : Promise.reject(new Error(String(o.status)))))
      .then((t) => { key.textContent = t.trim(); })
      .catch(() => undefined);
  }
})();
