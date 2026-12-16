BEGIN;
CREATE ROLE order_desk LOGIN;
REVOKE ALL ON DATABASE order_lab FROM PUBLIC;
GRANT CONNECT ON DATABASE order_lab TO order_desk;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;

CREATE TABLE accounts (
  account text PRIMARY KEY CHECK(account IN ('A','B')),
  persona text NOT NULL UNIQUE
);
CREATE TABLE runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account text NOT NULL REFERENCES accounts,
  started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  archived_at timestamptz,
  next_ref integer NOT NULL DEFAULT 17,
  revision integer NOT NULL DEFAULT 0,
  UNIQUE(id,account)
);
CREATE UNIQUE INDEX one_active_run ON runs(account) WHERE archived_at IS NULL;

CREATE TABLE drafts (
  run_id uuid NOT NULL REFERENCES runs,
  reference text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(run_id,reference)
);
CREATE TABLE orders (
  id integer GENERATED ALWAYS AS IDENTITY (START WITH 301) PRIMARY KEY,
  run_id uuid NOT NULL,
  account text NOT NULL,
  reference text NOT NULL,
  instrument text NOT NULL CHECK(instrument='SIM-A'),
  kind text NOT NULL CHECK(kind='Market'),
  side text NOT NULL CHECK(side IN ('Buy','Sell')),
  quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 9999),
  filled integer NOT NULL DEFAULT 0 CHECK(filled BETWEEN 0 AND quantity),
  cancelled integer NOT NULL DEFAULT 0 CHECK(cancelled BETWEEN 0 AND quantity-filled),
  outstanding integer GENERATED ALWAYS AS (quantity-filled-cancelled) STORED,
  state text GENERATED ALWAYS AS
    (CASE WHEN cancelled>0 THEN 'Cancelled' WHEN filled=quantity THEN 'Filled' WHEN filled=0 THEN 'Accepted' ELSE 'Partially filled' END) STORED,
  accepted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(run_id,account) REFERENCES runs(id,account),
  FOREIGN KEY(run_id,reference) REFERENCES drafts,
  UNIQUE(run_id,account,reference),
  UNIQUE(run_id,id)
);
CREATE TABLE requests (
  id integer GENERATED ALWAYS AS IDENTITY (START WITH 101) PRIMARY KEY,
  run_id uuid NOT NULL REFERENCES runs,
  reference text NOT NULL,
  terms jsonb NOT NULL,
  outcome text NOT NULL CHECK(outcome IN ('Created','Replayed','Conflict','Rejected')),
  order_id integer,
  received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(run_id,order_id) REFERENCES orders(run_id,id)
);
CREATE INDEX requests_by_run ON requests(run_id,id);
CREATE TABLE executions (
  run_id uuid NOT NULL,
  id text NOT NULL,
  order_id integer NOT NULL,
  quantity integer NOT NULL CHECK(quantity>0),
  executed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(run_id,id),
  FOREIGN KEY(run_id,order_id) REFERENCES orders(run_id,id)
);
CREATE TABLE positions (
  run_id uuid PRIMARY KEY REFERENCES runs,
  instrument text NOT NULL DEFAULT 'SIM-A' CHECK(instrument='SIM-A'),
  net bigint NOT NULL DEFAULT 0
);
CREATE TABLE events (
  run_id uuid NOT NULL REFERENCES runs,
  seq integer NOT NULL,
  happened_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  action text NOT NULL,
  reference text NOT NULL,
  detail text NOT NULL,
  PRIMARY KEY(run_id,seq)
);
INSERT INTO accounts VALUES ('A','demo-a'),('B','demo-b');
WITH r AS (INSERT INTO runs(account) SELECT account FROM accounts RETURNING id)
INSERT INTO positions(run_id) SELECT id FROM r;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO order_desk;
GRANT INSERT ON runs,positions,drafts,requests,orders,executions,events TO order_desk;
GRANT UPDATE(archived_at,next_ref,revision) ON runs TO order_desk;
GRANT UPDATE(filled,cancelled) ON orders TO order_desk;
GRANT UPDATE(net) ON positions TO order_desk;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO order_desk;
COMMIT;
