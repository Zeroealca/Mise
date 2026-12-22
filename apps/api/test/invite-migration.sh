#!/usr/bin/env bash
# Run only on a populated, disposable seven-migration database.
set -euo pipefail
cd "$(dirname "$0")/.."
container=${1:?disposable local container required}
[[ "$container" =~ ^mise-f8-[a-z0-9-]+$ ]]
[[ "$DATABASE_URL" = "$DIRECT_URL" && "$DIRECT_URL" = "$TEST_DATABASE_URL" ]]
[[ "$DATABASE_URL" =~ ^postgresql://f8synthetic@127\.0\.0\.1:([0-9]+)/mise_test$ ]]
port=${BASH_REMATCH[1]}
local_docker() { env -i HOME="$HOME" PATH="$PATH" docker "$@"; }
[[ $(local_docker port "$container" 5432/tcp) = "127.0.0.1:$port" ]]
sql() { local_docker exec -i "$container" psql -XqAt -v ON_ERROR_STOP=1 -h 127.0.0.1 -U f8synthetic -d mise_test "$@"; }
[[ $(sql -c "SELECT current_user,current_database(),current_setting('server_version_num')::int/10000") = 'f8synthetic|mise_test|17' ]]
[[ $(sql -c 'SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL') = 7 ]]
schema="empty_${RANDOM}_$$"
{ echo "CREATE SCHEMA $schema; SET search_path TO $schema;"; for f in prisma/migrations/*/migration.sql; do cat "$f"; echo; done; } | sql
[[ $(sql -c "SELECT count(*) FROM information_schema.tables WHERE table_schema='$schema' AND table_name IN ('workspace_invites','workspace_limits')") = 2 ]]
tables=$(sql -c "SELECT quote_ident(tablename) FROM pg_tables WHERE schemaname='public' AND tablename <> '_prisma_migrations' ORDER BY tablename")
[[ $(sql -c "SELECT count(*) FROM workspace_members WHERE role='MEMBER'") -gt 0 ]]
snapshot() {
  for t in $tables; do
    sql -c "SELECT '$t',count(*),md5(string_agg(row_to_json(x)::text,'' ORDER BY row_to_json(x)::text)) FROM $t x"
  done
  sql -c "SELECT indexdef FROM pg_indexes WHERE schemaname='public' AND indexname IN ('one_owner','one_external') ORDER BY indexname"
  sql -c "SELECT pg_get_triggerdef(oid),pg_get_functiondef(tgfoid) FROM pg_trigger WHERE tgrelid IN ('workspaces'::regclass,'workspace_members'::regclass,'\"User\"'::regclass) AND NOT tgisinternal ORDER BY tgname"
}
before=$(snapshot)
printf '%s\n' "$before" | awk -F'|' 'NF==3 {print $1,$2}'
pnpm exec prisma migrate deploy
[[ "$before" = "$(snapshot)" ]]
echo 'OK empty schema and populated migration, unchanged rows, partial indexes and triggers'
