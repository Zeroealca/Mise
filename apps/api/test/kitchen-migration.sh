#!/usr/bin/env bash
# Disposable PostgreSQL 17 container only. Leaves synthetic schemas for inspection.
set -euo pipefail
cd "$(dirname "$0")/../prisma/migrations"
container=${1:?Pass the local mise-f8- container name}
[[ "$container" =~ ^mise-f8-[a-z0-9-]+$ ]]
local_docker() {
  env -i HOME="$HOME" PATH="$PATH" docker "$@"
}
[[ $(local_docker context inspect --format '{{.Endpoints.docker.Host}}') = unix://* ]]
[[ $(local_docker port "$container" 5432/tcp) = 127.0.0.1:* ]]
sql() {
  local_docker exec -i "$container" psql -XqAt -v ON_ERROR_STOP=1 \
    -h 127.0.0.1 -U f8synthetic -d mise_test "$@"
}
[[ $(sql -c "SELECT current_user,current_database(),current_setting('server_version_num')::int/10000") = 'f8synthetic|mise_test|17' ]]
baseline=(2026121*/migration.sql)
[[ ${#baseline[@]} = 6 ]]
for scenario in clean populated missing orphan duplicate wrong absent external cycle chain; do
  schema="f8_${scenario}_${RANDOM}_$$"
  path="SET search_path TO $schema;"
  {
    echo "CREATE SCHEMA $schema; $path"
    cat "${baseline[@]}"
    if [[ $scenario != clean ]]; then
      echo 'INSERT INTO "User"(id,name,email,"updatedAt") SELECT gen_random_uuid(),i::text,i::text,now() FROM generate_series(1,3) i;'
    fi
    case "$scenario" in
      missing) echo 'DELETE FROM workspaces;' ;;
      orphan) echo 'INSERT INTO workspaces(name) VALUES (current_user);' ;;
      absent) echo 'DELETE FROM workspace_members;' ;;
      wrong|duplicate|external|chain|cycle)
        role=MEMBER
        edges="('1','2')"
        case "$scenario" in
          wrong) echo 'DELETE FROM workspace_members;'; role=OWNER ;;
          duplicate) role=OWNER ;;
          cycle) edges="('1','2'),('2','1')" ;;
          chain) edges="('1','2'),('2','3')" ;;
        esac
        cat <<SQL
INSERT INTO workspace_members("workspaceId","userId",role)
SELECT w.id,u.id,'$role' FROM (VALUES $edges) AS e(src,dst)
JOIN "User" u ON u.name=e.src JOIN "User" h ON h.name=e.dst
JOIN workspaces w ON w."personalOwnerId"=h.id;
SQL
        ;;
    esac
  } | sql
  if result=$({ echo "$path"; cat 20261220000000_active_kitchen/migration.sql; } | sql 2>&1); then
    [[ $scenario = clean || $scenario = populated ]]
    [[ $(sql -c "$path SELECT count(*) FROM pg_indexes WHERE schemaname=current_schema() AND indexname IN ('one_owner','one_external') AND indexdef LIKE '%UNIQUE%WHERE%';") = 2 ]]
    sql -c "$path INSERT INTO \"User\"(id,name,email,\"updatedAt\") VALUES(gen_random_uuid(),'post','post',now());"
    [[ $(sql -c "$path SELECT count(*)=count(DISTINCT m.\"membershipId\") AND count(*)=(SELECT count(*) FROM \"User\") FROM workspaces w JOIN workspace_members m ON m.\"workspaceId\"=w.id AND m.\"userId\"=w.\"personalOwnerId\" AND m.role='OWNER';") = t ]]
  else
    [[ $scenario != clean && $scenario != populated && $result = *"F8 ownership precondition failed"* ]]
    [[ $(sql -c "SELECT count(*) FROM information_schema.columns WHERE table_schema='$schema' AND column_name IN ('membershipId','minCursor');") = 0 ]]
  fi
  echo "OK $scenario"
done
