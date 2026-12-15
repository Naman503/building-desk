#!/usr/bin/env bash
# Stop hook: before Claude ends its turn, run scripts/verify.sh if code changed.
# If checks fail, exit 2 sends the failures back to Claude, which must keep working.
# After 3 blocked attempts in a row it lets Claude stop, so it can't loop forever;
# CLAUDE.md then requires Claude to report the failures honestly.
input="$(cat)"
cd "${CLAUDE_PROJECT_DIR:-.}" || exit 0
[ -x scripts/verify.sh ] || exit 0
git rev-parse --is-inside-work-tree >/dev/null 2>&1 || exit 0

# Nothing changed (a question, a plan, a review) -> nothing to verify.
[ -z "$(git status --porcelain --untracked-files=normal -- . ':!*.md' ':!docs/**')" ] && exit 0

sid="$(printf '%s' "$input" | python3 -c 'import sys,json; print(json.load(sys.stdin).get("session_id","x"))' 2>/dev/null || echo x)"
counter="${TMPDIR:-/tmp}/claude-verify-$sid"
tries="$(cat "$counter" 2>/dev/null || echo 0)"

out="$(scripts/verify.sh 2>&1)"; status=$?
if [ $status -eq 0 ]; then rm -f "$counter"; exit 0; fi

if [ "$tries" -ge 3 ]; then
  rm -f "$counter"
  exit 0
fi
echo $((tries + 1)) > "$counter"
{
  echo "Finish check failed (scripts/verify.sh, attempt $((tries + 1)) of 3). Fix these before finishing."
  echo "If a failure is unrelated to your change or can't be fixed now, say so to the user plainly."
  echo "--- last 60 lines ---"
  printf '%s\n' "$out" | tail -60
} >&2
exit 2
