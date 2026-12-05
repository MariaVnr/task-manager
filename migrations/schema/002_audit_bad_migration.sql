-- Up Migration
ALTER TABLE users ADD COLUMN audit_tmp integer NOT NULL;
ALTER TABLE users DROP COLUMN audit_tmp;
