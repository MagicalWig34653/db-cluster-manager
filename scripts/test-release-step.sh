#!/usr/bin/env bash
# The release step of release.yml must cope with a release or draft that already exists for the tag (made by hand).
# Runs the step's shell block, taken from the workflow itself, against a stub gh. No network. Usage: scripts/test-release-step.sh
set -euo pipefail
cd "$(dirname "$0")/.."

STEP="Create GitHub Release"
APPEND=0   # 1: the generated notes header (source offer) is added below hand-written notes
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

awk -v name="- name: $STEP" '
  index($0, name) && substr($0, length($0) - length(name) + 1) == name { found = 1; next }
  found && !inside && /^ *run: \|$/ { match($0, /^ */); indent = RLENGTH; inside = 1; next }
  inside { if ($0 !~ /^ *$/) { match($0, /^ */); if (RLENGTH <= indent) exit } print substr($0, indent + 3) }
' .github/workflows/release.yml > "$work/step.sh"
[ -s "$work/step.sh" ] || { echo "step '$STEP' not found in release.yml" >&2; exit 1; }

mkdir "$work/bin"
cat > "$work/bin/gh" <<'STUB'
#!/usr/bin/env bash
echo "$*" >> "$STATE/calls"
case "$1 $2" in
  "release view")
    [ -f "$STATE/exists" ] || { echo "release not found" >&2; exit 1; }
    if [[ "$*" == *"--json body"* ]]; then
      [ ! -f "$STATE/fail-body" ] || { echo "HTTP 502" >&2; exit 1; }
      cat "$STATE/body"
    fi ;;
  "release create")
    [ ! -f "$STATE/exists" ] || { echo "HTTP 422: Validation Failed (already_exists)" >&2; exit 1; }
    touch "$STATE/exists" ;;
  "release upload") [ -f "$STATE/exists" ] ;;
  "release edit")
    [ -f "$STATE/exists" ] || exit 1
    while [ $# -gt 0 ]; do [ "$1" != "--notes-file" ] || cp "$2" "$STATE/body"; shift; done ;;
  *) echo "unexpected gh call: $*" >&2; exit 2 ;;
esac
STUB
chmod +x "$work/bin/gh"

failures=0
check() { # <description> <command...>
  if "${@:2}" >/dev/null 2>&1; then echo "  ok   $1"; else echo "  FAIL $1"; failures=$((failures + 1)); fi
}
not() { ! "$@"; }
called() { grep -q -- "$1" "$STATE/calls"; }
count() { [ "$(grep -c -- "$1" "$STATE/body")" = "$2" ]; }

new_case() { # <name>
  echo "$1"
  export STATE="$work/$1"
  mkdir -p "$STATE"
  : > "$STATE/calls"
  : > "$STATE/body"
}
run_step() { # <tag>; like GitHub's default shell: bash -e
  rm -rf "${STATE:?}/run"
  mkdir -p "$STATE/run/release" "$STATE/run/tmp"
  echo "Changes in $1" > "$STATE/run/release/RELEASE_NOTES.md"
  touch "$STATE/run/release/a_linux_amd64.tar.gz" "$STATE/run/release/a_linux_amd64.bom.json" "$STATE/run/release/SHA256SUMS"
  (cd "$STATE/run/release" && PATH="$work/bin:$PATH" TAG="$1" RUNNER_TEMP="$STATE/run/tmp" bash -e "$work/step.sh") > "$STATE/log" 2>&1
}

new_case "no release yet"
check "step succeeds" run_step v1.2.3
check "release is created" called "^release create v1.2.3 "
check "assets are attached" called "^release create v1.2.3 .*SHA256SUMS"

new_case "release made by hand"
touch "$STATE/exists"; echo "Hand-written notes" > "$STATE/body"
check "step succeeds" run_step v1.2.3
check "no second release is created" not called "^release create"
check "assets are uploaded, replacing same names" called "^release upload v1.2.3 --clobber .*SHA256SUMS"
check "hand-written notes are kept" count "Hand-written notes" 1
check "title and draft state are left alone" not called "--title\|--draft"
if [ $APPEND = 1 ]; then
  check "generated header is added" count "Changes in v1.2.3" 1
  echo "  (run again, notes saved with CRLF as the web editor does)"
  sed 's/$/\r/' "$STATE/body" > "$STATE/crlf" && mv "$STATE/crlf" "$STATE/body"
  check "step succeeds again" run_step v1.2.3
  check "header is not added twice" count "Changes in v1.2.3" 1
else
  check "notes are not edited" not called "^release edit"
fi

new_case "draft without notes"
touch "$STATE/exists"
check "step succeeds" run_step v1.2.3
check "generated notes are filled in" count "Changes in v1.2.3" 1

new_case "notes cannot be read"
touch "$STATE/exists"; echo "Hand-written notes" > "$STATE/body"; touch "$STATE/fail-body"
check "step fails" not run_step v1.2.3
check "notes are not overwritten" count "Hand-written notes" 1

[ $failures = 0 ] || { echo "$failures check(s) failed" >&2; exit 1; }
echo "release step: ok"
