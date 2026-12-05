// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/site/components/page-header/page-header.js
// Responsibility:   Implements page-header.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
// Komponent page-header: rozwijanie menu na wąskim ekranie (klawiatura: Escape zamyka) i zaznaczenie bieżącej strony.
export function mount(root) {
  const button = root.querySelector('[data-header-menu]');
  const navigation = root.querySelector('#page-header-navigation');
  if (!button || !navigation) return;
  const set = (isOpen) => {
    button.setAttribute('aria-expanded', String(isOpen));
    navigation.classList.toggle('page-header-open', isOpen);
  };
  button.addEventListener('click', () => set(button.getAttribute('aria-expanded') !== 'true'));
  navigation.addEventListener('click', (e) => { if (e.target.closest('a')) set(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { set(false); } });
  for (const a of navigation.querySelectorAll('ul a')) {
    if (a.getAttribute('href') === location.pathname) a.setAttribute('aria-current', 'page');
  }
}
const root = document.querySelector('.page-header');
if (root) mount(root);

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
