// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Danaco Too — wspólny skrypt makiet: pasek ekranów, przełącznik motywu (zapamiętany), drobne interakcje.
(() => {
  const SCREENS = [
    ['00', 'too-00-system.html', 'System projektowy'],
    ['01', 'too-01-conversation-phone.html', 'Rozmowa — telefon'],
    ['02', 'too-02-conversation-desktop.html', 'Rozmowa — komputer'],
    ['03', 'too-03-voice-car.html', 'Głos i samochód'],
    ['04', 'too-04-memory.html', 'Pamięć'],
    ['05', 'too-05-context.html', 'Kontekst'],
    ['06', 'too-06-messages.html', 'Wiadomości'],
    ['07', 'too-07-decisions-agents.html', 'Decyzje i agenci'],
    ['08', 'too-08-edge-toolbox.html', 'Przybornik krawędzi'],
    ['09', 'too-09-cursor-assistant.html', 'Pomocnik kursora'],
    ['10', 'too-10-browser-overlay.html', 'Nakładka przeglądarki'],
    ['11', 'too-11-settings.html', 'Ustawienia'],
    ['12', 'too-12-activity-log.html', 'Dziennik działań'],
    ['13', 'too-13-notifications.html', 'Powiadomienia'],
  ];
  const html = document.documentElement;
  const saved = localStorage.getItem('too-motyw');
  const param = new URLSearchParams(location.search).get('motyw');
  const theme = param || saved || 'ciemny';
  if (theme === 'jasny') html.removeAttribute('data-theme'); else html.setAttribute('data-theme', 'dark');

  const icon = (id, className = 'too-i') => `<svg class="${className}" aria-hidden="true"><use href="too-icons.svg#${id}"/></svg>`;
  window.tooIcon = icon;

  document.addEventListener('DOMContentLoaded', () => {
    const bar = document.querySelector('[data-too-pasek]');
    if (bar) {
      const current = location.pathname.split('/').pop();
      bar.className = 'too-makieta-pasek';
      bar.innerHTML = `
        <a class="too-makieta-pasek__marka" href="too-00-system.html" aria-label="Danaco Too — system projektowy">
          <img src="logo/too-symbol.svg" width="28" height="28" alt=""><span>danaco</span><b>too</b>
        </a>
        <nav class="too-makieta-pasek__ekrany" aria-label="Ekrany makiet">
          ${SCREENS.map(([n, file, title]) => `<a href="${file}" title="${title}"${file === current ? ' aria-current="page"' : ''}>${n}</a>`).join('')}
        </nav>
        <button class="too-motyw" type="button" aria-label="Przełącz motyw jasny lub ciemny">
          <span class="too-motyw__galka">${icon('i-slonce', 'too-i too-motyw__slonce')}${icon('i-ksiezyc', 'too-i too-motyw__ksiezyc')}</span>
        </button>`;
      bar.querySelector('.too-motyw').addEventListener('click', () => {
        const dark = html.getAttribute('data-theme') === 'dark';
        if (dark) html.removeAttribute('data-theme'); else html.setAttribute('data-theme', 'dark');
        localStorage.setItem('too-motyw', dark ? 'jasny' : 'ciemny');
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
      const wave = document.querySelector(m.dataset.tooMicrophone);
      if (wave) wave.classList.toggle('too-fala--cicha');
    }));
  });
})();
