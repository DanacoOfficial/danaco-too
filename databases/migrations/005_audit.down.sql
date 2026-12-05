-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
-- https://github.com/DanacoOfficial | support@danaco-group.pl
-- Powrót migracji 0005. Dziennik audytowy jest nienaruszalny: DROP TABLE wymaga właściciela bazy (wyzwalacze nie
-- blokują DROP). Wykonywać tylko świadomie, po zarchiwizowaniu dziennika.
DROP FUNCTION IF EXISTS audit_log_verify();
DROP TABLE IF EXISTS audit_log;
DROP FUNCTION IF EXISTS audit_log_chain();
DROP FUNCTION IF EXISTS audit_log_immutable();
DROP FUNCTION IF EXISTS audit_log_entry_hash(bytea, timestamptz, text, text, text, text, bytea, text, text, text, uuid);
