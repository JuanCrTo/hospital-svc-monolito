#!/usr/bin/env bash
# Uso: SONAR_TOKEN=... ./analyze.sh [hospital-b|hospital-web|all]
# Usa el escaner en el HOST (npx sonarqube-scanner): el escaner en Docker se queda sin
# memoria con los 3,6 GB de Docker Desktop. Requiere Java 17+ (o descarga su JRE) y Node.
# Cobertura opcional: COV_B=<ruta lcov.info backend>  COV_WEB=<ruta lcov.info frontend>
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
: "${SONAR_TOKEN:?Define SONAR_TOKEN}"
HOST="${SONAR_HOST_URL:-http://localhost:9000}"
TARGET="${1:-all}"
run() { # $1 proyecto  $2 lcov.info opcional
  local p="$1" lcov="${2:-}" args=()
  while IFS= read -r l; do # el escaner npx no lee project.settings: se pasa cada propiedad
    [[ -z "$l" || "$l" == \#* ]] && continue
    args+=("-D$l")
  done < "$HERE/$p/sonar-project.properties"
  [[ -n "$lcov" && -f "$lcov" ]] && args+=("-Dsonar.javascript.lcov.reportPaths=$lcov")
  echo ">> Analizando $p"
  (cd "$ROOT/$p" && npx --yes sonarqube-scanner "${args[@]}" \
    -Dsonar.host.url="$HOST" -Dsonar.token="$SONAR_TOKEN" \
    -Dsonar.javascript.node.maxspace=3000 -Dsonar.scm.disabled=true \
    -Dsonar.working.directory="${TMPDIR:-/tmp}/scw-$p")
}
[[ "$TARGET" == all || "$TARGET" == hospital-b ]] && run hospital-b "${COV_B:-}"
[[ "$TARGET" == all || "$TARGET" == hospital-web ]] && run hospital-web "${COV_WEB:-}"
exit 0
