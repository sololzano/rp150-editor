# RP150 Editor developer notes

A Tauri 2 desktop editor that follows the supplied RP150 Editor design. Connect and power on the RP150, then close gdigi or any other editor using its MIDI port.

From the project root:

```sh
cargo run --manifest-path desktop/Cargo.toml
```

On Linux, the build uses Rust and Tauri’s development dependencies, including GTK 3 and WebKitGTK 4.1. The Rust service opens the ALSA RawMIDI device directly, so the ALSA development headers aren’t needed. On macOS, it needs Rust and Apple’s command line tools, and the service uses CoreMIDI. Neither needs Node or a frontend dev server.

The platform code is in `src/transport`: `linux.rs` and `macos.rs` each open the port, send bytes and receive bytes. The protocol above it is shared.

## Release build

```sh
desktop/scripts/build-release.sh
```

The script runs the tests, builds an optimised binary with the interface embedded, and writes `desktop/dist/rp150-editor-<version>-linux-<arch>.tar.gz` with the editor, the probe (as `rp150-probe`), the icon, this README, `LICENSE` and `NOTICE.md`, plus `rp150-editor-<version>-source.tar.gz` made from the committed source, which GPLv3 requires you to offer with the binaries if you share them. Add `--install` to also install both binaries to `~/.local/bin` with an app-menu entry and the license files under `~/.local/share/doc/rp150-editor`, or `--skip-tests` to skip the tests. On Linux, the target machine needs the WebKitGTK 4.1 and GTK 3 runtime libraries.

On macOS the archive is named `…-macos-<arch>` and holds `RP150 Editor.app` in place of the bare binary and icon. `--install` copies the app to `~/Applications` and leaves the probe in the archive. The app is ad-hoc signed, which is enough for the Mac that built it; sharing it would need an Apple Developer ID and notarization.

## Working controls

- Search the 50 user presets and 50 factory presets by name or number. Select a slot to load it into the pedal’s edit buffer. Loading another preset asks before discarding live edits. The arrow keys move through the list, and Enter loads the focused preset or the first search result.
- The preset list is resizable: drag its edge, or focus the edge and use the arrow keys. Double-click the edge to reset its width. Drag it far left, use the panel’s collapse button, the header menu button or Ctrl+B to collapse it to a rail. The width and collapsed state are remembered.
- The signal chain shows all eleven RP150 blocks with their current models. Click a block to edit it and use its switch, or Space, to turn it on or off.
- Change the model of any block and adjust every setting gdigi knows for the RP150. Drag a dial, scroll it, or use the arrow keys (Shift for steps of 10, Page Up and Page Down for a tenth of the range). Settings with named values use a list. The preset column adjusts preset level and the volumes before and after the effects, and shows the expression pedal assignment.
- Edits go to the pedal’s edit buffer and are read back. A footswitch change during an edit cancels that edit rather than applying it to the new preset.
- Revert reloads the stored preset. Store (Ctrl+S) saves a user preset in place; a factory preset asks for a user slot. Rename… and the + button store under a new name of up to 8 characters.
- Read all from pedal re-reads both banks and the current preset.
- Closing with unsaved changes lets you save to a user slot, close without saving, or cancel. Closing without saving leaves the live edits in the pedal’s temporary edit buffer.
- Switch between the design’s dark and light themes.
- The ⓘ button shows the version, copyright, license and gdigi credits.

- The tuner bar sets the pedal’s tuning reference (A = 427 to 453 Hz, or the A♭, G and G♭ dropped tunings). **Tune on pedal** (Ctrl+T) pauses the editor so the pedal’s own tuner and bypass work, and **Resume editing** reconnects and re-reads everything.

The RP150 does not let a computer see or control its drum machine: drum changes send nothing over USB, and no drum parameter answers a read. So the design’s drum controls are not shown. The pedal also has no tuner readout for the computer, so the design’s note and cents needle are not shown either.

While the editor is connected, the pedal is in editor mode, which reports knob and preset changes instantly but disables the pedal’s bypass and tuner. Any request from the computer also ends them, which is why tuning needs the pause.

Preset backup and changing the expression pedal assignment are later work, so the design’s Back up presets button is not shown.

## Effect catalog

`ui/rp150-effects.js` (models, settings, ranges and display formats) and `src/catalog.rs` (the ranges the device worker enforces on every write) are generated from gdigi’s RP150 tables:

```sh
cd desktop
python3 tools/gen-effects.py ../gdigi
```

The generator needs gcc, pkg-config and the GLib, GTK 3 and libxml2 headers that gdigi builds against. The generated tables carry gdigi's RP150 parameter IDs, ranges and labels.

## Verification

```sh
cargo test --manifest-path desktop/Cargo.toml
cargo run --manifest-path desktop/Cargo.toml --no-default-features --bin probe
```

The interface has its own checks, which drive it in Chromium against a simulated pedal. They need Node.js 20 or later, but the app itself does not:

```sh
cd desktop/ui-tests
npm ci
npx playwright install chromium
npm test
```

To run them in WebKit, the engine family the app uses, run `npx playwright install webkit` once, then `npx playwright test --browser=webkit`.

`npm run demo` serves the same simulated pedal at <http://localhost:4151>, for trying the interface in a browser without hardware. `ui-tests/simulated-pedal.js` mirrors the Tauri commands in `src/main.rs`, so update it when they change. It stands in for the Rust service, so it does not test the protocol or a real RP150.

The probe identifies the RP150 and reads both banks and the active preset. Add `--names` to list the preset names, `--params` to list the active preset’s raw parameters, `--globals` for the pedal-wide settings, or `--watch` for a 20-second notification check while using the footswitches. For protocol exploration, `--sniff [seconds]` logs everything the pedal sends and `--scan <position> <first id> <last id>` asks for each parameter in a range; both only read. Close the desktop editor before running the probe. The probe and editor share the same Rust protocol implementation.

## License

Copyright (C) 2026 sololzano. This program is free software, licensed under the GNU General Public License, version 3 only (`GPL-3.0-only`); see [`LICENSE`](../LICENSE). It comes with no warranty.

It is based on [gdigi](https://github.com/desowin/gdigi), Copyright (C) 2009 Tomasz Moń and the gdigi contributors, also licensed under GPLv3. [`NOTICE.md`](../NOTICE.md) lists what was taken from gdigi, its contributors, and third-party notices.
