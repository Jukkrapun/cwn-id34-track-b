BEGIN;
SELECT pg_advisory_xact_lock(4205);

CREATE TABLE IF NOT EXISTS units (
    code text PRIMARY KEY,
    name text NOT NULL
);
INSERT INTO units (code, name) VALUES ('U1', 'ทีมอีเมล'), ('U2', 'ทีมแชต')
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS users (
    id serial PRIMARY KEY,
    username text NOT NULL UNIQUE,
    password_hash text NOT NULL,
    role text NOT NULL CHECK (role IN ('submitter','reviewer','admin')),
    unit text REFERENCES units(code),
    CHECK ((role = 'submitter') = (unit IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS batches (
    id bigserial PRIMARY KEY,
    user_id integer NOT NULL REFERENCES users(id),
    unit text NOT NULL REFERENCES units(code),
    urgent boolean NOT NULL DEFAULT false,
    item_count integer NOT NULL CHECK (item_count BETWEEN 1 AND 30),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (id, unit, urgent)
);

CREATE SEQUENCE IF NOT EXISTS item_seq START WITH 1;
CREATE TABLE IF NOT EXISTS items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    batch_id bigint NOT NULL,
    idx integer NOT NULL CHECK (idx > 0),
    unit text NOT NULL,
    urgent boolean NOT NULL DEFAULT false,
    line text NOT NULL,
    customer_text text NOT NULL,
    text_len integer NOT NULL CHECK (text_len BETWEEN 1 AND 500),
    status text NOT NULL DEFAULT 'QUEUED'
        CHECK (status IN ('QUEUED','PROCESSING','OK','WARN','ALERT','INVALID','ERROR')),
    system_status text CHECK (system_status IN ('OK','WARN','ALERT','INVALID','ERROR')),
    seq bigint UNIQUE,
    attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 3),
    last_upstream text,
    last_request_id text,
    ttft_ms integer,
    reply_draft text NOT NULL DEFAULT '',
    reply_text text,
    raw jsonb,
    answer jsonb,
    error text,
    received_at timestamptz NOT NULL DEFAULT now(),
    picked_at timestamptz,
    finished_at timestamptz,
    -- Read aliases for reporting. Writers use the ER columns above.
    text text GENERATED ALWAYS AS (line) STORED,
    line_no integer GENERATED ALWAYS AS (idx) STORED,
    l integer GENERATED ALWAYS AS (text_len) STORED,
    original_status text GENERATED ALWAYS AS (system_status) STORED,
    submitted_at timestamptz GENERATED ALWAYS AS (received_at) STORED,
    submit_date date GENERATED ALWAYS AS ((received_at AT TIME ZONE 'Asia/Bangkok')::date) STORED,
    x_upstream text GENERATED ALWAYS AS (last_upstream) STORED,
    x_request_id text GENERATED ALWAYS AS (last_request_id) STORED,
    category text GENERATED ALWAYS AS (answer->>'category') STORED,
    intent text GENERATED ALWAYS AS (answer->>'intent') STORED,
    conf_pct integer GENERATED ALWAYS AS ((answer->>'conf_pct')::integer) STORED,
    reply_len integer GENERATED ALWAYS AS ((answer->>'reply_len')::integer) STORED,
    FOREIGN KEY (batch_id, unit, urgent) REFERENCES batches(id, unit, urgent),
    UNIQUE (batch_id, idx)
);
CREATE INDEX IF NOT EXISTS items_outbox_idx ON items(status, urgent, batch_id, idx);
CREATE INDEX IF NOT EXISTS items_unit_received_idx ON items(unit, received_at);
CREATE INDEX IF NOT EXISTS items_report_idx ON items(submit_date, unit);

CREATE TABLE IF NOT EXISTS attempts (
    id bigserial PRIMARY KEY,
    item_id uuid NOT NULL REFERENCES items(id),
    n integer NOT NULL CHECK (n BETWEEN 1 AND 3),
    t_send timestamptz NOT NULL DEFAULT now(),
    t_first timestamptz,
    t_end timestamptz,
    http_status integer,
    x_upstream text,
    request_id text,
    error text,
    UNIQUE (item_id, n)
);

CREATE TABLE IF NOT EXISTS overrides (
    id bigserial PRIMARY KEY,
    item_id uuid NOT NULL REFERENCES items(id),
    from_status text NOT NULL CHECK (from_status IN ('OK','WARN','ALERT','INVALID')),
    to_status text NOT NULL CHECK (to_status IN ('OK','WARN','ALERT','INVALID')),
    reason text NOT NULL CHECK (char_length(btrim(reason)) >= 10),
    reviewer_id integer NOT NULL REFERENCES users(id),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS overrides_history_idx ON overrides(item_id, id);

-- Test reset uses TRUNCATE. Ordinary edits must preserve the audit trail.
CREATE OR REPLACE FUNCTION guard_triage_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Cannot modify history in %', TG_TABLE_NAME;
END;
$$;
CREATE OR REPLACE TRIGGER overrides_append_only BEFORE UPDATE OR DELETE ON overrides
FOR EACH ROW EXECUTE FUNCTION guard_triage_history();
CREATE OR REPLACE TRIGGER preserve_system_status BEFORE UPDATE OF system_status ON items
FOR EACH ROW WHEN (OLD.system_status IS NOT NULL AND NEW.system_status IS DISTINCT FROM OLD.system_status)
EXECUTE FUNCTION guard_triage_history();

CREATE TABLE IF NOT EXISTS dispatcher_state (
    id integer PRIMARY KEY CHECK (id = 1),
    paused boolean NOT NULL DEFAULT false,
    consecutive_urgent integer NOT NULL DEFAULT 0 CHECK (consecutive_urgent >= 0)
);
INSERT INTO dispatcher_state (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS upstream_stats (
    upstream text PRIMARY KEY,
    count integer NOT NULL DEFAULT 0 CHECK (count >= 0),
    last_ok_at timestamptz,
    last_fail_at timestamptz,
    last_result text CHECK (last_result IN ('ok','fail'))
);
COMMIT;
