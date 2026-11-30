#!/usr/bin/env bash
# Build and (re)start the TestTools stack on this host.
# Run from anywhere inside a checkout of the repository:
#   bash deploy/deploy.sh
# Settings come from $TESTTOOLS_HOME/.env (default /opt/testtools/.env).
# Touches only the "testtools" compose project — other containers on the host are left alone.
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TESTTOOLS_HOME="${TESTTOOLS_HOME:-/opt/testtools}"
ENV_FILE="$TESTTOOLS_HOME/.env"
COMPOSE_FILE="$REPO_DIR/deploy/docker-compose.yml"
BACKUP_DIR="$TESTTOOLS_HOME/backups"

log() { echo "[deploy $(date '+%F %T')] $*"; }

[ -f "$ENV_FILE" ] || { echo "Missing $ENV_FILE — copy deploy/.env.example there and fill it in." >&2; exit 1; }
set -a; # shellcheck disable=SC1090
. "$ENV_FILE"; set +a
WEB_PORT="${WEB_PORT:-8088}"
BACKUP_KEEP="${BACKUP_KEEP:-10}"

dc() { docker compose -p testtools --env-file "$ENV_FILE" -f "$COMPOSE_FILE" "$@"; }

# 1. Port check: the web port must be free or already held by our own container.
if ! docker ps --format '{{.Names}} {{.Ports}}' | grep -q "^testtools-web .*:${WEB_PORT}->"; then
  if ss -ltnH "( sport = :${WEB_PORT} )" 2>/dev/null | grep -q .; then
    echo "Port ${WEB_PORT} is already used by another program on this host. Set WEB_PORT in $ENV_FILE." >&2
    exit 1
  fi
fi

# 2. Back up the database before migrations run (skipped on first deploy).
if docker ps --format '{{.Names}}' | grep -qx testtools-db; then
  mkdir -p "$BACKUP_DIR"
  f="$BACKUP_DIR/${MYSQL_DATABASE:-TestTools_v2}-$(date +%Y%m%d-%H%M%S).sql.gz"
  log "Backing up database to $f"
  docker exec -e MYSQL_PWD="$MYSQL_ROOT_PASSWORD" testtools-db \
    mysqldump -uroot --single-transaction --routines --triggers --databases "${MYSQL_DATABASE:-TestTools_v2}" | gzip > "$f"
  ls -1t "$BACKUP_DIR"/*.sql.gz 2>/dev/null | tail -n +$((BACKUP_KEEP + 1)) | xargs -r rm -f
fi

# 3. Build images and start / update containers.
log "Building images ($(git -C "$REPO_DIR" rev-parse --short HEAD 2>/dev/null || echo unknown))"
dc build --pull
log "Starting containers"
dc up -d --remove-orphans

# 4. Wait until the API answers through nginx (EF migrations run on startup).
log "Waiting for http://127.0.0.1:${WEB_PORT}/api/v1/branding"
for i in $(seq 1 90); do
  if curl -fsS -o /dev/null "http://127.0.0.1:${WEB_PORT}/api/v1/branding"; then
    log "Deploy OK — http://$(hostname -I | awk '{print $1}'):${WEB_PORT}"
    # remove only this project's old, untagged images
    docker image prune -f --filter label=project=testtools >/dev/null || true
    exit 0
  fi
  sleep 2
done

log "API did not become healthy in time. Last API logs:"
dc logs --tail 100 api || true
exit 1
