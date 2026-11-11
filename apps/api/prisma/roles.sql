-- The three roles, run once per environment by an administrator (locally by
-- `npm run db:setup -w @omari/api`). Safe to run again: it creates what is
-- missing and resets passwords and settings.
--
--   omari_owner  owns the schema and runs migrations
--   omari_app    the API and worker; row-level security always applies
--   omari_ops    operator paths and the outbox relay; bypasses row-level security
--   omari_backup reads every row and writes none; only backups sign in as it
\set ON_ERROR_STOP on

SELECT format('CREATE ROLE %I LOGIN', r)
FROM unnest(ARRAY['omari_owner', 'omari_app', 'omari_ops', 'omari_backup']) AS r
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r)
\gexec

ALTER ROLE omari_owner WITH LOGIN NOBYPASSRLS PASSWORD :'owner_password';
ALTER ROLE omari_app WITH LOGIN NOBYPASSRLS PASSWORD :'app_password';
ALTER ROLE omari_ops WITH LOGIN BYPASSRLS PASSWORD :'ops_password';
-- A dump must see every business's rows. The owner cannot take one: row-level
-- security is forced on it too, and omari_ops is granted only what it works on.
ALTER ROLE omari_backup WITH LOGIN BYPASSRLS PASSWORD :'backup_password';
GRANT pg_read_all_data TO omari_backup;

-- Bounds lock holding, and underwrites the sync overlap window.
ALTER ROLE omari_app SET statement_timeout = '30s';
ALTER ROLE omari_app SET transaction_timeout = '30s';
ALTER ROLE omari_app SET idle_in_transaction_session_timeout = '30s';
