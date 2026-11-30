// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Danaco Too — wspólny skrypt makiet: pasek ekranów, przełącznik motywu (zapamiętany), drobne interakcje.
(() => {
  const EKRANY = [
    ['00', 'too-00-system.html', 'System projektowy'],
    ['01', 'too-01-rozmowa-telefon.html', 'Rozmowa — telefon'],
    ['02', 'too-02-rozmowa-komputer.html', 'Rozmowa — komputer'],
    ['03', 'too-03-glos-samochod.html', 'Głos i samochód'],
    ['04', 'too-04-pamiec.html', 'Pamięć'],
    ['05', 'too-05-kontekst.html', 'Kontekst'],
    ['06', 'too-06-wiadomosci.html', 'Wiadomości'],
    ['07', 'too-07-decyzje-agenci.html', 'Decyzje i agenci'],
    ['08', 'too-08-przybornik-krawedzi.html', 'Przybornik krawędzi'],
    ['09', 'too-09-pomocnik-kursora.html', 'Pomocnik kursora'],
    ['10', 'too-10-nakladka-przegladarki.html', 'Nakładka przeglądarki'],
    ['11', 'too-11-ustawienia.html', 'Ustawienia'],
    ['12', 'too-12-dziennik-dzialan.html', 'Dziennik działań'],
    ['13', 'too-13-powiadomienia.html', 'Powiadomienia'],
  ];
  const html = document.documentElement;
  const zapisany = localStorage.getItem('too-motyw');
  const parametr = new URLSearchParams(location.search).get('motyw');
  const motyw = parametr || zapisany || 'ciemny';
  if (motyw === 'jasny') html.removeAttribute('data-theme'); else html.setAttribute('data-theme', 'dark');

  const ikona = (id, klasa = 'too-i') => `<svg class="${klasa}" aria-hidden="true"><use href="too-ikony.svg#${id}"/></svg>`;
  window.tooIkona = ikona;

  document.addEventListener('DOMContentLoaded', () => {
    const pasek = document.querySelector('[data-too-pasek]');
    if (pasek) {
      const biezacy = location.pathname.split('/').pop();
      pasek.className = 'too-makieta-pasek';
      pasek.innerHTML = `
        <a class="too-makieta-pasek__marka" href="too-00-system.html" aria-label="Danaco Too — system projektowy">
          <img src="logo/too-sygnet.svg" width="28" height="28" alt=""><span>danaco</span><b>too</b>
        </a>
        <nav class="too-makieta-pasek__ekrany" aria-label="Ekrany makiet">
          ${EKRANY.map(([n, plik, tytul]) => `<a href="${plik}" title="${tytul}"${plik === biezacy ? ' aria-current="page"' : ''}>${n}</a>`).join('')}
        </nav>
        <button class="too-motyw" type="button" aria-label="Przełącz motyw jasny lub ciemny">
          <span class="too-motyw__galka">${ikona('i-slonce', 'too-i too-motyw__slonce')}${ikona('i-ksiezyc', 'too-i too-motyw__ksiezyc')}</span>
        </button>`;
      pasek.querySelector('.too-motyw').addEventListener('click', () => {
        const ciemny = html.getAttribute('data-theme') === 'dark';
        if (ciemny) html.removeAttribute('data-theme'); else html.setAttribute('data-theme', 'dark');
        localStorage.setItem('too-motyw', ciemny ? 'jasny' : 'ciemny');
      });
    }
    // Przełączniki, segmenty i chipy działają na makiecie.
    document.querySelectorAll('.too-przelacznik').forEach((p) => p.addEventListener('click', () => p.setAttribute('aria-checked', String(p.getAttribute('aria-checked') !== 'true'))));
    document.querySelectorAll('.too-segment').forEach((s) => s.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      s.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    }));
    document.querySelectorAll('.too-chip[aria-pressed]').forEach((c) => c.addEventListener('click', () => c.setAttribute('aria-pressed', String(c.getAttribute('aria-pressed') !== 'true'))));
    document.querySelectorAll('[data-too-mikrofon]').forEach((m) => m.addEventListener('click', () => {
      m.classList.toggle('too-mikrofon--aktywny');
      const fala = document.querySelector(m.dataset.tooMikrofon);
      if (fala) fala.classList.toggle('too-fala--cicha');
    }));
  });
})();
