#!/usr/bin/env bash
# يشغّل Postgres مؤقتاً، يطبّق كل الهجرات بالترتيب، ثم يشغّل الاختبارات. الاستخدام: bash supabase/tests/run_tests.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$HERE/../.."
PGBIN="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | tail -1 || true)"; [ -n "$PGBIN" ] && export PATH="$PGBIN:$PATH"
TMP="$(mktemp -d)"; PORT=${PGPORT_TEST:-54329}
cleanup(){ [ -d "$TMP/data" ] && { if [ "$(id -u)" = "0" ]; then su postgres -c "$PGBIN/pg_ctl -D $TMP/data stop -m immediate" >/dev/null 2>&1 || true; else pg_ctl -D "$TMP/data" stop -m immediate >/dev/null 2>&1 || true; fi; }; rm -rf "$TMP"; }
trap cleanup EXIT
if [ "$(id -u)" = "0" ]; then chown -R postgres "$TMP"; RUN="su postgres -c"; else RUN="bash -c"; fi
$RUN "$PGBIN/initdb -D $TMP/data -A trust >/dev/null"
$RUN "$PGBIN/pg_ctl -D $TMP/data -o '-p $PORT -k $TMP' -l $TMP/log -w start >/dev/null"
export PGHOST="$TMP" PGPORT=$PORT PGUSER=postgres
psql -v ON_ERROR_STOP=1 -q -c "CREATE DATABASE t" postgres
export PGDATABASE=t
run(){ psql -v ON_ERROR_STOP=1 -q -f "$1" >/dev/null; }
run "$HERE/00_mock_supabase.sql"
for f in "$ROOT"/drizzle/migrations/0000_migration.sql "$ROOT"/drizzle/migrations/0001_paid_plan_quotas.sql; do run "$f"; done
# مستخدم قديم له اشتراك مفعّل في الجدول القديم (قبل 0002 و الهجرات الجديدة)
psql -q -c "INSERT INTO public.subscriptions(user_id,status,current_period_end) VALUES ('00000000-0000-0000-0000-00000000aaaa','active', now()+interval '30 days')"
run "$ROOT/drizzle/migrations/0002_admin_role.sql"
for f in "$ROOT"/supabase/migrations/*.sql; do echo ">> $f"; run "$f"; done
echo ">> tests"; psql -v ON_ERROR_STOP=1 -f "$HERE/platform_test.sql" 2>&1 | cat | grep -E "FAIL" || true
psql -tA -c "SELECT 'RESULT pass='||count(*) FILTER (WHERE ok)||' fail='||count(*) FILTER (WHERE NOT ok) FROM t_results" 
FAILS=$(psql -tA -c "SELECT count(*) FROM t_results WHERE NOT ok"); [ "$FAILS" = "0" ]
