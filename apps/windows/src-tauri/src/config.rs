// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/windows/src-tauri/src/config.rs
// Responsibility:   Holds the fixed limits of the Windows client back end.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
//! Stałe części natywnej klienta Windows: limity narzędzia `app.launch` i dziennika technicznego.

/// Maksymalna liczba argumentów wiersza poleceń narzędzia `app.launch` (zapora przed nadużyciem).
pub const ARGS_LIMIT: usize = 32;
/// To jest maksymalna długość programu i pojedynczego argumentu narzędzia `app.launch`.
pub const ARG_LENGTH_LIMIT: usize = 4096;
/// Górny rozmiar pliku dziennika, po którym następuje rotacja (too.log, następnie too.log.1). Zapis bez limitu rósłby bez końca.
pub const LOG_LIMIT: u64 = 512 * 1024;
/// To jest górna długość pojedynczego wiersza dziennika (ucięcie treści doklejanej z zewnątrz).
pub const LOG_LINE_LIMIT: usize = 1000;

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
