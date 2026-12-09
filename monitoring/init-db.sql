-- Run once on the app database. See monitoring/README.md for the command.
--
-- 1. Makes a read-only user for Grafana. It can read Postgres statistics (connections,
--    locks, slow statements) but it cannot read or change the app's tables.
-- 2. Turns on pg_stat_statements, which keeps totals per SQL statement. This part needs
--    "shared_preload_libraries=pg_stat_statements" on the server (docker-compose.prod.yml
--    sets it).

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'grafana_ro') THEN
    CREATE ROLE grafana_ro LOGIN;
  END IF;
END
$$;

ALTER ROLE grafana_ro PASSWORD :'grafana_password';
GRANT pg_monitor TO grafana_ro;
-- Every session of this user starts read-only, so a dashboard query cannot write.
ALTER ROLE grafana_ro SET default_transaction_read_only = on;

CREATE EXTENSION IF NOT EXISTS pg_stat_statements;
