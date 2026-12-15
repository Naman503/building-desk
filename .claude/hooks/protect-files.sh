#!/usr/bin/env bash
# PreToolUse: block edits to secrets, lockfiles and git internals.
# Exit 2 blocks the edit and shows the message to Claude.
source "$(dirname "$0")/_path.sh"
f="$(read_file_path)"
[ -z "$f" ] && exit 0
name="$(basename "$f")"
case "$name" in
  .env.example) exit 0 ;;
  .env|.env.*|*.pem|*.key|id_rsa*)
    echo "Blocked: $name holds secrets. Put new keys in .env.example with a fake value and tell the user." >&2; exit 2 ;;
  package-lock.json|yarn.lock|pnpm-lock.yaml|bun.lockb|poetry.lock|Cargo.lock)
    echo "Blocked: don't hand-edit $name. Change dependencies with the package manager." >&2; exit 2 ;;
esac
case "$f" in
  */.git/*) echo "Blocked: don't edit files inside .git." >&2; exit 2 ;;
esac
exit 0
