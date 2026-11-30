#!/usr/bin/env bash
# Self-hosted CVAT for nut cluster labelling (docs/verim-tahmini.md, "Etiketleme").
#
#   deploy/cvat/cvat.sh up         # clone the pinned CVAT release (once) and start it
#   deploy/cvat/cvat.sh superuser  # create the admin account (interactive)
#   deploy/cvat/cvat.sh status | down | logs
#
# CVAT's sources live outside the repository (ORCHADOS_CVAT_DIR, default
# ~/.orchados/cvat/<version>); its data (images, labels, database) live in Docker
# volumes named cvat_*. Field images never enter the repository.
set -euo pipefail

CVAT_VERSION="${CVAT_VERSION:-v2.83.0}"
BASE="${ORCHADOS_CVAT_DIR:-$HOME/.orchados/cvat}"
DIR="$BASE/$CVAT_VERSION"
export CVAT_HOST="${CVAT_HOST:-localhost}"

compose() { docker compose --project-directory "$DIR" -f "$DIR/docker-compose.yml" "$@"; }

fetch() {
  if [[ ! -f "$DIR/docker-compose.yml" ]]; then
    mkdir -p "$BASE"
    git clone --quiet --depth 1 --branch "$CVAT_VERSION" https://github.com/cvat-ai/cvat.git "$DIR"
  fi
}

case "${1:-}" in
  up)
    fetch
    compose up -d
    echo "CVAT $CVAT_VERSION: http://$CVAT_HOST:8080 (first start takes a few minutes)"
    ;;
  superuser)
    docker exec -it cvat_server bash -ic 'python3 ~/manage.py createsuperuser'
    ;;
  status) fetch; compose ps ;;
  logs) fetch; compose logs --tail 100 cvat_server ;;
  down) fetch; compose down ;;
  *)
    sed -n '2,10p' "$0"
    exit 2
    ;;
esac
