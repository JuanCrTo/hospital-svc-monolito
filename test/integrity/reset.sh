#!/usr/bin/env bash
# Recrea la BD desechable, aplica TODAS las migraciones, siembra usuarios de prueba y levanta la API (rol hospital_app).
set -e
source "$(dirname "$0")/env.sh"
fuser -k "$IT_API_PORT/tcp" >/dev/null 2>&1 || true
sleep 1
docker exec "$IT_PG_CONTAINER" psql -U hospital -d postgres -qc "DROP DATABASE IF EXISTS $IT_DB" -c "CREATE DATABASE $IT_DB"
cd "$BACKEND_DIR"
env DB_HOST=127.0.0.1 DB_PORT="$IT_PG_PORT" DB_MIGRATION_USER=hospital DB_MIGRATION_PASSWORD=verify DB_NAME="$IT_DB" DB_SSL=false \
  npx typeorm-ts-node-commonjs -d src/typeorm-config/typeorm.config.ts migration:run > "$OUT_DIR/migrations.log" 2>&1 \
  || { echo "migrations failed, see $OUT_DIR/migrations.log" >&2; exit 1; }
docker exec "$IT_PG_CONTAINER" psql -U hospital -d "$IT_DB" -qc "ALTER ROLE hospital_app PASSWORD 'app'"
HASH=$(node -e "require('bcrypt').hash('Pass#2026x',10).then(console.log)")
docker exec -i "$IT_PG_CONTAINER" psql -U hospital -d "$IT_DB" -v ON_ERROR_STOP=1 -q <<SQL
INSERT INTO users (email,password_hash,role,status,is_platform_admin)
SELECT e,'$HASH','doctor','active',e IN ('platform@t.test','plat@t.test')
FROM unnest(array['platform@t.test','plat@t.test','admin@t.test','badmin@t.test','doc@t.test','dir@t.test','local@t.test',
                  'shared@t.test','billing@t.test','claims@t.test','contracts@t.test','cartera@t.test','auditor@t.test','cashier@t.test','sec@t.test']) e;
SQL
(env DB_HOST=127.0.0.1 DB_PORT="$IT_PG_PORT" DB_USER=hospital_app DB_PASSWORD=app DB_NAME="$IT_DB" DB_SSL=false PORT="$IT_API_PORT" \
  JWT_ACCESS_SECRET=verify-secret SECRET_KEY_RESET_PASSWORD=verify-reset RABBITMQ_URL="amqp://guest:guest@127.0.0.1:$IT_MQ_PORT" \
  GOOGLE_MAPS_API_KEY= CLOUDINARY_CLOUD_NAME= CLOUDINARY_API_KEY= CLOUDINARY_API_SECRET= MAILGUN_API_KEY= MAILGUN_DOMAIN= \
  LOCAL_URL=http://localhost:3000 LOCAL_URL_2=http://localhost:3001 AUDIT_ANCHOR_ENABLED=false PAYMENT_RECONCILIATION_ENABLED=false PAYMENT_RECONCILE_AFTER_SECONDS=0 PAYMENT_PENDING_EXPIRE_MINUTES=0 TS_NODE_TRANSPILE_ONLY=true \
  ${EXTRA_API_ENV:-} nohup node -r ts-node/register -r tsconfig-paths/register src/main.ts > "$OUT_DIR/api.log" 2>&1 &)
for _ in $(seq 1 120); do
  curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$IT_API_PORT/api/v1/health/live" 2>/dev/null | grep -q 200 && exit 0
  sleep 1
done
echo "API did not start, see $OUT_DIR/api.log" >&2
exit 1
