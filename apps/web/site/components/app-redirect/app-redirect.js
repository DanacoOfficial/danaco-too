// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/site/components/app-redirect/app-redirect.js
// Responsibility:   Implements app-redirect.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
// Komponent app-redirect: aplikacja web przeniosła się z / pod /app/. Stare zakładki i skróty w postaci
// https://too.danaco-group.pl/#<ekran> (trasy aplikacji w części po #) trafiają do /app/#<ekran>. Kotwice sekcji
// witryny (#funkcje, #platformy, …) zostają na stronie.
const SITE_ANCHORS = new Set(['', '#', '#start', '#funkcje', '#platformy', '#bezpieczenstwo', '#pytania', '#kontakt', '#tresc']);
export function mount() {
  const hash = location.hash;
  if (location.pathname === '/' && !SITE_ANCHORS.has(hash) && /^#\/?[a-z]/.test(hash)) {
    location.replace('/app/' + hash);
  }
}
mount();

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
