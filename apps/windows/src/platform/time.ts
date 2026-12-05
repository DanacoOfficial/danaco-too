// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/windows/src/platform/time.ts
// Responsibility:   Implements time.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
// Czas do podpisów żądań: zegar komputera poprawiony o różnicę wobec rdzenia (nagłówek Date odpowiedzi).
// Rdzeń odrzuca żądania ze znacznikiem czasu spoza wąskiego okna, a zegar Windows bywa przesunięty
// (zła strefa przy zegarze sprzętowym, maszyna bez NTP) — wtedy logowanie kończyłoby się E_UNAUTHORIZED.
// Logika jest wspólna z klientem webowym (apps/web/src/core/time.ts): jedno przesunięcie dla podpisów, strumienia i żądań.
export { coreTime, clockOffset, setFromHeaderDate } from '../../../web/src/core/time.ts';

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
