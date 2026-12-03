#!/bin/bash
# Publishes the tree of main to the public copy on GitHub (../broke-public, or PUBLIC_DIR) as one
# new commit, after checking that it holds none of the user's data. The public copy has its own
# history (D30): this repository is never pushed to GitHub.
#
#   deploy/publish.sh "What changed"   check, show the files that change, ask, commit and push
#   deploy/publish.sh --dry-run        only the check (PUBLISH_REF=<commit> checks another commit)
#
# The check reads the broker exports in private/ (never committed) and stops if the tree holds
# their account code, the holder's name, one of their order references or one of their amounts
# (from 100 written as in the export, "123,45"; from 1000 also with a point, "1234.56"). From a
# Trade Republic export: transaction ids, IBANs and the names of counterparties.
# Recorded price responses (apps/server/test/fixtures/prices) are left out of the amounts: they
# are full of market prices.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
PUBLIC=${PUBLIC_DIR:-$PWD/../broke-public}
REF=${PUBLISH_REF:-main}
DRY=0
YES=0
MESSAGE=""
for arg in "$@"; do
  case $arg in
    --dry-run) DRY=1 ;;
    --yes) YES=1 ;;
    -*) echo "Unknown option $arg" >&2; exit 2 ;;
    *) MESSAGE=$arg ;;
  esac
done
if [[ $DRY == 0 && -z "$MESSAGE" ]]; then
  echo 'Usage: deploy/publish.sh "What changed"   or   deploy/publish.sh --dry-run' >&2
  exit 2
fi

shopt -s nullglob
EXPORTS=(private/*.csv)
if [[ ${#EXPORTS[@]} == 0 ]]; then
  echo "No broker export in private/: nothing to check the tree against" >&2
  exit 2
fi

WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
mkdir "$WORK/tree"
git archive "$REF" | tar -x -C "$WORK/tree"

# What identifies the user, read from the exports (Directa: "Conto : <code> <holder>" on top,
# then a header line and the movements).
for f in "${EXPORTS[@]}"; do
  iconv -f WINDOWS-1252 -t UTF-8 "$f" 2>/dev/null || cat "$f"
  # A file without its last newline would join the next file's header to its last row.
  echo
done | tr -d '\r' >"$WORK/real.csv"
awk -F';' '/Conto : / { sub(/.*Conto : /, "", $1); split($1, w, " "); print w[1] }' \
  "$WORK/real.csv" | sort -u >"$WORK/accounts"
awk -F';' '/Conto : / {
    sub(/.*Conto : [^ ]+ */, "", $1); n = split($1, w, " ")
    if (n == 0) next
    print $1
    if (n > 1) { r = w[n]; for (i = 1; i < n; i++) r = r " " w[i]; print r }
  }' "$WORK/real.csv" | sort -u >"$WORK/names"
awk -F';' '
  index($0, "Data operazione;") { rows = 1; next }
  rows {
    for (i = 9; i <= 10; i++) {
      v = $i; sub(/^-/, "", v)
      if (v !~ /^[0-9][0-9][0-9]+,[0-9][0-9]$/) continue
      print v > "'"$WORK/amounts"'"
      # With a point it could be any price: only from 1000.
      if (v ~ /^[0-9][0-9][0-9][0-9]/) { gsub(",", ".", v); print v > "'"$WORK/amounts"'" }
    }
    v = $12; gsub(/ /, "", v)
    if (length(v) >= 8) print v > "'"$WORK/orders"'"
  }' "$WORK/real.csv"
# Trade Republic: one quoted row per transaction; its ids, the IBANs and the counterparties.
awk -F'","' '
  /^"datetime","date","account_type"/ { tr = 1; next }
  tr && NF >= 21 {
    if (length($19) >= 8) print $19 > "'"$WORK/orders"'"
    if ($20 != "") print $20 > "'"$WORK/names"'"
    if ($21 != "") print $21 > "'"$WORK/ibans"'"
    d = $18
    if (match(d, /transfer (from|for) [^(]*/)) {
      n = substr(d, RSTART, RLENGTH); sub(/^transfer (from|for) /, "", n); sub(/ +$/, "", n)
      if (n != "") print n > "'"$WORK/names"'"
    }
    while (match(d, /[A-Z][A-Z][0-9][0-9][A-Z0-9]{11,30}/)) {
      print substr(d, RSTART, RLENGTH) > "'"$WORK/ibans"'"
      d = substr(d, RSTART + RLENGTH)
    }
  }' "$WORK/real.csv"
touch "$WORK/amounts" "$WORK/orders" "$WORK/ibans" "$WORK/names"
sort -u -o "$WORK/names" "$WORK/names"

FOUND=0
# check <what> <grep options> <patterns file> [paths to leave out, as a regex]
check() {
  local hits
  [[ -s "$3" ]] || return 0
  hits=$(cd "$WORK/tree" && grep -rnI $2 -f "$3" . | sed 's|^\./||' | grep -Ev "${4:-^$}" | cut -c1-160 || true)
  if [[ -n "$hits" ]]; then
    echo "== $1" >&2
    echo "$hits" >&2
    FOUND=1
  fi
}
if [[ -e "$WORK/tree/private" ]]; then
  echo "== private/ is in the tree" >&2
  FOUND=1
fi
check "Account code" "-wF" "$WORK/accounts"
check "Account holder" "-iF" "$WORK/names"
check "Order reference of a real movement" "-wF" "$WORK/orders"
check "IBAN" "-F" "$WORK/ibans"
check "Amount of a real movement" "-wF" "$WORK/amounts" "^apps/server/test/fixtures/prices/"
if [[ $FOUND == 1 ]]; then
  echo "Not published: $REF holds data of the user (above). Replace it with invented data." >&2
  exit 1
fi
echo "== $REF holds no data from ${#EXPORTS[@]} export(s) in private/"
[[ $DRY == 1 ]] && exit 0

# The public copy must be exactly what GitHub has, so the new commit goes on top of it.
if ! git -C "$PUBLIC" rev-parse --git-dir >/dev/null 2>&1; then
  echo "$PUBLIC is not a git repository (PUBLIC_DIR to point at the public copy)" >&2
  exit 2
fi
if [[ -n "$(git -C "$PUBLIC" status --porcelain)" ]]; then
  echo "$PUBLIC has changes not committed" >&2
  exit 2
fi
git -C "$PUBLIC" fetch -q origin
if [[ "$(git -C "$PUBLIC" rev-parse HEAD)" != "$(git -C "$PUBLIC" rev-parse origin/main)" ]]; then
  echo "$PUBLIC and GitHub differ: bring them back together first" >&2
  exit 2
fi

restore() {
  git -C "$PUBLIC" reset -q --hard
  git -C "$PUBLIC" clean -qfd
}
(cd "$PUBLIC" && git ls-files -z | xargs -0 rm -f)
(cd "$WORK/tree" && tar -c .) | tar -x -C "$PUBLIC"
git -C "$PUBLIC" add -A
if git -C "$PUBLIC" diff --cached --quiet; then
  restore
  echo "Nothing new to publish"
  exit 0
fi
echo "== Changes since the last publication"
git -C "$PUBLIC" diff --cached --stat
echo "Author: $(git -C "$PUBLIC" config user.name) <$(git -C "$PUBLIC" config user.email)>"
if [[ $YES == 0 ]]; then
  if [[ ! -t 0 ]]; then
    restore
    echo "No terminal to ask: --yes to publish without asking" >&2
    exit 2
  fi
  read -r -p "Publish to GitHub? [y/N] " answer
  if [[ "$answer" != y && "$answer" != Y ]]; then
    restore
    echo "Not published"
    exit 1
  fi
fi
git -C "$PUBLIC" commit -q -m "$MESSAGE"
git -C "$PUBLIC" push -q origin HEAD:main
echo "== Published $(git -C "$PUBLIC" rev-parse --short HEAD)"
