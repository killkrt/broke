#!/bin/bash
# Installs or updates broke on Unraid: gets the code, builds the image, replaces the container.
# Guide (in Italian): docs/install.md. Needs only Docker. The data is never touched: the new
# version makes a copy of the database by itself before changing its schema.
#
#   bash update.sh                                get the latest main, build, restart
#   bash update.sh --no-pull                      build what is already there
#   bash update.sh --rollback                     go back to the previous image
#   bash update.sh --rollback --restore-database  ... and to the database before the last upgrade
set -euo pipefail

SRC=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
HOME_DIR=${BROKE_HOME:-$(dirname "$SRC")}

DATA=$HOME_DIR/data
BACKUPS=$HOME_DIR/backups
BIND=127.0.0.1
PORT=8080
NETWORK=""
IP=""
PROXY=""
# shellcheck disable=SC1091
[[ -f "$HOME_DIR/config.env" ]] && source "$HOME_DIR/config.env"
# Unraid's "nobody:users", the owner of its shares.
OWNER=${OWNER:-99:100}
NAME=${NAME:-broke}

if [[ -n "$NETWORK" ]]; then
  # Its own address on a custom network: nothing is published on the server. Checked here, before
  # the running container is touched.
  if [[ -z "$IP" || -z "$PROXY" ]]; then
    echo "config.env: NETWORK also needs IP and PROXY" >&2
    exit 2
  fi
  if ! docker network inspect "$NETWORK" >/dev/null 2>&1; then
    echo "config.env: there is no Docker network called $NETWORK" >&2
    exit 2
  fi
  NET_ARGS=(--network "$NETWORK" --ip "$IP" -e "PORT=$PORT")
  WHERE=$IP:$PORT
else
  NET_ARGS=(-p "$BIND:$PORT:3000")
  WHERE=$BIND:$PORT
fi

PULL=1
ROLLBACK=0
RESTORE=0
for arg in "$@"; do
  case $arg in
    --no-pull) PULL=0 ;;
    --rollback) ROLLBACK=1 ;;
    --restore-database) RESTORE=1 ;;
    *) echo "Unknown option $arg" >&2; exit 2 ;;
  esac
done
if [[ $RESTORE == 1 && $ROLLBACK == 0 ]]; then
  echo "--restore-database goes with --rollback" >&2
  exit 2
fi

health() { docker inspect -f '{{.State.Health.Status}}' "$NAME" 2>/dev/null || true; }

stop_container() {
  # A running server is given time to finish writing.
  docker stop -t 30 "$NAME" >/dev/null 2>&1 || true
  docker rm "$NAME" >/dev/null 2>&1 || true
}

# start <image>: runs it and waits until it answers.
start_container() {
  docker run -d --name "$NAME" --restart unless-stopped --user "$OWNER" \
    --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges \
    "${NET_ARGS[@]}" -v "$DATA:/data" -v "$BACKUPS:/backups" \
    -e BACKUP_DIR=/backups -e "TRUST_PROXY=${PROXY:-1}" -e TZ=Europe/Rome \
    --log-opt max-size=10m --log-opt max-file=3 \
    "$1" >/dev/null
  for _ in $(seq 1 60); do
    [[ "$(health)" == healthy ]] && return 0
    sleep 2
  done
  echo "== broke did not start. Its last lines:" >&2
  docker logs --tail 30 "$NAME" >&2
  return 1
}

if [[ $ROLLBACK == 1 ]]; then
  docker image inspect "$NAME:previous" >/dev/null 2>&1 || { echo "No previous version" >&2; exit 1; }
  COPY=""
  if [[ $RESTORE == 1 ]]; then
    # The names carry the date: the last in order is the newest.
    COPY=$(find "$BACKUPS" -maxdepth 1 -name 'broke-upgrade-*.sqlite' | sort | tail -1)
    [[ -n "$COPY" ]] || { echo "No copy made before an upgrade in $BACKUPS" >&2; exit 1; }
  fi
  stop_container
  if [[ -n "$COPY" ]]; then
    echo "== Restoring $COPY (what it replaces is kept among the backups)"
    cp "$COPY" "$DATA/restore.sqlite.partial"
    chown "$OWNER" "$DATA/restore.sqlite.partial"
    mv "$DATA/restore.sqlite.partial" "$DATA/restore.sqlite"
  fi
  docker tag "$NAME:previous" "$NAME:current"
  if ! start_container "$NAME:current"; then
    [[ $RESTORE == 1 ]] || echo "== If the database was upgraded, add --restore-database" >&2
    exit 1
  fi
  echo "== The previous version is running on $WHERE"
  exit 0
fi

if [[ $PULL == 1 ]]; then
  echo "== Getting the latest version"
  docker run --rm -v "$SRC:/git" -v "$HOME_DIR/ssh:/ssh:ro" \
    -e GIT_SSH_COMMAND="ssh -i /ssh/id_ed25519 -o IdentitiesOnly=yes -o UserKnownHostsFile=/ssh/known_hosts" \
    alpine/git -c safe.directory=/git pull --ff-only
fi
VERSION=$(docker run --rm -v "$SRC:/git" alpine/git -c safe.directory=/git \
  log -1 --format=%cd-%h --date=format:%Y.%m.%d)

echo "== Building $VERSION (a few minutes the first time)"
docker build -t "$NAME:new" --build-arg "BROKE_VERSION=$VERSION" -f "$SRC/docker/Dockerfile" "$SRC"

mkdir -p "$DATA" "$BACKUPS"
chown "$OWNER" "$DATA" "$BACKUPS"

echo "== Replacing the container"
# Only a version that works becomes the one to go back to: a second try after a failed update must
# not lose it.
OLDEST=""
if [[ "$(health)" == healthy ]]; then
  OLDEST=$(docker image inspect -f '{{.Id}}' "$NAME:previous" 2>/dev/null || true)
  docker tag "$(docker inspect -f '{{.Image}}' "$NAME")" "$NAME:previous"
fi
docker tag "$NAME:new" "$NAME:current"
docker rmi "$NAME:new" >/dev/null
stop_container
start_container "$NAME:current"
# Two versions back: no longer needed. Fails harmlessly while a tag still uses it.
[[ -n "$OLDEST" ]] && docker rmi "$OLDEST" >/dev/null 2>&1 || true
echo "== broke $VERSION is running on $WHERE"
