#!/usr/bin/env bash
# Build the bobble-vm helper and sign it with the virtualization entitlement.
#
#   bash packages/vm/scripts/build-signed.sh [--no-build]
#
# A process that creates a VZVirtualMachine must carry
# `com.apple.security.virtualization`; `swift build` leaves an ad-hoc binary
# without it, and the VM then fails to start. Signed with the repo's stable
# local identity when it is there (scripts/signing-identity.sh, as pi-mac),
# else ad hoc — the entitlement is what the framework checks. Only ever signs
# this checkout's build output.
set -euo pipefail

PKG="$(cd "$(dirname "$0")/.." && pwd)"
REPO="$(cd "$PKG/../.." && pwd)"
BIN="$PKG/swift/.build/release/bobble-vm"
ENT="$PKG/vm.entitlements"
KEYCHAIN="$HOME/Library/Keychains/bobble-signing.keychain-db"

if [ "${1:-}" != "--no-build" ]; then
  swift build -c release --package-path "$PKG/swift" >&2
fi
[ -x "$BIN" ] || { echo "build-signed: no helper at $BIN" >&2; exit 1; }

ID="$(bash "$REPO/scripts/signing-identity.sh" 2>/dev/null || true)"
if [ -n "$ID" ] && [ -f "$KEYCHAIN" ]; then
  codesign --force --keychain "$KEYCHAIN" --sign "$ID" --identifier bobble-vm \
    --entitlements "$ENT" --options runtime "$BIN"
else
  codesign --force --sign - --identifier bobble-vm --entitlements "$ENT" "$BIN"
fi
codesign -d --entitlements - "$BIN" 2>/dev/null | grep -q "com.apple.security.virtualization" \
  || { echo "build-signed: the virtualization entitlement is missing" >&2; exit 1; }
echo "signed $BIN"
