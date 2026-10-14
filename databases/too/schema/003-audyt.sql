-- Danaco Too — plik 3/3: dziennik audytowy (PC1 §4.6): łańcuch skrótów, brak UPDATE/DELETE.

CREATE TABLE audit_log (
    id               bigserial   PRIMARY KEY,
    ts               timestamptz NOT NULL DEFAULT now(),
    actor            text        NOT NULL,   -- device:<id> | rule:<id> | system
    plane            text        NOT NULL,
    action           text        NOT NULL,   -- obszar.czynnosc
    level            text        NOT NULL CHECK (level IN ('read', 'change', 'critical')),
    params_hash      bytea,
    params_redacted  jsonb,                  -- tylko zredagowane parametry, nigdy pełna treść
    approval_id      text,
    result           text        NOT NULL,
    undo_token       text,
    conversation_id  uuid,
    prev_hash        bytea,                  -- skrót poprzedniego wpisu (NULL tylko dla pierwszego)
    entry_hash       bytea       NOT NULL    -- skrót tego wpisu (łańcuch)
);
CREATE INDEX audit_log_ts_idx ON audit_log (ts);
CREATE INDEX audit_log_actor_idx ON audit_log (actor, ts);

-- Wylicza prev_hash i entry_hash przy wstawieniu; serializuje zapisy, żeby łańcuch był jednoznaczny.
CREATE FUNCTION audit_log_chain() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    poprzedni bytea;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtext('danaco_too_audit_log'));
    SELECT entry_hash INTO poprzedni FROM audit_log ORDER BY id DESC LIMIT 1;
    NEW.prev_hash := poprzedni;
    NEW.entry_hash := sha256(convert_to(concat_ws('|',
        coalesce(encode(poprzedni, 'hex'), ''), NEW.ts::text, NEW.actor, NEW.plane, NEW.action,
        NEW.level, coalesce(encode(NEW.params_hash, 'hex'), ''), coalesce(NEW.approval_id, ''),
        NEW.result, coalesce(NEW.undo_token, ''), coalesce(NEW.conversation_id::text, '')),
        'UTF8'));
    RETURN NEW;
END;
$$;

CREATE TRIGGER audit_log_chain_trg
    BEFORE INSERT ON audit_log
    FOR EACH ROW EXECUTE FUNCTION audit_log_chain();

-- Dziennik jest tylko do dopisywania.
CREATE FUNCTION audit_log_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'audit_log jest tylko do dopisywania (operacja % zabroniona)', TG_OP;
END;
$$;

CREATE TRIGGER audit_log_no_update_delete
    BEFORE UPDATE OR DELETE ON audit_log
    FOR EACH ROW EXECUTE FUNCTION audit_log_immutable();

CREATE TRIGGER audit_log_no_truncate
    BEFORE TRUNCATE ON audit_log
    FOR EACH STATEMENT EXECUTE FUNCTION audit_log_immutable();

-- Rola aplikacji (tworzona przez wdrożenie, mapowana pg_ident): INSERT i SELECT na audit_log, bez UPDATE/DELETE.
-- Przykład (nie wykonywany w C0):
--   GRANT SELECT, INSERT ON audit_log TO too_app;
--   GRANT USAGE ON SEQUENCE audit_log_id_seq TO too_app;
