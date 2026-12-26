# RP150 Editor

A Linux and macOS desktop editor for the **DigiTech RP150** guitar multi-effects pedal. Browse the pedal's presets, change any block in the signal chain and store the result, all over USB and live as you play.

![RP150 Editor showing the preset library, signal chain and delay settings](docs/screenshots/editor-dark.png)

The RP150 packs eleven effect blocks behind a few knobs and a tiny display. This editor puts the whole preset on one screen. It stays in step with the pedal, so a footswitch or knob change shows up in the editor straight away.

It is built with [Tauri 2](https://v2.tauri.app/): a Rust service talks to the pedal, and the interface is plain HTML, CSS and JavaScript. The effect tables and DigiTech protocol come from [gdigi](https://github.com/desowin/gdigi).

## Features

- **Preset library.** Search and load the 50 user and 50 factory presets.
- **Full signal chain.** See all eleven blocks, switch them on or off, and pick the amp, cabinet or effect model.
- **Live editing.** Adjust settings with dials, each with a short explanation where one is available. Changes play on the pedal immediately.
- **Safe storing.** Edits stay temporary until you store them. The editor asks before discarding changes, and won't store if the pedal has moved to another preset.
- **Tuner hand-off.** Pause the editor to use the pedal's own tuner, and set the tuning reference.
- **Dark and light themes**, keyboard control, and a layout that adapts to small windows.

## Screenshots

| Light theme | Storing a factory preset to a user slot |
| --- | --- |
| ![EQ settings in the light theme](docs/screenshots/editor-light.png) | ![Dialog for choosing a name and user slot](docs/screenshots/store-dialog.png) |

<details>
<summary>Small window with the preset list collapsed</summary>

![The signal chain stacked vertically in a narrow window](docs/screenshots/compact.png)

</details>

The screenshots use a simulated pedal, so the preset names and values are examples.

## Getting started

### Requirements

- Linux, or a Mac with macOS 13 or later, and a DigiTech RP150 connected by USB. Only the RP150 is supported.
- A current stable [Rust toolchain](https://rustup.rs/).
- On a Mac, Apple's command line tools (`xcode-select --install`). The pedal needs no driver.
- On Linux, GTK 3 and WebKitGTK 4.1 development packages. On Debian or Ubuntu:

  ```sh
  sudo apt install build-essential pkg-config libgtk-3-dev libwebkit2gtk-4.1-dev
  ```

You don't need Node.js or the ALSA headers to build or run the app.

### Run it

Connect and power on the pedal, and close gdigi or anything else using its MIDI port. Then:

```sh
git clone https://github.com/sololzano/rp150-editor.git
cd rp150-editor
cargo run --manifest-path desktop/Cargo.toml
```

### Install it

```sh
desktop/scripts/build-release.sh --install
```

This tests and builds an optimised version, then installs it. On Linux it goes to `~/.local/bin` with an app-menu entry; on a Mac, `RP150 Editor.app` goes to `~/Applications`. Leave out `--install` to only create the release archive in `desktop/dist`.

The Mac app is signed for local use only, so build it on the Mac that will run it. macOS blocks copies downloaded from elsewhere.

## Using the editor

1. **Choose a preset** in the list on the left. Numbers match the pedal: 01–50 are user presets, and 51–00 are read-only factory presets.
2. **Click a block** in the signal chain to open its settings. Use its switch to turn it on or off.
3. **Pick a model and turn the dials.** Drag, scroll or use the arrow keys.
4. **Store or revert.** *Store* saves to the current user slot, or asks for one if you started from a factory preset. *Revert* goes back to the stored version.
5. **Tune** with *Tune on pedal*, then hold both footswitches. Choose *Resume editing* when you're done. The pedal's tuner and bypass don't work while the editor is connected, which is why it has to pause.

### Keyboard shortcuts

On a Mac, use `⌘` instead of `Ctrl`. `⌘Q` asks about unsaved changes before quitting.

| Keys | Action |
| --- | --- |
| `Ctrl+S` | Store the preset |
| `Ctrl+T` | Pause for the pedal's tuner, or resume |
| `Ctrl+B` | Show or hide the preset list |
| `Ctrl+F` | Search presets |
| `↑` `↓` in the preset list | Move between presets; `Enter` loads one |
| `Space` | Turn the selected block on or off |
| `↑` `↓` on a dial | Change by 1, or by 10 with `Shift` |
| `Page Up` `Page Down` on a dial | Change in bigger steps |
| `Home` `End` on a dial | Go to the minimum or maximum |

## Troubleshooting

| Message | What to do |
| --- | --- |
| *The MIDI port is busy* | Close gdigi or any other editor. The app reconnects by itself. |
| The Mac app doesn't find the pedal | Check that *DigiTech RP150* appears in Audio MIDI Setup, under *Window → Show MIDI Studio*. If not, reconnect the cable or try another USB port. |
| *Linux denied access to the RP150 MIDI port* | Your user can't open the sound device. On many distributions, adding yourself to the `audio` group and logging in again fixes it. |
| *The pedal changed. Review the current preset…* | The preset changed on the pedal while you were working. Nothing was overwritten; check what's loaded and try again. |

## Limitations

- The pedal's drum machine and tuner readout aren't available over USB, so the editor can't show them.
- The expression pedal assignment is shown but can't be changed yet.
- Preset backup isn't available yet.
- macOS lets several apps use the pedal at once and doesn't report a busy port. Close other editors first, or their messages can get mixed up.
- On a Mac, quitting from the Dock or logging out doesn't ask about unsaved changes. They stay in the pedal's temporary buffer until you load another preset or turn it off.

## Project layout

| Path | Contents |
| --- | --- |
| [`desktop/ui`](desktop/ui) | The interface |
| [`desktop/src`](desktop/src) | The pedal protocol, device service and `probe` diagnostic tool |
| [`desktop/ui-tests`](desktop/ui-tests) | Interface checks and the simulated pedal |
| [`desktop/tools`](desktop/tools) | Generator for the effect tables |
| [`desktop/README.md`](desktop/README.md) | Developer notes: controls in detail, releases, catalog generation and the probe |
| [`RP150-Tauri-Plan.md`](RP150-Tauri-Plan.md) | The original design and architecture plan |

Run the Rust tests with `cargo test --manifest-path desktop/Cargo.toml`. The interface has browser checks too, and you can try it without a pedal (Node.js 20 or later):

```sh
cd desktop/ui-tests
npm ci
npm run demo                      # simulated pedal at http://localhost:4151
npx playwright install chromium   # once, for the checks
npm test
```

## License

Copyright © 2026 sololzano. Licensed under the [GNU General Public License, version 3 only](LICENSE), with no warranty.

Based on gdigi, Copyright © 2009 Tomasz Moń and the gdigi contributors. See [`NOTICE.md`](NOTICE.md) for full credits. DigiTech and RP150 are trademarks of their respective owner; this project is not affiliated with DigiTech.
