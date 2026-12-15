#!/usr/bin/env bash
# PostToolUse: format and lint-fix the file Claude just edited with Biome.
# Never fails the edit: formatting problems are ignored.
source "$(dirname "$0")/_path.sh"
f="$(read_file_path)"
[ -z "$f" ] || [ ! -f "$f" ] && exit 0
cd "${CLAUDE_PROJECT_DIR:-.}" || exit 0
case "$f" in
  *.js|*.jsx|*.ts|*.tsx|*.json|*.css)
    [ -x node_modules/.bin/biome ] && node_modules/.bin/biome check --write --no-errors-on-unmatched "$f" >/dev/null 2>&1 ;;
esac
exit 0
