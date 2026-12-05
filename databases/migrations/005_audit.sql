-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
-- https://github.com/DanacoOfficial | support@danaco-group.pl
--
-- Module:           databases/migrations/005_audit.sql
-- Responsibility:   Implements 005_audit.
-- Dependencies:     none
-- Author:           Danaco Official
-- Version:          1.0.0, 2026-12-05
-- License:          see the LICENSE file or https://www.danaco-group.pl

-- Danaco Too — migracja 0005: dziennik audytowy (PC1 §4.6): łańcuch skrótów, brak UPDATE/DELETE/TRUNCATE.
-- Bez treści wiadomości: tylko skróty parametrów i parametry zredagowane. Idempotentna.

CREATE TABLE IF NOT EXISTS audit_log (
    id               bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    ts               timestamptz NOT NULL DEFAULT now(),
    actor            text        NOT NULL,   -- device:<id> | rule:<id> | admin:<nazwa> | system
    plane            text        NOT NULL,   -- command | content | system
    action           text        NOT NULL,   -- obszar.czynnosc
    level            text        NOT NULL CHECK (level IN ('read', 'change', 'critical')),
    params_hash      bytea,
    params_redacted  jsonb,                  -- tylko zredagowane parametry, nigdy pełna treść
    approval_id      text,
    result           text        NOT NULL,
    undo_token       text,
    conversation_id  uuid,
    prev_hash        bytea,                  -- skrót poprzedniego wpisu (NULL tylko dla pierwszego)
    entry_hash       bytea       NOT NULL,   -- skrót tego wpisu (łańcuch)
    chain_seq        bigint      NOT NULL    -- kolejność w łańcuchu nadawana pod blokadą (id bywa przydzielone wcześniej)
);
CREATE UNIQUE INDEX IF NOT EXISTS audit_log_chain_seq_uq ON audit_log (chain_seq);
CREATE INDEX IF NOT EXISTS audit_log_ts_idx ON audit_log (ts);
CREATE INDEX IF NOT EXISTS audit_log_actor_idx ON audit_log (actor, ts);
CREATE INDEX IF NOT EXISTS audit_log_action_idx ON audit_log (action, ts);
CREATE INDEX IF NOT EXISTS audit_log_conversation_idx ON audit_log (conversation_id) WHERE conversation_id IS NOT NULL;

-- Skrót wpisu: niezależny od strefy czasowej sesji (czas zawsze w UTC).
CREATE OR REPLACE FUNCTION audit_log_entry_hash(
    poprzedni bytea, ts timestamptz, actor text, plane text, action text, level text,
    params_hash bytea, approval_id text, result text, undo_token text, conversation_id uuid
) RETURNS bytea LANGUAGE sql IMMUTABLE AS $$
    SELECT sha256(convert_to(concat_ws('|',
        coalesce(encode(poprzedni, 'hex'), ''),
        to_char(ts AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US'),
        actor, plane, action, level,
        coalesce(encode(params_hash, 'hex'), ''), coalesce(approval_id, ''),
        result, coalesce(undo_token, ''), coalesce(conversation_id::text, '')),
        'UTF8'))
$$;

-- Wylicza prev_hash i entry_hash przy wstawieniu; serializuje zapisy, żeby łańcuch był jednoznaczny.
CREATE OR REPLACE FUNCTION audit_log_chain() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    poprzedni bytea;
    ostatnia  bigint;
BEGIN
    -- Blokada serializuje zapisy; numer w łańcuchu powstaje już pod blokadą, bo identyfikator (id) bywa przydzielony
    -- przed jej zdobyciem i przy zapisach współbieżnych nie odzwierciedla kolejności łączenia skrótów.
    PERFORM pg_advisory_xact_lock(hashtext('danaco_too_audit_log'));
    SELECT entry_hash, chain_seq INTO poprzedni, ostatnia FROM audit_log ORDER BY chain_seq DESC LIMIT 1;
    NEW.chain_seq := coalesce(ostatnia, 0) + 1;
    NEW.prev_hash := poprzedni;
    NEW.entry_hash := audit_log_entry_hash(poprzedni, NEW.ts, NEW.actor, NEW.plane, NEW.action,
        NEW.level, NEW.params_hash, NEW.approval_id, NEW.result, NEW.undo_token, NEW.conversation_id);
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS audit_log_chain_trg ON audit_log;
CREATE TRIGGER audit_log_chain_trg
    BEFORE INSERT ON audit_log
    FOR EACH ROW EXECUTE FUNCTION audit_log_chain();

-- Dziennik jest tylko do dopisywania.
CREATE OR REPLACE FUNCTION audit_log_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'audit_log jest tylko do dopisywania (operacja % zabroniona)', TG_OP;
END;
$$;

DROP TRIGGER IF EXISTS audit_log_no_update_delete ON audit_log;
CREATE TRIGGER audit_log_no_update_delete
    BEFORE UPDATE OR DELETE ON audit_log
    FOR EACH ROW EXECUTE FUNCTION audit_log_immutable();

DROP TRIGGER IF EXISTS audit_log_no_truncate ON audit_log;
CREATE TRIGGER audit_log_no_truncate
    BEFORE TRUNCATE ON audit_log
    FOR EACH STATEMENT EXECUTE FUNCTION audit_log_immutable();

-- Kontrola łańcucha: zwraca id pierwszego wpisu o błędnym skrócie albo łączu (NULL = łańcuch poprawny).
CREATE OR REPLACE FUNCTION audit_log_verify() RETURNS bigint LANGUAGE sql STABLE AS $$
    SELECT id FROM (
        SELECT a.id, a.chain_seq, a.prev_hash, a.entry_hash,
               lag(a.entry_hash) OVER (ORDER BY a.chain_seq) AS poprzedni_skrot,
               audit_log_entry_hash(lag(a.entry_hash) OVER (ORDER BY a.chain_seq), a.ts, a.actor, a.plane, a.action,
                   a.level, a.params_hash, a.approval_id, a.result, a.undo_token, a.conversation_id) AS oczekiwany
        FROM audit_log a
    ) w
    WHERE w.entry_hash IS DISTINCT FROM w.oczekiwany OR w.prev_hash IS DISTINCT FROM w.poprzedni_skrot
    ORDER BY chain_seq LIMIT 1
$$;

-- Rola aplikacji (tworzona przez wdrożenie, mapowana pg_ident): INSERT i SELECT na audit_log, bez UPDATE/DELETE.
-- Przykład (wykonuje wdrożenie, nie migracja):
--   GRANT SELECT, INSERT ON audit_log TO too_app;

-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
-- Support: support@danaco-group.pl
