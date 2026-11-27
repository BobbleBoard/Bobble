#!/bin/sh
# Re-lock every Python environment Bobble's generation modules install.
#
#   sh packages/gen-service/python/locks/lock.sh
#
# Each `<env>.in` names what the env is for; `<env>.overrides.txt` (when there is
# one) leaves out a dependency nothing Bobble runs imports. The output,
# `<env>.lock.txt`, is every package at one exact version with the sha256 of each
# artifact, the bundled wheel included by its path relative to the lock. The app
# installs it with `uv pip install --require-hashes --no-deps --no-build`
# (gen-service locked-env.ts; the 3D engine's envs.py for mflux.lock.txt), so a
# Mac gets exactly the tested set and checks every byte.
#
# Reproducible: the resolution is frozen at LOCKED_BEFORE (`--exclude-newer`), so a
# re-run gives the same locks until that date or an input is moved on purpose.
# Re-run after rebuilding a bundled wheel — its hash is in the lock.
#
# Needs uv and the network. macOS 14 on Apple silicon is the floor MLX's wheels set.
set -eu
LOCKED_BEFORE='2026-11-27T00:00:00Z'
HERE=$(cd "$(dirname "$0")" && pwd)
PREBUILT="$HERE/../../../gen3d-engine/prebuilt/darwin-arm64"
export MACOSX_DEPLOYMENT_TARGET=14.0

lock() { # dir env [extra uv pip compile flags…]
  dir=$1
  env=$2
  shift 2
  overrides=''
  [ -f "$dir/$env.overrides.txt" ] && overrides="--overrides $env.overrides.txt"
  # shellcheck disable=SC2086 # $overrides is two words or none
  ( cd "$dir" && uv pip compile --quiet "$env.in" \
      --generate-hashes --no-header --no-annotate --no-build \
      --python-version 3.12 --python-platform aarch64-apple-darwin \
      $overrides "$@" -o "$env.lock.txt" )
  echo "$env: $(grep -cE '^[A-Za-z0-9./]' "$dir/$env.lock.txt") packages"
}

lock "$HERE" image --exclude-newer "$LOCKED_BEFORE"
lock "$HERE" image-qwen21 --exclude-newer "$LOCKED_BEFORE"
lock "$HERE" image-qwen21-turbo --exclude-newer "$LOCKED_BEFORE"
lock "$HERE" audio --exclude-newer "$LOCKED_BEFORE"
lock "$HERE" audio-kokoro --exclude-newer "$LOCKED_BEFORE"
# The design env keeps the instant its resolution was measured at (worker-command
# MLX_VLM_RESOLVED_BEFORE, python/mlx-vlm-ming/README.md).
lock "$HERE" design --exclude-newer 2026-09-24T00:00:00Z
lock "$PREBUILT" mflux --exclude-newer "$LOCKED_BEFORE"

# The 3D sidecar runs under `uv run --with-requirements` (gen3d-engine sidecar.ts),
# which installs a requirement whose --hash is wrong (tested 2026-11-27): its lock
# pins every package exactly and carries no hashes rather than pretend to check them.
SIDECAR="$HERE/../../../gen3d-engine/python"
( cd "$SIDECAR" && uv pip compile --quiet sidecar.in --no-header --no-annotate --no-build \
    --python-version 3.12 --python-platform aarch64-apple-darwin \
    --exclude-newer "$LOCKED_BEFORE" -o sidecar.lock.txt )
echo "sidecar: $(grep -cE '^[A-Za-z0-9]' "$SIDECAR/sidecar.lock.txt") packages"
