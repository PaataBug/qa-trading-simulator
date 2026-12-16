-- Mounted only in the two deliberately defective exercise databases.
ALTER TABLE orders DROP CONSTRAINT orders_run_id_account_reference_key;
CREATE INDEX by_intent ON orders(run_id,account,reference);
