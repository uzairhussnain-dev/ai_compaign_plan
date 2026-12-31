#!/usr/bin/env bash
# Live workflow tests inside the n8n server.
#   bash scripts/test-workflows.sh            # all suites: WF-00, WF-99, WF-01, WF-02, WF-03, WF-04, WF-05, WF-06
#   bash scripts/test-workflows.sh wf00|wf99|wf01|wf02|wf03|wf04|wf05|wf06  # one or more suites
#
# Why it works this way (n8n 3.5.6):
#   - `n8n execute` (CLI) cannot load the Data Table module, so tests must run in the server.
#   - In non-manual runs n8n calls sub-workflows and error workflows only from their
#     PUBLISHED version.
# So the script temporarily publishes WF-00, WF-99, the TEST workflows and
# "TEST | Live Test Runner" (a webhook that accepts requests from inside the container only),
# triggers the suites from inside the container, and then restores the previous publish
# state, also on failure or Ctrl-C. Tests use test_ tables only and drop them.
set -euo pipefail
cd "$(dirname "$0")/.."
CONTAINER="${N8N_CONTAINER:-insta-campaign-n8n}"
RUNNER_PATH=$(node -e 'const w=require("./tests/workflows/TEST-live-test-runner.json");console.log(w.nodes.find(n=>n.type==="n8n-nodes-base.webhook").parameters.path)')
URL="http://127.0.0.1:5678/webhook/$RUNNER_PATH"
# Publish order matters: n8n refuses to publish a workflow whose sub-workflows are unpublished.
# The two workflows on one line do not depend on each other, so they are published together
# (never more than two n8n processes, to stay well inside the container's memory limit).
ROUNDS=(
  "Wf00DataAccess01"
  "Wf99ErrorHandler"
  "Di9njXxf9J5ODYGa Wf02Strategist01"
  "Wf03ContentGen01 Wf04CreativeGen1"
  "Wf05ApprovePost1 WfT99FailChild01"
  "WfT00DataTests01 WfT99ErrorTest01"
  "WfT01CampaignTst WfT02StrategyTst"
  "WfT03MockServer1 WfT03GeminiMock1"
  "WfT03ContentTst1 WfT04BuildAssets"
  "WfT04SyncRenders WfT05BuildReview"
  "WfT05ReviewPosts Wf06AdResults001"
  "WfT06AdResultTst"
  "WfTLiveRunner001"
)
read -r -a ORDER <<<"${ROUNDS[*]}"
suites=("$@")
[ ${#suites[@]} -eq 0 ] && suites=(wf00 wf99 wf01 wf02 wf03 wf04 wf05 wf06)

n8n_cli() { docker exec "$CONTAINER" n8n "$@" 2>&1 | grep -v -E 'license SDK|^\s*$' || true; }
# Reads the database (read-only, 0.05 s) instead of starting an n8n process (6 s).
published() { python3 -I scripts/lib/n8n_state.py published; }
post() { docker exec "$CONTAINER" wget -q -O- -T "$2" --header 'Content-Type: application/json' --post-data "{\"suite\":\"$1\"}" "$URL" 2>/dev/null; }

node scripts/build-workflows.mjs --check
node scripts/validate-workflows.mjs > /dev/null || { echo "validation failed: run npm run validate:workflows" >&2; exit 1; }
imported=$(python3 -I scripts/lib/n8n_state.py ids)
for id in "${ORDER[@]}"; do
  grep -qx "$id" <<<"$imported" || { echo "workflow $id is not imported: run npm run import:workflows -- --tests" >&2; exit 1; }
done

before=$(published)
we_published=()
restore() {
  local i
  # One command is enough when nothing was published before and only our workflows are now.
  if [ -z "$before" ] && [ "$(published | sort)" = "$(printf '%s\n' "${we_published[@]}" | sort)" ]; then
    n8n_cli unpublish:workflow --all > /dev/null
  else
    for ((i=${#we_published[@]}-1; i>=0; i--)); do n8n_cli unpublish:workflow --id="${we_published[$i]}" > /dev/null; done
  fi
  local now; now=$(published)
  if [ "$now" != "$before" ]; then echo "WARNING: publish state differs from before the tests:" >&2; echo "$now" >&2; return 1; fi
  echo "publish state restored ($( [ -z "$before" ] && echo 'nothing published' || echo "$before" | tr '\n' ' '))"
}
trap restore EXIT

for round in "${ROUNDS[@]}"; do
  todo=()
  for id in $round; do grep -qx "$id" <<<"$before" || todo+=("$id"); done
  # Recorded first, so an interrupted publish is undone as well.
  we_published+=("${todo[@]}")
  for id in "${todo[@]}"; do n8n_cli publish:workflow --id="$id" > /dev/null & done
  wait
  for id in "${todo[@]}"; do
    if ! published | grep -qx "$id"; then
      # Once more on its own; this also shows n8n's reason.
      out=$(n8n_cli publish:workflow --id="$id")
      if ! published | grep -qx "$id"; then echo "could not publish $id:" >&2; echo "$out" >&2; exit 1; fi
    fi
  done
done
echo "published for the test run: ${we_published[*]:-none}"

printf 'waiting for the runner webhook'
for _ in $(seq 1 60); do
  if post ping 10 | grep -q pong; then echo ' ... live'; break; fi
  printf '.'; sleep 2
done
post ping 10 | grep -q pong || { echo; echo "runner webhook did not come up within 2 minutes" >&2; exit 1; }

run_suite() {
  local s=$1 res
  echo "== suite $s"
  res=$(post "$s" 600) || { echo "request failed" >&2; return 1; }
  printf '%s' "$res" | node -e '
    let s = ""; process.stdin.on("data", d => s += d).on("end", () => {
      let j; try { j = JSON.parse(s); } catch { console.log(s.slice(0, 2000)); process.exit(1); }
      if (j.error) {
        const m = String(j.error).match(/tests? failed: (.*?)( \[line \d+\])?$/s);
        let detail = m ? m[1] : j.error;
        try { const f = JSON.parse(detail); detail = (f.failed || f).map ? (f.failed || f).map(x => typeof x === "string" ? x : `FAIL ${x.case} ${x.name} -> ${x.problems.join("; ")}`).join("\n") : detail; } catch {}
        console.log(detail); process.exit(1);
      }
      if (j.report) { for (const r of j.report) console.log(`${r.pass ? "PASS" : "FAIL"} ${String(r.case).padStart(2)} ${r.name}${r.problems.length ? "  -> " + r.problems.join("; ") : ""}`); console.log(`${j.passed}/${j.total} passed`); process.exit(j.failed ? 1 : 0); }
      console.log(JSON.stringify(j, null, 2)); process.exit(j.passed === false ? 1 : 0);
    });'
}

# WF-04 and WF-05 need the host: build the render job in n8n, render it here, then continue in n8n.
run_with_render() {
  local wf=$1 ok=0 dir job
  clean_test_files
  run_suite "$wf-build" || ok=1
  echo "== host renderer (test files only)"
  for job in assets/generated/_test-*.render-job.json; do
    [ -e "$job" ] || { echo "WF-04 wrote no render job" >&2; ok=1; break; }
    dir=$(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1])).dir' "$job")
    node scripts/render.mjs --dir "$dir" | tail -n 2 || ok=1
    node scripts/check-render.mjs "$dir" || ok=1
  done
  run_suite "$wf-rendered" || ok=1
  if [ "$wf" = wf05 ]; then
    node scripts/check-package.mjs assets/generated/_test-*.publishing-package.json --expect D1-02,D2-02 || ok=1
  fi
  clean_test_files
  return $ok
}
# Only files made by the tests: _test-*.json and _test/.
clean_test_files() { rm -rf assets/generated/_test assets/generated/_test-*.render-job.json assets/generated/_test-*.publishing-package.json assets/generated/_test-imports; }

status=0
for s in "${suites[@]}"; do
  if [ "$s" = wf06 ]; then
    clean_test_files
    cp -r tests/fixtures/ads assets/generated/_test-imports
    run_suite wf06 || status=1
    clean_test_files
  elif [ "$s" = wf04 ] || [ "$s" = wf05 ]; then run_with_render "$s" || status=1; else run_suite "$s" || status=1; fi
done
exit $status
