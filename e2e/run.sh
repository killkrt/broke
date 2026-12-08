#!/usr/bin/env bash
# Runs the review scenario against the Docker image, from a clean install, then checks that the
# data survives a restart. With --upgrade-from <git-ref>, the volume is first created by the image
# built from that ref (e.g. main = M0) and then upgraded to the current image.
# With --only m17[,m5,...] only those scenarios run after the review scenario (which builds the
# data every other one uses): for checking one change quickly; a milestone closes on a full run.
# m17 brings m11 (its cash), m6 brings m5 (its data).
# Uses its own container, volume and port; never touches the broke-data volume. Two runs at the
# same time (two worktrees) need different ones: E2E_NAME names container, volume and images,
# E2E_PORT the port.
set -euo pipefail
cd "$(dirname "$0")/.."

PORT=${E2E_PORT:-18080}
NAME=${E2E_NAME:-broke-e2e}
VOLUME=$NAME-data
IMAGE=broke:${NAME#broke-}
SHOTS=${SHOTS:-}
FROM_REF=""
ONLY=""
while [[ $# -gt 0 ]]; do
  case $1 in
    --upgrade-from) FROM_REF=${2:?git ref}; shift 2 ;;
    --only) ONLY=",${2:?scenarios, e.g. m17,m5},"; shift 2 ;;
    *) echo "Unknown option $1" >&2; exit 2 ;;
  esac
done
[[ $ONLY == *,m17,* ]] && ONLY="$ONLY"m11,
[[ $ONLY == *,m6,* ]] && ONLY="$ONLY"m5,
# True when the scenario runs: always without --only.
want() { [[ -z "$ONLY" || $ONLY == *,$1,* ]]; }

cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; }
trap cleanup EXIT
cleanup
docker volume rm "$VOLUME" >/dev/null 2>&1 || true

wait_healthy() {
  for _ in $(seq 1 60); do
    curl -sf "http://localhost:$PORT/api/system/status" >/dev/null && return 0
    sleep 1
  done
  docker logs "$NAME" | tail -20
  return 1
}

start() {
  # The same restrictions as deploy/unraid/update.sh.
  docker run -d --name "$NAME" -p "$PORT:3000" -v "$VOLUME:/data" \
    --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges "$1" >/dev/null
  wait_healthy
}

docker build -q -t "$IMAGE" -f docker/Dockerfile . >/dev/null

# onvista is the only source of the benchmark indices and at times refuses an address for hours
# (429, no Retry-After). Asked once, before anything else, so that every run of the review scenario agrees (the old image's too): when it
# refuses, only the benchmark step is skipped, and the run says so again at the end.
export SKIP_BENCHMARK=""
ONVISTA=$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 \
  "https://api.onvista.de/api/v1/instruments/INDEX/193737/snapshot" || true)
if [[ "$ONVISTA" == "429" ]]; then
  SKIP_BENCHMARK=1
  echo "WARNING: onvista answers 429: the benchmark step of M4 is SKIPPED"
fi

if [[ -n "$FROM_REF" ]]; then
  # Upgrade: the previous image records its own review scenario, then the current image must open
  # the same volume and still show that data (guardrail 7).
  OLD=$(mktemp -d)
  git worktree add --detach "$OLD" "$FROM_REF" >/dev/null
  docker build -q -t "$IMAGE-old" -f "$OLD/docker/Dockerfile" "$OLD" >/dev/null
  mkdir -p private/tmp
  cp "$OLD/e2e/review-scenario.ts" private/tmp/old-review-scenario.ts
  git worktree remove --force "$OLD"
  start "$IMAGE-old"
  echo "old image ($FROM_REF): $(curl -s "http://localhost:$PORT/api/system/status")"
  echo "password-di-prova" | docker exec -i "$NAME" node apps/server/src/cli.ts create-user --admin anna "Anna"
  BASE_URL="http://localhost:$PORT" node private/tmp/old-review-scenario.ts
  BEFORE=$(BASE_URL="http://localhost:$PORT" node e2e/snapshot.ts)
  docker rm -f "$NAME" >/dev/null
  start "$IMAGE"
  echo "upgraded: $(curl -s "http://localhost:$PORT/api/system/status")"
  AFTER=$(BASE_URL="http://localhost:$PORT" node e2e/snapshot.ts)
  if [[ "$BEFORE" != "$AFTER" ]]; then
    echo "upgrade changed the data:"; echo "before: $BEFORE"; echo "after:  $AFTER"; exit 1
  fi
  echo "upgrade: data unchanged"
  docker rm -f "$NAME" >/dev/null
  docker volume rm "$VOLUME" >/dev/null
fi

start "$IMAGE"
echo "new image: $(curl -s "http://localhost:$PORT/api/system/status")"
echo "password-di-prova" | docker exec -i "$NAME" node apps/server/src/cli.ts create-user --admin anna "Anna"

BASE_URL="http://localhost:$PORT" SHOTS="$SHOTS" node e2e/review-scenario.ts
docker restart "$NAME" >/dev/null
wait_healthy
BASE_URL="http://localhost:$PORT" node e2e/review-scenario.ts check
# M9: portfolios reordered, on the review scenario's portfolios; their order is put back.
want m9 && BASE_URL="http://localhost:$PORT" node e2e/m9-scenario.ts
# M10: the Statistiche page, on the same data.
want m10 && BASE_URL="http://localhost:$PORT" SHOTS="$SHOTS" node e2e/m10-scenario.ts
# M11: Liquidità, following Example R through the forms; net worth over the same portfolios.
want m11 && BASE_URL="http://localhost:$PORT" SHOTS="$SHOTS" node e2e/m11-scenario.ts
# M13: the interface in English, chosen in Settings; an Italian browser still sees Italian.
want m13 && BASE_URL="http://localhost:$PORT" SHOTS="$SHOTS" node e2e/m13-scenario.ts
# M14: the theme chosen on this device, applied before the first paint.
want m14 && BASE_URL="http://localhost:$PORT" SHOTS="$SHOTS" node e2e/m14-scenario.ts
# M15: a savings plan, domain.md Example S, built through the forms; kept for the backup below.
want m15 && BASE_URL="http://localhost:$PORT" SHOTS="$SHOTS" node e2e/m15-scenario.ts
# M17: the seven new charts and statistics, on the same data.
want m17 && BASE_URL="http://localhost:$PORT" SHOTS="$SHOTS" node e2e/m17-scenario.ts
# M19: a BTP Valore found by its placement ISIN; composition and asset classes.
want m19 && BASE_URL="http://localhost:$PORT" SHOTS="$SHOTS" node e2e/m19-scenario.ts

if want m5; then
# M5: import, export, accounts, backup; then the backup restored on a second, empty server
# (the cash of M11 and the plans of M15 included: snapshot.ts compares them too).
BACKUP=$(mktemp -d)/backup.sqlite
BASE_URL="http://localhost:$PORT" BACKUP="$BACKUP" node e2e/m5-scenario.ts first
ANNA=$(BASE_URL="http://localhost:$PORT" node e2e/snapshot.ts)
BRUNO=$(BASE_URL="http://localhost:$PORT" USERNAME_E2E=bruno node e2e/snapshot.ts)
docker rm -f "$NAME" >/dev/null
docker volume rm "$VOLUME" >/dev/null
start "$IMAGE"
echo "password-di-prova" | docker exec -i "$NAME" node apps/server/src/cli.ts create-user --admin provvisorio
BASE_URL="http://localhost:$PORT" BACKUP="$BACKUP" node e2e/m5-scenario.ts restore
[[ "$ANNA" == "$(BASE_URL="http://localhost:$PORT" node e2e/snapshot.ts)" ]] || { echo "restore changed anna's data"; exit 1; }
[[ "$BRUNO" == "$(BASE_URL="http://localhost:$PORT" USERNAME_E2E=bruno node e2e/snapshot.ts)" ]] || { echo "restore changed bruno's data"; exit 1; }
echo "second machine: data unchanged"
fi

if want m6; then
# M6: the installed app, on the same data. The "next" version differs by its page title only.
docker build -q -t "$IMAGE-next" - >/dev/null <<DOCKERFILE
FROM $IMAGE
USER root
RUN node -e 'const fs=require("fs"),d="/app/apps/web/dist/",h=()=>"sha256-"+require("crypto").createHash("sha256").update(fs.readFileSync(d+"index.html")).digest("base64");const old=h();fs.writeFileSync(d+"index.html",fs.readFileSync(d+"index.html","utf8").replace("<title>broke","<title>broke successivo"));const sw=fs.readFileSync(d+"sw.js","utf8");if(!sw.includes(old))throw 1;fs.writeFileSync(d+"sw.js",sw.replace(old,h()).replace(/const VERSION = "[^"]*"/,"const VERSION = \"next\""))'
USER node
DOCKERFILE
NEXT="docker rm -f $NAME; docker run -d --name $NAME -p $PORT:3000 -v $VOLUME:/data --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges $IMAGE-next"
BASE_URL="http://localhost:$PORT" NAME="$NAME" START_NEXT="$NEXT" node e2e/m6-scenario.ts
fi
rm -f "${BACKUP:-}"
docker rm -f "$NAME" >/dev/null
docker volume rm "$VOLUME" >/dev/null 2>&1 || true
[[ -n "$ONLY" ]] && echo "ONLY these scenarios ran, besides the review scenario:${ONLY//,/ }"
if [[ -n "$SKIP_BENCHMARK" ]]; then
  echo "e2e: ok EXCEPT the benchmark step of M4, skipped because onvista answered 429; run again later"
else
  echo "e2e: ok"
fi
