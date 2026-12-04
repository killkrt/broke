#!/bin/bash
# Checks the commits a push would send for data of the user (D37). The pre-push hook
# (.githooks/pre-push) runs it on every push; by hand, with git rev-list arguments:
#
#   deploy/check-data.sh main --not --remotes=github
#
# Stops (exit 1) when a commit adds a line, or carries a message, holding:
# - from the broker exports in private/ (never committed): the Directa account code, the holder's
#   name, an order reference, an amount (from 100 written as in the export, "123,45"; from 1000
#   also with a point, "1234.56"); from Trade Republic: transaction ids, IBANs, counterparties;
# - a string listed in private/denylist.txt (one per line, case ignored: email, domains, ...);
# - a private key or an access token;
# or when it adds a file under private/, a .env file or deploy/release.env, or its author or
# committer email has no "noreply" in it. Recorded price responses
# (apps/server/test/fixtures/prices) are left out of the amounts: they are full of market prices.
# Binary files added are listed, not read: look at them.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
if [[ $# == 0 ]]; then
  echo "Usage: deploy/check-data.sh <git rev-list arguments>" >&2
  exit 2
fi

shopt -s nullglob
EXPORTS=(private/*.csv)
if [[ ${#EXPORTS[@]} == 0 ]]; then
  echo "No broker export in private/: nothing to check the commits against" >&2
  exit 2
fi

WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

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
if [[ -f private/denylist.txt ]]; then
  grep -v -e '^#' -e '^[[:space:]]*$' private/denylist.txt >"$WORK/deny" || true
fi
touch "$WORK/deny"
cat >"$WORK/secrets" <<'EOF'
-----BEGIN [A-Z ]*PRIVATE KEY-----
ghp_[A-Za-z0-9]{36}
github_pat_[A-Za-z0-9_]{50,}
dckr_pat_[A-Za-z0-9_-]{20,}
tskey-[A-Za-z0-9-]{20,}
AKIA[0-9A-Z]{16}
xox[abprs]-[A-Za-z0-9-]{10,}
sk-[A-Za-z0-9_-]{32,}
EOF

COMMITS=$(git rev-list "$@" | wc -l | tr -d ' ')
if [[ $COMMITS == 0 ]]; then
  echo "== Nothing new to check"
  exit 0
fi

# Every line the commits add, and every line of their messages: the text in "text", where it
# comes from ("<commit> <path>") at the same line number in "where". Merges show only what they
# change compared to the automatic merge (a conflict resolved by hand).
git log --no-color --no-ext-diff --unified=0 -p --diff-merges=remerge \
  --format='@@@COMMIT %h%n%B%n@@@END' "$@" | awk -v text="$WORK/text" -v where="$WORK/where" '
  /^@@@COMMIT / { c = $2; msg = 1; next }
  msg && $0 == "@@@END" { msg = 0; next }
  msg { print > text; print c " (message)" > where; next }
  /^diff --/ { hdr = 1; next }
  hdr && /^\+\+\+ / { p = substr($0, 5); sub(/^b\//, "", p); next }
  /^@@/ { hdr = 0; next }
  !hdr && /^\+/ { print substr($0, 2) > text; print c " " p > where }
'
touch "$WORK/text" "$WORK/where"

FOUND=0
# check <what> <grep options> <patterns file> [paths to leave out, as a regex]
check() {
  local hits
  [[ -s "$3" ]] || return 0
  hits=$(grep -na $2 -f "$3" "$WORK/text" | awk -v where="$WORK/where" -v skip="${4:-}" '
    BEGIN { while ((getline l < where) > 0) w[++n] = l }
    {
      i = index($0, ":"); k = substr($0, 1, i - 1) + 0
      split(w[k], f, " ")
      if (skip != "" && f[2] ~ skip) next
      print w[k] ": " substr($0, i + 1)
    }' | cut -c1-200 | sort -u || true)
  if [[ -n "$hits" ]]; then
    echo "== $1" >&2
    echo "$hits" >&2
    FOUND=1
  fi
}
check "Account code" "-wF" "$WORK/accounts"
check "Account holder or counterparty" "-iF" "$WORK/names"
check "Order reference of a real movement" "-wF" "$WORK/orders"
check "IBAN" "-F" "$WORK/ibans"
check "Amount of a real movement" "-wF" "$WORK/amounts" "^apps/server/test/fixtures/prices/"
check "Listed in private/denylist.txt" "-iF" "$WORK/deny"
check "Private key or access token" "-E" "$WORK/secrets"

files=$(git log --format= --name-only --diff-filter=AMR "$@" | sort -u |
  grep -E '^private/|(^|/)\.env$|(^|/)\.env\.[^/]*$|^deploy/release\.env$|\.(pem|key|p12|pfx)$|(^|/)id_(rsa|ecdsa|ed25519)$' |
  grep -Ev '\.example$' || true)
if [[ -n "$files" ]]; then
  echo "== Files that never leave this machine" >&2
  echo "$files" >&2
  FOUND=1
fi
emails=$(git log --format='%h %ae %ce' "$@" | awk '$2 !~ /noreply/ || $3 !~ /noreply/')
if [[ -n "$emails" ]]; then
  echo "== Author or committer email that is not a noreply" >&2
  echo "$emails" >&2
  FOUND=1
fi

if [[ $FOUND == 1 ]]; then
  echo "Stopped: data of the user in the commits above (checked $COMMITS)." >&2
  exit 1
fi
echo "== $COMMITS commit(s) checked against ${#EXPORTS[@]} export(s) in private/: no data of the user"
binaries=$(git log --format= --numstat --diff-filter=A "$@" | awk -F'\t' '$1 == "-" { print $3 }' | sort -u)
if [[ -n "$binaries" ]]; then
  echo "== Binary files added (not read, look at them):"
  echo "$binaries"
fi
