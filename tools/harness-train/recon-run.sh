#!/bin/bash
# ONE RECONSTRUCTION RUN, START TO SCORECARD.
#
#   tools/harness-train/recon-run.sh <task id> <run name> [<task id> <run name> ...]
#
# Env: RECON_REMOTE_MODELS (a remote-models.json with the teacher at its full window; it
# holds a key, so it lives outside the repo), RECON_OUT (default deliverables/recon-runs),
# RECON_BOX (ssh host of the shared model server; when set, BOBBLE_PRIORITY is raised in
# its ~/Desktop/communication for the run so the other session yields).
#
# RECON_LOCK (default heavy): the machine-wide lock class the run holds. MEASURED 2026-11-27:
# under `probe` (three at once) two other sessions' runs collided and the freeze guard killed
# both; a film run is two to three hours of renders, so it takes `heavy` and every model run
# of every session takes turns with it (heavy also waits for AC power and is paused on battery).
#
# Each run: one natural turn (RECON_ONE_TURN=1), headed, stopped when that turn ends; the
# session and the home's path are kept, then recon-score.py writes scorecard.json,
# final.mp4 and sheet.jpg. Runs go one after another: one heavy thing on the Mac at a time.
set -u
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT_ROOT="${RECON_OUT:-$ROOT/deliverables/recon-runs}"
: "${RECON_REMOTE_MODELS:?set RECON_REMOTE_MODELS to the remote-models.json with the teacher}"
set -m
priority() {
  [ -n "${RECON_BOX:-}" ] || return 0
  if [ "$1" = on ]; then
    ssh -o ConnectTimeout=8 -o BatchMode=yes "$RECON_BOX" "echo \"bobble: reconstruction run $2 (since \$(date +%H:%M))\" > ~/Desktop/communication/BOBBLE_PRIORITY" || true
  else
    ssh -o ConnectTimeout=8 -o BatchMode=yes "$RECON_BOX" 'rm -f ~/Desktop/communication/BOBBLE_PRIORITY' || true
  fi
}
trap 'priority off; [ -n "${pid:-}" ] && kill -TERM -- -$pid 2>/dev/null; [ -n "${wp:-}" ] && kill $wp 2>/dev/null' EXIT
# WHAT BECAME OF THE APP, every 5 s, written when it changes. MEASURED 2026-11-27: b5-l
# and b8-l lost their app mid-turn with no quit, no crash report and no guard event (b8-l's
# main log simply stops); this says whether the main process was stopped (T), a zombie or
# gone, and how many processes in its group were stopped.
watch_app() {
  local log="$1" last="" m st pg stopped line
  while kill -0 "$pid" 2>/dev/null; do
    m=$(ps -axo pid=,command= | grep -F -- "--remote-debugging-port=0 $ROOT/app" | grep -v -F 'grep' | awk '{print $1}' | head -1)
    if [ -n "$m" ]; then
      st=$(ps -o stat= -p "$m" | tr -d ' ')
      pg=$(ps -o pgid= -p "$m" | tr -d ' ')
      stopped=$(ps -axo pgid=,stat= | awk -v g="$pg" '$1 == g && $2 ~ /T/' | wc -l | tr -d ' ')
      line="main $m stat $st, $stopped stopped in its group"
    else
      line="no app process"
    fi
    if [ "$line" != "$last" ]; then echo "$(date -u +%FT%TZ) $line" >> "$log"; last="$line"; fi
    sleep 5
  done
}
while [ $# -ge 2 ]; do
  task=$1 run=$2; shift 2
  OUT="$OUT_ROOT/$run"
  mkdir -p "$OUT"
  # The original's video, rendered once: the scorecard and the teacher's compare command use it.
  python3 "$ROOT/tools/harness-train/recon-score.py" --original "$task" > /dev/null || true
  (
    cd "$ROOT" &&
      RECON_ONE_TURN=1 TEACH=1 ENGINE=auto TASKS="$task" MODEL=remote:box-flashnext \
        TASK_FILE=tools/harness-train/tasks/reconstruct.jsonl REMOTE_MODELS="$RECON_REMOTE_MODELS" \
        HEADED=1 PI_DIAG_PROMPTS="$OUT/prompts.jsonl" PI_E2E_KEEP_HOME=1 SHOT_DIR="$OUT" \
        node scripts/with-lock.mjs "${RECON_LOCK:-heavy}" -- node apps/desktop/tests/e2e/deep-tasks-probe.mjs > "$OUT/probe.log" 2>&1
    echo "exit $?" >> "$OUT/probe.log"
  ) &
  pid=$!
  watch_app "$OUT/proc.log" &
  wp=$!
  until [ -f "$OUT/probe.log" ]; do sleep 2; done
  # The box yields to this run only once it holds the lock and starts (it can queue for hours).
  until grep -q -E "starting remote|model  up|^exit " "$OUT/probe.log"; do sleep 3; done
  priority on "$run"
  until grep -q "matched after turn" "$OUT/probe.log" || grep -q "^exit " "$OUT/probe.log"; do sleep 3; done
  # The home this run made: the newest test home, and its newest session.
  H=$(ls -dt "${TMPDIR:-/tmp}"/pd-home-deep-tasks-* 2>/dev/null | head -1)
  F=$(ls -t "$H"/.pi/agent/sessions/*/*.jsonl 2>/dev/null | head -1)
  [ -n "$F" ] && cp "$F" "$OUT/session.jsonl"
  echo "$H" > "$OUT/home.txt"
  kill -TERM -- -$pid 2>/dev/null; sleep 6; kill -KILL -- -$pid 2>/dev/null; wait $pid 2>/dev/null
  kill $wp 2>/dev/null; wait $wp 2>/dev/null
  pid= wp=
  priority off
  echo "$run: $(grep -E 'matched|^exit ' "$OUT/probe.log" | tail -1)"
  if [ -f "$OUT/session.jsonl" ]; then
    python3 "$ROOT/tools/harness-train/recon-score.py" "$OUT" "$task" || true
  fi
done
