#!/usr/bin/env bash
# Uso: run.sh [prueba ...]   (sin argumentos: todas). Cada prueba corre sobre una BD recién creada.
#   ./test/integrity/run.sh                    → todas
#   ./test/integrity/run.sh rls-pool sign      → solo esas
# Requiere Docker Desktop. Levanta y elimina sus propios contenedores (no toca la BD de desarrollo).
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
source "$HERE/env.sh"
if [ "$#" -eq 0 ]; then
  set -- $(cd "$HERE/specs" && ls *.e2e.mjs | sed 's/\.e2e\.mjs$//')
fi
KEEP="${KEEP_CONTAINERS:-0}"
"$HERE/containers.sh" up
trap '[ "$KEEP" = "1" ] || "$HERE/containers.sh" down' EXIT
failed=0
for name in "$@"; do
  # Variables de entorno extra para la API de esta prueba (opcional): specs/<nombre>.env
  EXTRA_API_ENV=""
  [ -f "$HERE/specs/$name.env" ] && EXTRA_API_ENV="$(grep -v '^#' "$HERE/specs/$name.env" | envsubst | tr '\n' ' ')"
  export EXTRA_API_ENV
  "$HERE/reset.sh"
  printf '\n== %s\n' "$name"
  if ! node "$HERE/specs/$name.e2e.mjs" 2>&1 | tee "$OUT_DIR/$name.out" | grep -E '^(FAIL|PASS)|passed$'; then failed=1; fi
  grep -q ' passed$' "$OUT_DIR/$name.out" && ! grep -q '^FAIL' "$OUT_DIR/$name.out" || failed=1
done
exit $failed
