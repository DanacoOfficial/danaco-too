// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Komponent page-header: rozwijanie menu na wąskim ekranie (klawiatura: Escape zamyka) i zaznaczenie bieżącej strony.
export function zamontuj(korzen) {
  const przycisk = korzen.querySelector('[data-naglowek-menu]');
  const nawigacja = korzen.querySelector('#page-header-nawigacja');
  if (!przycisk || !nawigacja) return;
  const ustaw = (otwarte) => {
    przycisk.setAttribute('aria-expanded', String(otwarte));
    nawigacja.classList.toggle('page-header-otwarte', otwarte);
  };
  przycisk.addEventListener('click', () => ustaw(przycisk.getAttribute('aria-expanded') !== 'true'));
  nawigacja.addEventListener('click', (e) => { if (e.target.closest('a')) ustaw(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { ustaw(false); } });
  for (const a of nawigacja.querySelectorAll('ul a')) {
    if (a.getAttribute('href') === location.pathname) a.setAttribute('aria-current', 'page');
  }
}
const korzen = document.querySelector('.page-header');
if (korzen) zamontuj(korzen);
