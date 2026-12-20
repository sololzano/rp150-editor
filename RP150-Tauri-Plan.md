# DigiTech RP150 desktop editor plan

A Linux-first Tauri 2 app is feasible for the RP150. Use a TypeScript interface for the preset browser and effect editor, with a Rust service that owns the pedal connection. Prove that the app can follow the pedal’s footswitches before implementing the visual design. [Tauri commands](https://v2.tauri.app/develop/calling-rust/) · [Tauri channels](https://v2.tauri.app/develop/calling-frontend/#channels)

## What the current editor confirms

The RP150 already responds to DigiTech SysEx over ALSA. The local gdigi build read both preset banks and the current edit buffer. You also confirmed that changing presets on the pedal updates gdigi. In the source, a notification that a preset moved into the edit buffer triggers a fresh read of that buffer. That read returns the active parameter values, including live edits. Reproduce this behavior in the Rust service and publish the refreshed state to the UI. [gdigi protocol and notification handling](https://github.com/desowin/gdigi/blob/1c2c89f/gdigi.c#L393) · [Editor refresh](https://github.com/desowin/gdigi/blob/1c2c89f/gui.c#L407)

The local machine already has WebKitGTK 4.1, GTK 3, Node and a Rust toolchain. The ALSA runtime is available, but `libasound2-dev` is missing from the system package set. The gdigi build used a locally extracted copy, so make ALSA headers and pkg-config discovery part of the build setup. The earlier startup also logged one rejected request while still loading presets and global settings. Identify the rejected command during the protocol test and give optional requests bounded timeouts. [Tauri Linux prerequisites](https://v2.tauri.app/start/prerequisites/#linux)

## Architecture

- **Rust device service.** Start with `midir` over ALSA and verify it receives complete, multi-message preset dumps and unsolicited notifications on this pedal. Direct ALSA RawMIDI is a proven fallback on this machine. Identify the pedal by its DigiTech reply so it can be rediscovered after reconnecting, even if the ALSA port number changes. [midir ALSA implementation](https://docs.rs/midir/latest/src/midir/backend/alsa/mod.rs.html)

- **Protocol and state.** Use one device worker to serialize requests, handle asynchronous notifications and assemble a full snapshot before publishing it. Each snapshot carries connection state, active bank and slot when known, preset name, effect values and a revision. A newer preset supersedes pending edits against the old revision. UI refreshes never send MIDI back. Re-read the pedal after reconnecting and drop stale queued writes. [gdigi preset reader](https://github.com/desowin/gdigi/blob/1c2c89f/gdigi.c#L1208)

- **Tauri interface.** Expose typed commands for connecting, reading state, loading a preset and editing a parameter. Use an ordered Tauri channel to send connection and preset updates to the webview. Give the TypeScript views the same interface against a simulated device so the design can be implemented and tested away from the pedal. [Tauri commands](https://v2.tauri.app/develop/calling-rust/) · [Tauri channels](https://v2.tauri.app/develop/calling-frontend/#channels)

## Implementation sequence

1. **Prove the transport on hardware.** With gdigi closed, build a small Rust probe that identifies the RP150, reads both preset banks and decodes the current edit buffer. Verify that a footswitch change generates the expected notification and a complete new snapshot. Capture example replies for automated tests, including a normal preset dump, a rejected request and an interrupted dump.

2. **Build the read-only editor.** In a minimal Tauri shell, show connection state, searchable User and Factory banks, the active preset, and each effect’s current model and parameters. Test repeated footswitch changes, including quick successive changes and presets with duplicate names. Key selections by bank and slot where available. Unplug and replug the pedal and verify that the UI recovers without restarting.

3. **Add reversible controls.** Load a preset from the app, then edit one supported parameter in the pedal’s temporary edit buffer. Read back the result before expanding editing to other effects. Test a footswitch change during an edit, rejected values and unplugging mid-request. Keep persistent writes as an explicit Save action in a later milestone, exercised against a backed-up user slot. [gdigi preset load and store](https://github.com/desowin/gdigi/blob/1c2c89f/gdigi.c#L1029)

4. **Apply the supplied design and package for Linux.** Once the design arrives, map its screens and controls to the preset and effect models. Include connected, disconnected, loading, and unsaved-edit states in the design pass. Validate the packaged app with the real RP150 and check keyboard navigation and parameter controls in WebKitGTK.

## Scope and decisions

Start with the RP150 on this Linux machine. Preset backup/import, other DigiTech models, other operating systems, and USB audio controls can follow the first hardware-verified editor. Before distributing a build, decide whether to reuse gdigi code or effect tables. Its source is GPLv3, so plan for the applicable distribution obligations if incorporating that material. [gdigi license](https://github.com/desowin/gdigi/blob/1c2c89f/COPYING)
