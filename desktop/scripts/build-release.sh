#!/usr/bin/env bash
# RP150 Editor — Copyright (C) 2026 sololzano
# SPDX-License-Identifier: GPL-3.0-only
#
# Builds a release of the RP150 Editor into desktop/dist.
#
#   scripts/build-release.sh            test, build and package
#   scripts/build-release.sh --install  also install for this user
#                                       (Linux: ~/.local, macOS: ~/Applications)
#   scripts/build-release.sh --skip-tests
#
# The result is a single binary with the interface embedded, plus a tarball.
# On Linux it needs WebKitGTK 4.1 and GTK 3 at runtime, as the development build does.
# On macOS the binary goes into "RP150 Editor.app", signed only for local use.
set -euo pipefail

install=false
tests=true
for arg in "$@"; do
  case "$arg" in
    --install) install=true ;;
    --skip-tests) tests=false ;;
    -h|--help) sed -n '5,10p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unknown option: $arg" >&2; exit 2 ;;
  esac
done

desktop="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$desktop"

version="$(sed -n 's/^version = "\(.*\)"/\1/p' Cargo.toml | head -n1)"
arch="$(uname -m)"
case "$(uname -s)" in
  Darwin) os=macos ;;
  *) os=linux ;;
esac
name="rp150-editor-${version}-${os}-${arch}"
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
built="${CARGO_TARGET_DIR:-target}/release"
install -m 755 "$built/probe" "$stage/rp150-probe"
if [ "$os" = macos ]; then
  app="$stage/RP150 Editor.app"
  mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
  install -m 755 "$built/rp150-editor" "$app/Contents/MacOS/rp150-editor"
  install -m 644 icons/icon.icns ../LICENSE ../NOTICE.md "$app/Contents/Resources/"
  cat > "$app/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>RP150 Editor</string>
  <key>CFBundleDisplayName</key><string>RP150 Editor</string>
  <key>CFBundleIdentifier</key><string>local.rp150.editor</string>
  <key>CFBundleExecutable</key><string>rp150-editor</string>
  <key>CFBundleIconFile</key><string>icon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$version</string>
  <key>CFBundleVersion</key><string>$version</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.music</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSHumanReadableCopyright</key><string>Copyright © 2026 sololzano. GPL-3.0-only.</string>
</dict>
</plist>
EOF
  plutil -lint -s "$app/Contents/Info.plist"
  codesign --force --sign - "$app"
  codesign --verify --strict "$app"
  binary="$app"
else
  install -m 755 "$built/rp150-editor" "$stage/rp150-editor"
  install -m 644 icons/icon.png "$stage/rp150-editor.png"
  binary="$stage/rp150-editor"
fi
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

if $install && [ "$os" = macos ]; then
  if pgrep -x rp150-editor >/dev/null; then
    echo "Quit RP150 Editor, then run this again to install it." >&2
    exit 1
  fi
  installed="$HOME/Applications/RP150 Editor.app"
  echo "==> Installing to $installed"
  mkdir -p "$HOME/Applications"
  rm -rf "$installed"
  ditto "$app" "$installed"
elif $install; then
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
echo "Binary:  $binary"
echo "Archive: $dist/$name.tar.gz"
echo "Source:  $dist/$source_name.tar.gz"
if $install && [ "$os" = macos ]; then
  echo "Installed: open “RP150 Editor” from Launchpad, Spotlight or ~/Applications"
elif $install; then
  echo "Installed: launch “RP150 Editor” from the app menu or run rp150-editor"
fi
exit 0
