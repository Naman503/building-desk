# Shared helper: read the hook's JSON from stdin and print tool_input.file_path.
read_file_path() {
  local input; input="$(cat)"
  if command -v jq >/dev/null 2>&1; then
    printf '%s' "$input" | jq -r '.tool_input.file_path // empty'
  else
    printf '%s' "$input" | python3 -c 'import sys,json; print(json.load(sys.stdin).get("tool_input",{}).get("file_path",""))'
  fi
}
