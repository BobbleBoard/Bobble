#!/bin/bash
# Run the HyperFrames CLI with the motion module's sealed environment (no sandbox-exec).
H=$HOME/.cache/bobble/gen/hyperframes
exec env -i HOME=$H/home XDG_STATE_HOME=$H/home/.state TMPDIR=$H/home/tmp PATH=/usr/bin:/bin LANG=en_US.UTF-8 \
  HYPERFRAMES_NO_TELEMETRY=1 DO_NOT_TRACK=1 HYPERFRAMES_NO_UPDATE_CHECK=1 HYPERFRAMES_NO_AUTO_INSTALL=1 \
  HYPERFRAMES_NO_OPTIONAL_INSTALL=1 HYPERFRAMES_SKIP_SKILLS=1 HF_NO_BROWSER=1 BROWSER=none \
  HYPERFRAMES_BROWSER_PATH="$(python3 -c "import json;print(json.load(open('$H/motion.json'))['chrome'])")" \
  HYPERFRAMES_FFMPEG_PATH=/opt/homebrew/bin/ffmpeg HYPERFRAMES_FFPROBE_PATH=/opt/homebrew/bin/ffprobe \
  HYPERFRAMES_FONT_CACHE_DIR=$H/home/.cache/hyperframes/fonts NODE_OPTIONS="--require $H/home/bobble-offline.cjs" \
  /opt/homebrew/bin/node $H/pkg/node_modules/hyperframes/bin/hyperframes.mjs "$@"
