# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Integracje rdzenia: poczta JMAP, kalendarz CalDAV, klasyfikacja, szkice, kontekst, telefon.

Treść zewnętrzna (wiadomości, SMS) jest wyłącznie danymi: model dostaje ją osobnym kanałem, bez narzędzi,
a jego wyjście przechodzi kontrolę `policy.sprawdz_wyjscie_modelu`.
"""
