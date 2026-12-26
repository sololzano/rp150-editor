// RP150 Editor — Copyright (C) 2026 sololzano
// SPDX-License-Identifier: GPL-3.0-only

//! The pedal's MIDI port through CoreMIDI.

use core_foundation::runloop::{kCFRunLoopDefaultMode, CFRunLoop};
use coremidi::{Client, Destination, Destinations, InputPort, OutputPort, PacketBuffer};
use coremidi::{Object, Properties, Source, Sources};
use std::cell::OnceCell;
use std::io;
use std::sync::mpsc::{self, Receiver, RecvTimeoutError};
use std::time::Duration;

thread_local! {
    /// CoreMIDI reports hot-plugging to the run loop of the thread that made the
    /// client, so keep one client for the life of the thread that uses the pedal.
    static CLIENT: OnceCell<Client> = const { OnceCell::new() };
}

fn failed(status: i32) -> io::Error {
    io::Error::other(format!("macOS could not open the RP150 MIDI port (error {status})"))
}

/// Lets CoreMIDI update its list of devices. Nothing else runs this thread's run loop.
fn update_devices() {
    // The constant is a CFString that lives as long as the process.
    let mode = unsafe { kCFRunLoopDefaultMode };
    CFRunLoop::run_in_mode(mode, Duration::ZERO, false);
}

fn is_online(object: &Object) -> bool {
    // The property is missing once the device has gone.
    matches!(object.get_property(&Properties::offline()), Ok(false))
}

fn is_pedal(object: &Object) -> bool {
    object.display_name().is_some_and(|name| name.contains("RP150")) && is_online(object)
}

pub struct Transport {
    source: Source,
    destination: Destination,
    output: OutputPort,
    /// Keeps the input callback connected.
    _input: InputPort,
    received: Receiver<Vec<u8>>,
}

impl Transport {
    pub fn open() -> io::Result<Self> {
        CLIENT.with(|cell| {
            if cell.get().is_none() {
                let client = Client::new_with_notifications("RP150 Editor", |_: &_| {}).map_err(failed)?;
                let _ = cell.set(client);
            }
            Self::connect(cell.get().expect("the client was just created"))
        })
    }

    fn connect(client: &Client) -> io::Result<Self> {
        update_devices();
        let not_found = || io::Error::new(io::ErrorKind::NotFound, super::NOT_FOUND);
        let source = Sources.into_iter().find(|source| is_pedal(source)).ok_or_else(not_found)?;
        let destination = Destinations
            .into_iter()
            .find(|destination| is_pedal(destination))
            .ok_or_else(not_found)?;
        let (sender, received) = mpsc::channel();
        let input = client
            .input_port("RP150 in", move |packets| {
                // CoreMIDI splits long messages over packets; the protocol's receiver joins them.
                for packet in packets.iter() {
                    let _ = sender.send(packet.data().to_vec());
                }
            })
            .map_err(failed)?;
        let output = client.output_port("RP150 out").map_err(failed)?;
        input.connect_source(&source).map_err(failed)?;
        Ok(Self { source, destination, output, _input: input, received })
    }

    pub fn send(&mut self, frame: &[u8]) -> io::Result<()> {
        self.output
            .send(&self.destination, &PacketBuffer::new(0, frame))
            .map_err(|_| super::disconnected())
    }

    /// Waits up to `timeout` for input and hands any bytes to `push`.
    pub fn receive(&mut self, timeout: Duration, mut push: impl FnMut(&[u8])) -> io::Result<()> {
        match self.received.recv_timeout(timeout) {
            Ok(bytes) => push(&bytes),
            Err(RecvTimeoutError::Timeout) => {
                update_devices();
                if !is_online(&self.source) {
                    return Err(super::disconnected());
                }
            }
            Err(RecvTimeoutError::Disconnected) => return Err(super::disconnected()),
        }
        for bytes in self.received.try_iter() {
            push(&bytes);
        }
        Ok(())
    }
}
