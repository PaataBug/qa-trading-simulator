-- A browser tab can open an independent run without disturbing another tab.
BEGIN;
DROP INDEX one_active_run;
CREATE TABLE exercises (
  run_id uuid PRIMARY KEY REFERENCES runs,
  scenario text NOT NULL CHECK (scenario IN ('defect','corrected','hidden')),
  session_id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  target text NOT NULL,
  held_request integer UNIQUE REFERENCES requests,
  hold_started timestamptz
);
GRANT SELECT, INSERT ON exercises TO order_desk;
GRANT UPDATE(held_request,hold_started) ON exercises TO order_desk;
COMMIT;

-- Exercise only. Keep browser identifiers separate from order terms.
CREATE TABLE IF NOT EXISTS browser_attempts (
  request_id integer PRIMARY KEY REFERENCES requests,
  attempt uuid NOT NULL
);
GRANT INSERT, SELECT ON browser_attempts TO order_desk;
