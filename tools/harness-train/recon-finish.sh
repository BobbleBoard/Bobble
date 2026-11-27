#!/bin/bash
# A PASSING RECONSTRUCTION RUN, MADE INTO A CLEAN BOBBLE CHAT.
#
#   tools/harness-train/recon-finish.sh <run dir> [--install HOME]
#
# Env: RECON_ENDPOINT (the teacher's OpenAI URL, e.g. http://host:8095/v1), RECON_MODEL
# (its served name), RECON_KEY_FILE (a file holding its key; kept out of the repo).
# Needs <run dir>/scorecard.json with verdict PASS (recon-score.py), session.jsonl and
# home.txt. Steps: scan (fresh), edit (the teacher rewrites what leaks the hidden
# material), cadence (a short line to the person where a run went silent), build (a pi
# session plus the workspace in a Bobble home). Without --install the chat is built under
# <run dir>/chat-home for a look first; with it, into HOME (the person's own Bobble).
# Run it when no reconstruction is running: the edit passes share the teacher's server.
set -eu
RUN="$1"; shift
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
T="$ROOT/tools/harness-train/recon-trace.mjs"
: "${RECON_ENDPOINT:?}" "${RECON_MODEL:?}" "${RECON_KEY_FILE:?}"
INSTALL=""
if [ "${1:-}" = "--install" ]; then INSTALL="$2"; fi
verdict=$(python3 -c "import json;print(json.load(open('$RUN/scorecard.json'))['verdict'])")
if [ "$verdict" != PASS ]; then echo "$RUN: scorecard says $verdict; not finishing it"; exit 1; fi
H=$(cat "$RUN/home.txt")
W=$(python3 -c "import json;print(json.load(open('$RUN/scorecard.json'))['workspace'])")
CHAT=$(echo "$W" | sed -E 's#^(.*/Bobble/[^/]+)/workspace/.*#\1#')
SLUG=$(basename "$CHAT")
TR="$RUN/trace"
rm -rf "$TR"
node "$T" scan "$RUN/session.jsonl" "$TR" | tail -1
node "$T" edit "$TR" --endpoint "$RECON_ENDPOINT" --model "$RECON_MODEL" --key-file "$RECON_KEY_FILE" > "$RUN/edit.log" 2>&1
tail -c 200 "$RUN/edit.log"; echo
node "$T" cadence "$TR" --endpoint "$RECON_ENDPOINT" --model "$RECON_MODEL" --key-file "$RECON_KEY_FILE" 2>&1 | tail -1
DEST="${INSTALL:-$RUN/chat-home}"
mkdir -p "$DEST"
# A chat of that name already there (an earlier run of the same piece) is never written over.
base="$SLUG"; n=2
while [ -e "$DEST/Bobble/$SLUG" ]; do SLUG="$base-$n"; n=$((n + 1)); done
node "$T" build "$RUN/session.jsonl" "$TR" --home "$DEST" --slug "$SLUG" --workspace "$CHAT/workspace" --old-root "$CHAT" 2>&1 | tail -2
[ -f "$TR/unresolved.json" ] && echo "still leaking after the edit: $(python3 -c "import json;print(len(json.load(open('$TR/unresolved.json'))))") parts (see $TR/unresolved.json)"
echo "$RUN: chat '$SLUG' built in $DEST"
