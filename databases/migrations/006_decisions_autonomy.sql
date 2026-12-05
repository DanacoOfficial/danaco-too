-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
-- https://github.com/DanacoOfficial | support@danaco-group.pl
--
-- Module:           databases/migrations/006_decisions_autonomy.sql
-- Responsibility:   Implements 006_decisions_autonomy.
-- Dependencies:     none
-- Author:           Danaco Official
-- Version:          1.0.0, 2026-12-05
-- License:          see the LICENSE file or https://www.danaco-group.pl

-- Danaco Too — migracja 0006: lustro eksportu decyzji (PC1 §3.1) i ustawienia autonomii (PC1 §C5). Idempotentna.
-- {{DEFAULT_AUTONOMY}} = domyślny poziom autonomii (0–3, domyślnie 1).

-- Lustro pliku eksportu decyzji (work-decisions/<konto>-<sesja8>.json); eksport pozostaje źródłem prawdy.
CREATE TABLE IF NOT EXISTS decisions (
    id              text        PRIMARY KEY,   -- <konto>-<sesja8>:<id decyzji>
    export_key      text        NOT NULL,      -- <konto>-<sesja8>
    decision_id     text        NOT NULL,
    session_id      text,
    account         text,
    place           text,
    session_title   text,
    session_status  text,
    kind            text        NOT NULL,
    point_nr        integer,
    title           text        NOT NULL,
    summary         text        NOT NULL DEFAULT '',
    irreversible    boolean     NOT NULL DEFAULT false,
    options         jsonb       NOT NULL DEFAULT '[]'::jsonb,
    state           text        NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'resolved', 'withdrawn')),
    resolution      text,
    created_at      timestamptz,
    resolved_at     timestamptz,
    first_seen_at   timestamptz NOT NULL DEFAULT now(),
    last_seen_at    timestamptz NOT NULL DEFAULT now(),
    shown_at        timestamptz                -- „pokaż w sesji”: kiedy użytkownik poprosił o wskazanie sesji
);
CREATE INDEX IF NOT EXISTS decisions_state_idx ON decisions (state, first_seen_at DESC);
CREATE INDEX IF NOT EXISTS decisions_export_idx ON decisions (export_key);

-- Ustawienia autonomii odpowiedzi per kategoria; '*' = poziom domyślny.
-- locked_max_level = 0 oznacza kategorię wyłączoną (blokada w kodzie, nie do podniesienia ustawieniem).
CREATE TABLE IF NOT EXISTS autonomy_settings (
    category          text        PRIMARY KEY,
    level             smallint    NOT NULL CHECK (level BETWEEN 0 AND 3),
    locked_max_level  smallint    NOT NULL DEFAULT 3 CHECK (locked_max_level BETWEEN 0 AND 3),
    description       text        NOT NULL DEFAULT '',
    updated_at        timestamptz NOT NULL DEFAULT now(),
    updated_by        text        NOT NULL DEFAULT 'system',
    CHECK (level <= locked_max_level)
);

INSERT INTO autonomy_settings (category, level, locked_max_level, description) VALUES
    ('*',                 {{DEFAULT_AUTONOMY}}, 3, 'poziom domyślny dla kategorii bez własnego ustawienia'),
    ('personal_family',   1, 3, 'osobiste i rodzina'),
    ('scheduling',        1, 3, 'umawianie terminów i logistyka'),
    ('acknowledgements',  1, 3, 'potwierdzenia odbioru'),
    ('work_admin',        1, 2, 'praca i administracja Danaco'),
    ('clients_legal',     0, 0, 'sprawy klientów i prawne (wyłączona, wymaga osobnej zgody)'),
    ('finance',           0, 0, 'finanse: płatności, faktury, banki (wyłączona, wymaga osobnej zgody)'),
    ('commitments',       0, 0, 'zobowiązania: zgoda, termin, cena, umowa (wyłączona, wymaga osobnej zgody)'),
    ('one_time_codes',    0, 0, 'kody jednorazowe i hasła (nigdy: brak odpowiedzi, brak zapisu treści)'),
    ('spam',              0, 0, 'reklamy i spam (archiwizacja)'),
    ('unknown_sender',    0, 0, 'nadawca nieznany (podsumowanie, ręczne decyzje)'),
    ('uncertain',         0, 0, 'pewność klasyfikacji poniżej 0,7 (tylko podsumowanie)')
ON CONFLICT (category) DO NOTHING;

-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
-- Support: support@danaco-group.pl
