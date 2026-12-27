// RP150 Editor — Copyright (C) 2026 sololzano
// SPDX-License-Identifier: GPL-3.0-only

//! The pedal's MIDI port through Linux's ALSA RawMIDI device.

use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Write};
use std::os::fd::AsRawFd;
use std::os::unix::fs::OpenOptionsExt;
use std::path::PathBuf;
use std::time::Duration;

fn midi_path() -> io::Result<PathBuf> {
    let card = fs::read_link("/proc/asound/RP150")
        .map_err(|error| io::Error::new(error.kind(), super::NOT_FOUND))?;
    let number = card
        .to_str()
        .and_then(|card| card.strip_prefix("card"))
        .and_then(|number| number.parse::<u32>().ok())
        .ok_or_else(crate::malformed)?;
    Ok(PathBuf::from(format!("/dev/snd/midiC{number}D0")))
}

pub struct Transport {
    midi: File,
}

impl Transport {
    pub fn open() -> io::Result<Self> {
        let midi = OpenOptions::new()
            .read(true)
            .write(true)
            .custom_flags(libc::O_NONBLOCK)
            .open(midi_path()?)?;
        Ok(Self { midi })
    }

    pub fn send(&mut self, frame: &[u8]) -> io::Result<()> {
        self.midi.write_all(frame)
    }

    /// Waits up to `timeout` for input and hands any bytes to `push`.
    pub fn receive(&mut self, timeout: Duration, mut push: impl FnMut(&[u8])) -> io::Result<()> {
        let mut fd = libc::pollfd {
            fd: self.midi.as_raw_fd(),
            events: libc::POLLIN,
            revents: 0,
        };
        // poll borrows one initialized descriptor. The File owns it throughout the call.
        let ready = unsafe { libc::poll(&mut fd, 1, timeout.as_millis() as i32) };
        if ready < 0 {
            let error = io::Error::last_os_error();
            return if error.kind() == io::ErrorKind::Interrupted {
                Ok(())
            } else {
                Err(error)
            };
        }
        if fd.revents & (libc::POLLERR | libc::POLLHUP | libc::POLLNVAL) != 0 {
            return Err(super::disconnected());
        }
        if fd.revents & libc::POLLIN != 0 {
            let mut bytes = [0; 4096];
            match self.midi.read(&mut bytes) {
                Ok(0) => return Err(super::disconnected()),
                Ok(count) => push(&bytes[..count]),
                Err(error) if error.kind() == io::ErrorKind::WouldBlock => {}
                Err(error) => return Err(error),
            }
        }
        Ok(())
    }
}
