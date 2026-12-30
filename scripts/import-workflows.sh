#!/usr/bin/env bash
# Import workflow JSON into the local n8n container, always INACTIVE.
#   bash scripts/import-workflows.sh                 # workflows/WF-*.json
#   bash scripts/import-workflows.sh --tests         # also tests/workflows/TEST-*.json
#   bash scripts/import-workflows.sh path/a.json ... # specific files
# Refuses files with "active": true, refuses anything that fails validation, and
# checks afterwards that no workflow on the instance is active.
# Re-importing a file updates the workflow with the same id (ids are fixed in the JSON).
set -euo pipefail
cd "$(dirname "$0")/.."
CONTAINER="${N8N_CONTAINER:-insta-campaign-n8n}"

files=()
with_tests=0
for a in "$@"; do
  case "$a" in
    --tests) with_tests=1 ;;
    *) files+=("$a") ;;
  esac
done
if [ ${#files[@]} -eq 0 ]; then
  files=(workflows/WF-*.json)
  [ "$with_tests" = 1 ] && files+=(tests/workflows/TEST-*.json)
fi

node scripts/build-workflows.mjs --check
node scripts/validate-workflows.mjs > /dev/null || { echo "validation failed: run npm run validate:workflows" >&2; exit 1; }

for f in "${files[@]}"; do
  node -e 'const w=JSON.parse(require("fs").readFileSync(process.argv[1]));if(w.active!==false){console.error(process.argv[1]+": active must be false");process.exit(1)}' "$f"
done

# One n8n process imports the whole batch (each n8n CLI start takes several seconds).
tmp="/tmp/wf-import-$$"
docker exec "$CONTAINER" mkdir -p "$tmp"
trap 'docker exec "$CONTAINER" rm -rf "$tmp" >/dev/null 2>&1 || true' EXIT
for f in "${files[@]}"; do docker cp -q "$f" "$CONTAINER:$tmp/$(basename "$f")"; done
docker exec "$CONTAINER" n8n import:workflow --separate --input="$tmp" 2>&1 | grep -v -E '^\s*$|deprecat|N8N_RUNNERS|license SDK' || true
# Trust the database, not the CLI output: every file must match what is stored.
python3 -I scripts/lib/n8n_state.py match "${files[@]}"

active=$(python3 -I scripts/lib/n8n_state.py published)
if [ -n "$active" ]; then
  echo "WARNING: active workflows found:" >&2
  echo "$active" >&2
  exit 1
fi
echo "OK: no workflow is active"
