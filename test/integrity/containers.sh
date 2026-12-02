#!/usr/bin/env bash
# Uso: containers.sh up | down — PostgreSQL y RabbitMQ desechables (Docker Desktop) para las pruebas.
set -e
source "$(dirname "$0")/env.sh"
case "$1" in
  up)
    docker rm -f "$IT_PG_CONTAINER" "$IT_MQ_CONTAINER" >/dev/null 2>&1 || true
    docker run -d --name "$IT_PG_CONTAINER" -e POSTGRES_USER=hospital -e POSTGRES_PASSWORD=verify -e POSTGRES_DB="$IT_DB" \
      -p "127.0.0.1:$IT_PG_PORT:5432" postgres:16-alpine >/dev/null
    docker run -d --name "$IT_MQ_CONTAINER" -p "127.0.0.1:$IT_MQ_PORT:5672" rabbitmq:3-management >/dev/null
    for _ in $(seq 1 60); do
      docker exec "$IT_PG_CONTAINER" pg_isready -U hospital -d "$IT_DB" >/dev/null 2>&1 && break
      sleep 1
    done
    sleep 4
    echo "containers up"
    ;;
  down)
    fuser -k "$IT_API_PORT/tcp" >/dev/null 2>&1 || true
    docker rm -f "$IT_PG_CONTAINER" "$IT_MQ_CONTAINER" >/dev/null 2>&1 || true
    echo "containers removed"
    ;;
  *)
    echo "usage: $0 up|down" >&2
    exit 1
    ;;
esac
