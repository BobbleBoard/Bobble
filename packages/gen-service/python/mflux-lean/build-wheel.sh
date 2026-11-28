#!/bin/sh
# Build a lean mflux wheel for the image module: PyPI's mflux release — the one each
# model was measured on — made lean by lean.py (no torch, opencv, matplotlib or twine;
# Pillow below 13 where the release imports Pillow's private PIL._typing), as a wheel
# the app ships in ../wheels/ and installs from its hashed lock (../locks/). The source
# is the release's own sdist, checked against the sha256 PyPI publishes for it.
#
#   sh packages/gen-service/python/mflux-lean/build-wheel.sh 0.18.0   # image (klein, Z-Image, 2512, schnell)
#   sh packages/gen-service/python/mflux-lean/build-wheel.sh 0.24.0   # image-qwen21 (Qwen-Image 2.1)
#   sh packages/gen-service/python/mflux-lean/build-wheel.sh 0.23.0   # (Turbo's env until 2026-11-28)
#
# Needs `uv`, python3 and the network (the sdist, its build backend). Reproducible: the
# same sdist and lean.py give the same wheel contents. Re-lock after a rebuild
# (../locks/lock.sh): the lock carries the wheel's hash.
set -eu
VERSION_UPSTREAM=${1:-0.18.0}
case "$VERSION_UPSTREAM" in
  0.18.0)
    SDIST_URL='https://files.pythonhosted.org/packages/a1/a8/a1b1580daa3a7b2b1c0cd8f316be6873f5508e37218c92cb678e0cd2f593/mflux-0.18.0.tar.gz'
    SDIST_SHA256='55af58c4ee3ad76366f3aad3a1517e463b31f9133903e3909c5d3cc97e20103d' ;;
  0.23.0)
    SDIST_URL='https://files.pythonhosted.org/packages/84/a1/fd8fee0d4d64dd2de448b28fdc9d26feada981c3ac4eee2ac8bfb54b0c8c/mflux-0.23.0.tar.gz'
    SDIST_SHA256='cefddbcb7d98fab4f4ddc1e2b706d8f616547f32c9829fdc065c3edd3db86b9a' ;;
  0.24.0)
    SDIST_URL='https://files.pythonhosted.org/packages/a9/2e/73cb280107503c36e3b654e47aaa8c2491cbb8b78e067f17d84d10488a47/mflux-0.24.0.tar.gz'
    SDIST_SHA256='febb16b91a7f0aa2eb5f0d715d320ebed4d0c12f2a7eba9ad724d5180aede671' ;;
  *)
    echo "no sdist recorded for mflux $VERSION_UPSTREAM" >&2
    exit 2 ;;
esac
VERSION="$VERSION_UPSTREAM+bobble.lean"
HERE=$(cd "$(dirname "$0")" && pwd)
OUT="$HERE/../wheels"
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

echo "fetching mflux $VERSION_UPSTREAM (sdist)…"
curl -fsSL "$SDIST_URL" -o "$WORK/src.tgz"
echo "$SDIST_SHA256  $WORK/src.tgz" | shasum -a 256 -c -
tar -xzf "$WORK/src.tgz" -C "$WORK"
SRC="$WORK/mflux-$VERSION_UPSTREAM"
python3 -I "$HERE/lean.py" "$SRC"
# The version is what `uv` prints and what a saved model records (mflux_version).
sed -i '' "s/^version = \"$VERSION_UPSTREAM\"$/version = \"$VERSION\"/" "$SRC/pyproject.toml"
grep -q "^version = \"$VERSION\"" "$SRC/pyproject.toml"
( cd "$SRC" && uv build --wheel --out-dir "$WORK/dist" )
cp "$WORK"/dist/mflux-*.whl "$OUT/"
ls -la "$OUT"/mflux-*.whl
