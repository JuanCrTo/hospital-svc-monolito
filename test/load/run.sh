#!/usr/bin/env bash
# Uso: test/load/run.sh <login|reads|writes|mixed|stress|soak|all>
# Corre k6 (imagen grafana/k6; alcanza la API del anfitrión vía host.docker.internal, también en Docker Desktop) contra la API de la pila desechable (test/integrity: containers.sh up + reset.sh).
# Variables: IT_API_PORT (4999), RESULTS_DIR (test/load/results), RUN (n.º de ejecución para ids únicos), SEED=0 para no resembrar.
# Mientras corre muestrea RSS/CPU de la API (ps) y CPU/memoria de Postgres (docker stats) en RESULTS_DIR/<escenario>.samples.csv.
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
PORT="${IT_API_PORT:-4999}"; PG="${IT_PG_CONTAINER:-his-it-postgres}"
RESULTS="${RESULTS_DIR:-$HERE/results}"; mkdir -p "$RESULTS"
export BASE_URL="http://127.0.0.1:$PORT/api/v1"
curl -sf "$BASE_URL/health/live" >/dev/null || { echo "La API no responde en $BASE_URL (levante la pila: test/integrity/containers.sh up && reset.sh)" >&2; exit 1; }
[ "${SEED:-1}" = "0" ] || (cd "$HERE/../.." && node test/load/seed.mjs "${PATIENTS:-1000}")
list="$*"; [ "$list" = "all" ] && list="login reads writes mixed stress"
for s in $list; do
  api_pid=$(fuser "$PORT/tcp" 2>/dev/null | awk '{print $1}')
  : > "$RESULTS/$s.samples.csv"; echo "t,api_rss_mb,api_cpu_pct,pg_cpu,pg_mem" >> "$RESULTS/$s.samples.csv"
  ( while :; do
      rss=$(ps -o rss= -p "$api_pid" 2>/dev/null | awk '{printf "%.0f",$1/1024}'); cpu=$(ps -o %cpu= -p "$api_pid" 2>/dev/null | tr -d ' ')
      d=$(docker stats --no-stream --format '{{.CPUPerc}},{{.MemUsage}}' "$PG" 2>/dev/null | sed 's/ \/ [^,]*$//')
      echo "$(date +%T),$rss,$cpu,$d" >> "$RESULTS/$s.samples.csv"; sleep 5
    done ) & sampler=$!
  echo "== k6 $s"
  docker rm -f k6-load >/dev/null 2>&1 || true
  docker run --rm --name k6-load --add-host host.docker.internal:host-gateway --memory 400m -v "$HERE:/load:ro" -v "$RESULTS:/results" \
    -e BASE_URL="http://${K6_HOST:-host.docker.internal}:$PORT/api/v1" -e RUN="${RUN:-1}" -e SCENARIO="$s" -e OUT=/results grafana/k6:latest run "/load/$s.js" 2>&1 | tee "$RESULTS/$s.log" | tail -"${TAIL:-40}" || true
  kill $sampler 2>/dev/null || true
done
