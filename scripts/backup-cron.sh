#!/usr/bin/env bash
# Respaldo diario de archivos clínicos, FUERA de la API (cron o systemd timer). Ver docs/respaldo-archivos.md.
#
#   BACKUP_ENV_FILE=/etc/hospital/backup.env scripts/backup-cron.sh
#
# Variables (en BACKUP_ENV_FILE, permisos 0600, o en el entorno):
#   BACKUP_DIR              destino del respaldo (obligatorio; volumen fuera del proveedor)
#   BACKUP_ENCRYPTION_KEY   clave AES-256 en base64 (obligatoria: el respaldo siempre va cifrado)
#   DB_* y CLOUDINARY_*     las mismas que la API (usuario de base de solo lectura recomendado)
#   BACKUP_LOG_DIR          (opcional) por defecto $BACKUP_DIR/../logs
#   BACKUP_LOG_KEEP_DAYS    (opcional) días de logs a conservar, por defecto 90
#   BACKUP_CONCURRENCY      (opcional) descargas simultáneas, por defecto 4
#   BACKUP_VERIFY           (opcional) 1 = verificar todo el respaldo tras copiar (por defecto: solo domingos)
#   APP_DIR                 (opcional) directorio de hospital-b; por defecto el padre de este script
#
# Códigos de salida: 0 bien · 1 error de configuración/ejecución · 2 errores de checksum o descarga, o
# verificación fallida · 75 otra corrida sigue en curso (lock tomado). El monitoreo debe alertar si no es 0.
set -euo pipefail
umask 077

APP_DIR="${APP_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
if [ -n "${BACKUP_ENV_FILE:-}" ]; then
  set -a
  # shellcheck disable=SC1090
  source "$BACKUP_ENV_FILE"
  set +a
fi
: "${BACKUP_DIR:?BACKUP_DIR es obligatorio}"
if [ -z "${BACKUP_ENCRYPTION_KEY:-}" ]; then
  echo "Falta BACKUP_ENCRYPTION_KEY: el respaldo programado siempre va cifrado" >&2
  exit 1
fi
LOG_DIR="${BACKUP_LOG_DIR:-$(dirname "$BACKUP_DIR")/logs}"
KEEP_DAYS="${BACKUP_LOG_KEEP_DAYS:-90}"
CONCURRENCY="${BACKUP_CONCURRENCY:-4}"
mkdir -p "$BACKUP_DIR" "$LOG_DIR"

# Un solo respaldo a la vez: si el anterior sigue corriendo, salir sin esperar.
exec 9>"$BACKUP_DIR/.backup.lock"
if ! flock -n 9; then
  echo "$(date -Is) otra corrida del respaldo sigue en curso; se omite" >&2
  exit 75
fi

STAMP="$(date +%Y%m%d-%H%M%S)"
LOG="$LOG_DIR/backup-$STAMP.log"
# Rotación: borrar logs viejos (los logs no tienen nombres de pacientes, solo ids).
find "$LOG_DIR" -maxdepth 1 -name 'backup-*.log' -mtime "+$KEEP_DAYS" -delete || true

cd "$APP_DIR"
TSNODE=(npx ts-node -r tsconfig-paths/register --transpile-only)
status=0
{
  echo "== $(date -Is) respaldo incremental cifrado → $BACKUP_DIR"
  "${TSNODE[@]}" seeds/storage-backup.ts --out "$BACKUP_DIR" --encrypt --concurrency "$CONCURRENCY" || status=$?
  if [ "$status" -eq 0 ] && { [ "${BACKUP_VERIFY:-}" = "1" ] || [ "$(date +%u)" = "7" ]; }; then
    echo "== $(date -Is) verificación completa (descifra y compara SHA-256)"
    "${TSNODE[@]}" seeds/storage-restore-check.ts --out "$BACKUP_DIR" || status=$?
  fi
  echo "== $(date -Is) fin, código $status"
} >>"$LOG" 2>&1

ln -sfn "$LOG" "$LOG_DIR/latest.log"
if [ "$status" -ne 0 ]; then
  echo "Respaldo de archivos con errores (código $status). Ver $LOG" >&2
  # Las líneas de error solo tienen tabla/id; nunca la clave ni nombres.
  grep -E '^(ERROR|  - |Error)' "$LOG" | head -20 >&2 || true
fi
exit "$status"
