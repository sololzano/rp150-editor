// RP150 Editor — Copyright (C) 2026 sololzano
// SPDX-License-Identifier: GPL-3.0-only

//! Moves raw MIDI bytes to and from the pedal. Each platform supplies a
//! `Transport` with the same `open`, `send` and `receive`.

use std::io;

#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "macos")]
pub use macos::Transport;

#[cfg(not(target_os = "macos"))]
mod linux;
#[cfg(not(target_os = "macos"))]
pub use linux::Transport;

const NOT_FOUND: &str = "Connect and power on your DigiTech RP150";

fn disconnected() -> io::Error {
    io::Error::new(io::ErrorKind::NotConnected, "RP150 disconnected")
}
