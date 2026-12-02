#!/usr/bin/env bash
# Configuración común de las pruebas de integridad. Todo es desechable: nunca toca la base de desarrollo.
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export BACKEND_DIR="${BACKEND_DIR:-$(cd "$HERE/../.." && pwd)}"
export OUT_DIR="${OUT_DIR:-$HERE/.output}"
export IT_PG_CONTAINER="${IT_PG_CONTAINER:-his-it-postgres}"
export IT_MQ_CONTAINER="${IT_MQ_CONTAINER:-his-it-rabbitmq}"
export IT_PG_PORT="${IT_PG_PORT:-55432}"
export IT_MQ_PORT="${IT_MQ_PORT:-55672}"
export IT_API_PORT="${IT_API_PORT:-4999}"
export IT_DB="hv"
mkdir -p "$OUT_DIR"
