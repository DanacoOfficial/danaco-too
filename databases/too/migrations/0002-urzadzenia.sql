-- Danaco Too — migracja 0002: urządzenia, kody rejestracji, nonce żądań (ADR-12). Idempotentna.

-- Rejestr urządzeń. public_key = klucz publiczny Ed25519 (32 bajty, Base64).
CREATE TABLE IF NOT EXISTS devices (
    id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    type        text        NOT NULL CHECK (type IN ('android', 'windows', 'browser')),
    name        text        NOT NULL,
    public_key  text        NOT NULL,
    level       text        NOT NULL CHECK (level IN ('full', 'browser')),
    role        text        NOT NULL DEFAULT 'none' CHECK (role IN ('none', 'sms_gateway')),
    created_at  timestamptz NOT NULL DEFAULT now(),
    last_seen   timestamptz,
    revoked_at  timestamptz,
    revoked_by  text,
    key_rotated_at timestamptz
);
-- Jedno urządzenie z rolą bramki SMS naraz (ADR-11).
CREATE UNIQUE INDEX IF NOT EXISTS devices_one_sms_gateway
    ON devices (role) WHERE role = 'sms_gateway' AND revoked_at IS NULL;
-- Ten sam klucz nie może należeć do dwóch aktywnych urządzeń.
CREATE UNIQUE INDEX IF NOT EXISTS devices_active_public_key
    ON devices (public_key) WHERE revoked_at IS NULL;

-- Kody rejestracji: tylko skrót, 10 minut ważności, jednorazowe (zatwierdza je Danaco Official w sesji).
CREATE TABLE IF NOT EXISTS pairing_codes (
    code_hash   bytea       PRIMARY KEY,
    created_at  timestamptz NOT NULL DEFAULT now(),
    expires_at  timestamptz NOT NULL,
    used_at     timestamptz,
    device_id   uuid        REFERENCES devices (id),
    created_by  text        NOT NULL DEFAULT 'admin'
);
CREATE INDEX IF NOT EXISTS pairing_codes_expires_idx ON pairing_codes (expires_at);

-- Jednorazowe nonce podpisanych żądań (ochrona przed powtórzeniem; czyszczone przez retencję).
CREATE TABLE IF NOT EXISTS request_nonces (
    device_id   uuid        NOT NULL,
    nonce       text        NOT NULL,
    expires_at  timestamptz NOT NULL,
    PRIMARY KEY (device_id, nonce)
);
CREATE INDEX IF NOT EXISTS request_nonces_expires_idx ON request_nonces (expires_at);
