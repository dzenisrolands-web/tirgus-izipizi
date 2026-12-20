-- Empty local PostgreSQL baseline, NOT a production-schema substitute.
-- Import a separately exported public + auth schema before testing migration.
-- No production users, passwords, contacts, payment/provider secrets or app jobs.
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE ROLE authenticator NOLOGIN;
CREATE ROLE supabase_auth_admin NOLOGIN;
CREATE ROLE supabase_storage_admin NOLOGIN;
CREATE ROLE dashboard_user NOLOGIN;
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA extensions;
REVOKE CREATE ON SCHEMA public FROM PUBLIC,anon,authenticated,service_role;
CREATE SCHEMA tracking_rehearsal_meta;
REVOKE ALL ON SCHEMA tracking_rehearsal_meta FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE tracking_rehearsal_meta.baseline(
  id boolean PRIMARY KEY DEFAULT true CHECK(id),
  environment text NOT NULL CHECK(environment='local-only'),
  schema_sha256 text,
  schema_imported_at timestamptz
);
INSERT INTO tracking_rehearsal_meta.baseline(id,environment) VALUES(true,'local-only');
