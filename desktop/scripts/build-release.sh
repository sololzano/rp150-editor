#!/usr/bin/env bash
# RP150 Editor — Copyright (C) 2026 sololzano
# SPDX-License-Identifier: GPL-3.0-only
#
# Builds a release of the RP150 Editor into desktop/dist.
#
#   scripts/build-release.sh            test, build and package
#   scripts/build-release.sh --install  also install for this user (~/.local)
#   scripts/build-release.sh --skip-tests
#
# The result is a single binary with the interface embedded, plus a tarball.
# It needs WebKitGTK 4.1 and GTK 3 at runtime, as the development build does.
set -euo pipefail

install=false
tests=true
for arg in "$@"; do
  case "$arg" in
    --install) install=true ;;
    --skip-tests) tests=false ;;
    -h|--help) sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unknown option: $arg" >&2; exit 2 ;;
  esac
done

desktop="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$desktop"

version="$(sed -n 's/^version = "\(.*\)"/\1/p' Cargo.toml | head -n1)"
arch="$(uname -m)"
name="rp150-editor-${version}-linux-${arch}"
dist="$desktop/dist"
stage="$dist/$name"

if $tests; then
  echo "==> Running tests"
  cargo test --locked
fi

echo "==> Building release binaries (version $version)"
cargo build --release --locked --features custom-protocol --bins

echo "==> Packaging $name"
rm -rf "$stage" "$dist/$name.tar.gz"
mkdir -p "$stage"
install -m 755 target/release/rp150-editor "$stage/rp150-editor"
install -m 755 target/release/probe "$stage/rp150-probe"
install -m 644 icons/icon.png "$stage/rp150-editor.png"
install -m 644 README.md "$stage/README.md"
install -m 644 ../LICENSE "$stage/LICENSE"
install -m 644 ../NOTICE.md "$stage/NOTICE.md"
tar -C "$dist" -czf "$dist/$name.tar.gz" "$name"

# GPLv3 section 6: whoever receives the binaries must be able to get the matching source.
source_name="rp150-editor-${version}-source"
rm -f "$dist/$source_name.tar.gz"
git -C "$desktop/.." archive --format=tar.gz --prefix="$source_name/" -o "$dist/$source_name.tar.gz" HEAD
if [ -n "$(git -C "$desktop/.." status --porcelain)" ]; then
  echo "warning: uncommitted changes are in the binaries but not in $source_name.tar.gz; commit and rebuild before sharing" >&2
fi

if $install; then
  bin_dir="${XDG_BIN_HOME:-$HOME/.local/bin}"
  data_dir="${XDG_DATA_HOME:-$HOME/.local/share}"
  echo "==> Installing to $bin_dir"
  install -Dm 755 "$stage/rp150-editor" "$bin_dir/rp150-editor"
  install -Dm 755 "$stage/rp150-probe" "$bin_dir/rp150-probe"
  install -Dm 644 "$stage/rp150-editor.png" "$data_dir/icons/hicolor/128x128/apps/rp150-editor.png"
  install -Dm 644 "$stage/LICENSE" "$data_dir/doc/rp150-editor/LICENSE"
  install -Dm 644 "$stage/NOTICE.md" "$data_dir/doc/rp150-editor/NOTICE.md"
  install -Dm 644 /dev/stdin "$data_dir/applications/rp150-editor.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=RP150 Editor
Comment=Edit presets on a DigiTech RP150
Exec=$bin_dir/rp150-editor
Icon=rp150-editor
Terminal=false
Categories=AudioVideo;Audio;Music;
EOF
  command -v update-desktop-database >/dev/null && update-desktop-database "$data_dir/applications" || true
fi

echo
echo "Binary:  $stage/rp150-editor"
echo "Archive: $dist/$name.tar.gz"
echo "Source:  $dist/$source_name.tar.gz"
$install && echo "Installed: launch “RP150 Editor” from the app menu or run rp150-editor"
exit 0
