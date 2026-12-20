// RP150 Editor — Copyright (C) 2026 sololzano
// The DigiTech protocol handling follows gdigi, Copyright (C) 2009 Tomasz Moń and the gdigi contributors.
// SPDX-License-Identifier: GPL-3.0-only

pub mod catalog;

use serde::Serialize;
use std::collections::VecDeque;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Write};
use std::os::fd::AsRawFd;
use std::os::unix::fs::OpenOptionsExt;
use std::path::PathBuf;
use std::time::{Duration, Instant};

const RP150: [u8; 3] = [0, 0x5e, 1];
const MANUFACTURER: [u8; 3] = [0, 0, 0x10];
const TIMEOUT: Duration = Duration::from_millis(800);
const EDIT_BUFFER: u8 = 4;
const ACK: u8 = 0x7e;
const NACK: u8 = 0x7f;
/// The longest preset name seen on the RP150's banks.
pub const NAME_LENGTH: usize = 8;

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
pub struct Slot {
    pub bank: u8,
    pub index: u8,
}

impl Slot {
    pub fn new(bank: u8, index: u8) -> Option<Self> {
        (bank <= 1 && index < 50).then_some(Self { bank, index })
    }
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
pub struct Parameter {
    pub id: u16,
    pub position: u8,
    pub value: u32,
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
pub struct Preset {
    pub slot: Option<Slot>,
    pub name: String,
    pub modified: bool,
    pub parameters: Vec<Parameter>,
}

#[derive(Clone, Debug, Serialize)]
pub struct Bank {
    pub bank: u8,
    pub names: Vec<String>,
}

struct Message {
    address: [u8; 3],
    command: u8,
    payload: Vec<u8>,
}

fn encode(address: [u8; 3], command: u8, bytes: &[u8]) -> Vec<u8> {
    let mut frame = vec![0xf0];
    frame.extend(MANUFACTURER);
    frame.extend(address);
    frame.push(command);
    for group in bytes.chunks(7) {
        let high_bits = group
            .iter()
            .enumerate()
            .fold(0, |flags, (i, byte)| flags | ((byte & 0x80) >> (i + 1)));
        frame.push(high_bits);
        frame.extend(group.iter().map(|byte| byte & 0x7f));
    }
    frame.push(frame[1..].iter().fold(0, |sum, byte| sum ^ byte));
    frame.push(0xf7);
    frame
}

/// Encodes a parameter value the way DigiTech's newer products expect: values
/// below 0x80 are sent as one byte; larger values are prefixed with 0x80 | length.
fn encode_value(value: u32) -> Vec<u8> {
    if value < 0x80 {
        return vec![value as u8];
    }
    let bytes = value.to_be_bytes();
    let skip = bytes.iter().take_while(|&&byte| byte == 0).count().min(3);
    let width = (4 - skip).max(2);
    let mut encoded = vec![0x80 | width as u8];
    encoded.extend_from_slice(&bytes[4 - width..]);
    encoded
}

fn decode(frame: &[u8]) -> Option<Message> {
    let [0xf0, 0, 0, 0x10, dev, family, product, command, rest @ .., 0xf7] = frame else {
        return None;
    };
    let (checksum, packed) = rest.split_last()?;
    if frame[1..8]
        .iter()
        .chain(packed)
        .fold(0, |sum, byte| sum ^ byte)
        != *checksum
    {
        return None;
    }
    let mut payload = Vec::new();
    for group in packed.chunks(8) {
        let (flags, bytes) = group.split_first()?;
        if bytes.is_empty() {
            return None;
        }
        payload.extend(
            bytes
                .iter()
                .enumerate()
                .map(|(i, byte)| byte | (((u16::from(*flags) << (i + 1)) & 0x80) as u8)),
        );
    }
    Some(Message {
        address: [*dev, *family, *product],
        command: *command,
        payload,
    })
}

#[derive(Default)]
struct Receiver {
    frame: Vec<u8>,
    messages: VecDeque<Message>,
}

impl Receiver {
    fn push(&mut self, bytes: &[u8]) {
        for &byte in bytes {
            match byte {
                0xf0 => {
                    self.frame.clear();
                    self.frame.push(byte);
                }
                0xf7 if !self.frame.is_empty() => {
                    self.frame.push(byte);
                    if let Some(message) = decode(&self.frame) {
                        self.messages.push_back(message);
                    }
                    self.frame.clear();
                }
                0xf8..=0xff => {}
                0..=0x7f if !self.frame.is_empty() && self.frame.len() < 16_384 => {
                    self.frame.push(byte);
                }
                _ => self.frame.clear(),
            }
        }
    }
}

fn malformed() -> io::Error {
    io::Error::new(
        io::ErrorKind::InvalidData,
        "Incomplete or invalid RP150 reply",
    )
}

fn parameter_list(mut payload: &[u8]) -> io::Result<Vec<Parameter>> {
    let [_, count, data @ ..] = payload else {
        return Err(malformed());
    };
    payload = data;
    let mut parameters = Vec::with_capacity(usize::from(*count));
    for _ in 0..*count {
        let [hi, lo, position, encoded_value, remaining @ ..] = payload else {
            return Err(malformed());
        };
        let (value, used) = if *encoded_value <= 0x80 {
            (u32::from(*encoded_value), 0)
        } else {
            let width = usize::from(encoded_value & 0x7f);
            if width > 4 {
                return Err(malformed());
            }
            let value = remaining.get(..width).ok_or_else(malformed)?;
            (
                value
                    .iter()
                    .fold(0, |value, byte| (value << 8) | u32::from(*byte)),
                width,
            )
        };
        parameters.push(Parameter {
            id: u16::from_be_bytes([*hi, *lo]),
            position: *position,
            value,
        });
        payload = &remaining[used..];
    }
    if !payload.is_empty() {
        return Err(malformed());
    }
    Ok(parameters)
}

fn name_and_rest(payload: &[u8]) -> io::Result<(String, &[u8])> {
    let index = payload
        .iter()
        .position(|&byte| byte == 0)
        .ok_or_else(malformed)?;
    Ok((
        String::from_utf8_lossy(&payload[..index])
            .trim_end()
            .to_owned(),
        &payload[index + 1..],
    ))
}

fn midi_path() -> io::Result<PathBuf> {
    let card = fs::read_link("/proc/asound/RP150").map_err(|error| {
        io::Error::new(error.kind(), "Connect and power on your DigiTech RP150")
    })?;
    let number = card
        .to_str()
        .and_then(|card| card.strip_prefix("card"))
        .and_then(|number| number.parse::<u32>().ok())
        .ok_or_else(malformed)?;
    Ok(PathBuf::from(format!("/dev/snd/midiC{number}D0")))
}

pub struct Pedal {
    midi: File,
    receiver: Receiver,
    needs_refresh: bool,
    editor_mode: bool,
}

impl Pedal {
    pub fn open() -> io::Result<Self> {
        let midi = OpenOptions::new()
            .read(true)
            .write(true)
            .custom_flags(libc::O_NONBLOCK)
            .open(midi_path()?)?;
        let mut pedal = Self {
            midi,
            receiver: Receiver::default(),
            needs_refresh: false,
            editor_mode: false,
        };
        pedal.send_to([0x7f; 3], 0x01, &[0x7f; 3])?;
        let identity = pedal.wait_until(Instant::now() + TIMEOUT, |message| {
            message.command == 0x02 && message.address == [0x7f; 3]
        })?;
        if !identity.payload.starts_with(&RP150) {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "The MIDI device did not identify as an RP150",
            ));
        }
        Ok(pedal)
    }

    pub fn enable_notifications(&mut self) -> io::Result<()> {
        // The RP150's editor mode enables device-initiated notifications over USB.
        self.send(0x41, &[0x30, 0x0a, 0, 1])?;
        self.editor_mode = true;
        self.wait_until(Instant::now() + TIMEOUT, |message| message.command == ACK)?;
        Ok(())
    }

    fn send_to(&mut self, address: [u8; 3], command: u8, data: &[u8]) -> io::Result<()> {
        self.midi.write_all(&encode(address, command, data))
    }

    fn send(&mut self, command: u8, data: &[u8]) -> io::Result<()> {
        self.send_to(RP150, command, data)
    }

    fn receive(&mut self, timeout: Duration) -> io::Result<()> {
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
            return Err(io::Error::new(
                io::ErrorKind::NotConnected,
                "RP150 disconnected",
            ));
        }
        if fd.revents & libc::POLLIN != 0 {
            let mut bytes = [0; 4096];
            match self.midi.read(&mut bytes) {
                Ok(0) => {
                    return Err(io::Error::new(
                        io::ErrorKind::NotConnected,
                        "RP150 disconnected",
                    ))
                }
                Ok(count) => self.receiver.push(&bytes[..count]),
                Err(error) if error.kind() == io::ErrorKind::WouldBlock => {}
                Err(error) => return Err(error),
            }
        }
        Ok(())
    }

    fn observe(&mut self, message: &Message) {
        if message.address != RP150 {
            return;
        }
        match (message.command, message.payload.as_slice()) {
            (0x70, [3, _, _, EDIT_BUFFER, 0, ..]) | (0x41, _) => self.needs_refresh = true,
            _ => {}
        }
    }

    fn wait_until(
        &mut self,
        deadline: Instant,
        accept: impl Fn(&Message) -> bool,
    ) -> io::Result<Message> {
        loop {
            while let Some(message) = self.receiver.messages.pop_front() {
                if accept(&message) {
                    return Ok(message);
                }
                if message.address == RP150 && message.command == NACK {
                    return Err(io::Error::new(
                        io::ErrorKind::InvalidData,
                        "The pedal rejected the request",
                    ));
                }
                self.observe(&message);
            }
            let remaining = deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero() {
                return Err(io::Error::new(
                    io::ErrorKind::TimedOut,
                    "No reply from the RP150",
                ));
            }
            self.receive(remaining)?;
        }
    }

    fn query(&mut self, request: u8, reply: u8, data: &[u8]) -> io::Result<Message> {
        self.send(request, data)?;
        self.wait_until(Instant::now() + TIMEOUT, |message| {
            message.address == RP150 && message.command == reply
        })
    }

    pub fn bank(&mut self, bank: u8) -> io::Result<Bank> {
        let reply = self.query(0x21, 0x22, &[bank])?;
        let (header, mut data) = reply.payload.split_at_checked(2).ok_or_else(malformed)?;
        if header[0] != bank || header[1] != 50 {
            return Err(malformed());
        }
        let mut names = Vec::new();
        for _ in 0..header[1] {
            let (name, rest) = name_and_rest(data)?;
            names.push(name);
            data = rest;
        }
        Ok(Bank { bank, names })
    }

    pub fn slot(&mut self) -> io::Result<Option<Slot>> {
        let reply = self.query(0x08, 0x09, &[])?;
        let data = reply.payload.get(5..7).ok_or_else(malformed)?;
        Ok(Slot::new(data[0], data[1]))
    }

    pub fn preset(&mut self) -> io::Result<Preset> {
        let slot = self.slot()?;
        let start = self.query(0x2a, 0x2b, &[EDIT_BUFFER, 0])?;
        let data = start
            .payload
            .strip_prefix(&[EDIT_BUFFER, 0])
            .ok_or_else(malformed)?;
        let (name, meta) = name_and_rest(data)?;
        let [modified, count] = meta else {
            return Err(malformed());
        };
        if *count < 2 {
            return Err(malformed());
        }
        let deadline = Instant::now() + TIMEOUT;
        let mut parameters = Vec::new();
        for i in 0..*count {
            let command = if i + 1 == *count { 0x2c } else { 0x2d };
            let reply = self.wait_until(deadline, |message| {
                message.address == RP150 && message.command == command
            })?;
            if command == 0x2d {
                parameters.extend(parameter_list(&reply.payload)?);
            }
        }
        let confirmed_slot = self.slot()?;
        // Two footswitch moves can surround a dump. Never label that dump with a different slot.
        Ok(Preset {
            slot: slot.filter(|_| slot == confirmed_slot),
            name,
            modified: *modified != 0,
            parameters,
        })
    }

    /// Reads the pedal's global (not per-preset) parameters.
    pub fn globals(&mut self) -> io::Result<Vec<Parameter>> {
        let reply = self.query(0x10, 0x11, &[0, 1])?;
        parameter_list(&reply.payload)
    }

    /// Asks the pedal for one parameter's value. Returns `None` when the pedal
    /// rejects the request or does not answer within `timeout`.
    pub fn parameter(&mut self, id: u16, position: u8, timeout: Duration) -> io::Result<Option<u32>> {
        let [hi, lo] = id.to_be_bytes();
        self.send(0x40, &[hi, lo, position])?;
        let matches = |message: &Message| {
            message.address == RP150
                && message.command == 0x41
                && message.payload.starts_with(&[hi, lo, position])
        };
        match self.wait_until(Instant::now() + timeout, matches) {
            Ok(reply) => {
                let mut list = vec![0, 1];
                list.extend_from_slice(&reply.payload);
                Ok(parameter_list(&list)?.first().map(|param| param.value))
            }
            Err(error) if matches!(error.kind(), io::ErrorKind::TimedOut | io::ErrorKind::InvalidData) => Ok(None),
            Err(error) => Err(error),
        }
    }

    /// Sets a global (position 0) parameter and returns the value the pedal
    /// reports afterwards.
    pub fn set_global(&mut self, id: u16, value: u32) -> io::Result<u32> {
        let [hi, lo] = id.to_be_bytes();
        let mut data = vec![hi, lo, 0];
        data.extend(encode_value(value));
        self.query(0x41, ACK, &data)?;
        match self.parameter(id, 0, TIMEOUT)? {
            Some(reported) if reported == value => Ok(reported),
            _ => Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "The pedal did not report the requested value",
            )),
        }
    }

    /// Sends a request and returns the decoded payload of the expected reply,
    /// for protocol exploration. Only use with commands that read.
    pub fn request(&mut self, command: u8, reply: u8, data: &[u8]) -> io::Result<Vec<u8>> {
        self.query(command, reply, data).map(|message| message.payload)
    }

    /// Returns every message the pedal sends within `timeout`, as
    /// (command, decoded payload), for protocol exploration.
    pub fn sniff(&mut self, timeout: Duration) -> io::Result<Vec<(u8, Vec<u8>)>> {
        self.receive(timeout)?;
        Ok(self
            .receiver
            .messages
            .drain(..)
            .map(|message| (message.command, message.payload))
            .collect())
    }

    pub fn update_pending(&mut self, timeout: Duration) -> io::Result<bool> {
        self.receive(timeout)?;
        while let Some(message) = self.receiver.messages.pop_front() {
            self.observe(&message);
        }
        Ok(std::mem::take(&mut self.needs_refresh))
    }

    pub fn load(&mut self, slot: Slot) -> io::Result<Preset> {
        self.query(0x39, ACK, &[slot.bank, slot.index, EDIT_BUFFER, 0, 0, 1])?;
        self.preset()
    }

    pub fn store(&mut self, name: &str, user_index: u8) -> io::Result<(Bank, Preset)> {
        let payload = store_payload(name, user_index)?;
        self.query(0x39, ACK, &payload)?;
        let bank = self.bank(1)?;
        let preset = self.preset()?;
        if preset.slot != Slot::new(1, user_index)
            || preset.modified
            || preset.name != name
            || bank
                .names
                .get(usize::from(user_index))
                .is_none_or(|stored| stored != name)
        {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "The pedal did not confirm the saved preset. Check the destination slot.",
            ));
        }
        Ok((bank, preset))
    }

    pub fn set_parameter(&mut self, id: u16, position: u8, value: u32) -> io::Result<Preset> {
        let [hi, lo] = id.to_be_bytes();
        let mut data = vec![hi, lo, position];
        data.extend(encode_value(value));
        self.query(0x41, ACK, &data)?;
        let preset = self.preset()?;
        if !preset.parameters.iter().any(|param| {
            param.id == id && param.position == position && param.value == value
        }) {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "The pedal did not report the requested value",
            ));
        }
        Ok(preset)
    }
}

fn store_payload(name: &str, user_index: u8) -> io::Result<Vec<u8>> {
    if user_index >= 50
        || name.trim().is_empty()
        || name.len() > NAME_LENGTH
        || name.bytes().any(|byte| !(0x20..=0x7e).contains(&byte))
    {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "Invalid user slot or preset name",
        ));
    }
    let mut payload = vec![EDIT_BUFFER, 0, 1, user_index];
    payload.extend_from_slice(name.as_bytes());
    payload.extend([0, 1]);
    Ok(payload)
}

impl Drop for Pedal {
    fn drop(&mut self) {
        if self.editor_mode {
            let _ = self.send(0x41, &[0x30, 0x0a, 0, 0]);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn store_targets_a_user_slot_and_preserves_the_preset_name() {
        assert_eq!(
            store_payload("BIGBLU", 14).unwrap(),
            b"\x04\x00\x01\x0eBIGBLU\x00\x01"
        );
        assert!(store_payload("BIGBLU", 50).is_err());
        assert!(store_payload("BAD\0NAME", 14).is_err());
        assert!(store_payload("", 14).is_err());
        assert!(store_payload("NINECHARS", 14).is_err());
        assert!(store_payload("CCLEANHS", 14).is_ok());
    }

    #[test]
    fn values_round_trip_through_the_parameter_decoder() {
        for value in [0, 1, 99, 127, 128, 800, 1280, 4700, 196_740] {
            let mut payload = vec![0, 1, 0x0c, 0x86, 24];
            payload.extend(encode_value(value));
            assert_eq!(parameter_list(&payload).unwrap()[0].value, value, "{value}");
        }
        // gdigi's append_value sends 0x80 and above as two bytes.
        assert_eq!(encode_value(0x80), [0x82, 0, 0x80]);
        assert_eq!(encode_value(800), [0x82, 3, 0x20]);
        assert_eq!(encode_value(196_740), [0x83, 3, 0, 0x84]);
    }

    #[test]
    fn catalog_limits_writes_to_known_ranges() {
        use catalog::{limit, Limit};
        assert_eq!(limit(2497, 8), Some(Limit::Range(0, 99)));
        assert!(limit(2432, 6).unwrap().allows(1281));
        assert!(!limit(2432, 6).unwrap().allows(1301));
        assert!(limit(1888, 15).unwrap().allows(139));
        assert!(!limit(1888, 15).unwrap().allows(140));
        assert!(limit(3206, 24).unwrap().allows(4700));
        assert_eq!(limit(8194, 20), None);
    }

    #[test]
    fn identity_matches_hardware_capture() {
        assert_eq!(
            encode([0x7f; 3], 1, &[0x7f; 3]),
            [0xf0, 0, 0, 0x10, 0x7f, 0x7f, 0x7f, 1, 0, 0x7f, 0x7f, 0x7f, 0x11, 0xf7]
        );
        let reply = [
            0xf0, 0, 0, 0x10, 0x7f, 0x7f, 0x7f, 2, 0, 0, 0x5e, 1, 0, 0x32, 0xf7,
        ];
        let mut receiver = Receiver::default();
        receiver.push(&reply[..9]);
        receiver.push(&[0xf8]);
        receiver.push(&reply[9..]);
        assert!(receiver
            .messages
            .pop_front()
            .unwrap()
            .payload
            .starts_with(&RP150));
        let mut bad = reply;
        bad[13] ^= 1;
        receiver.push(&bad);
        assert!(receiver.messages.is_empty());
    }

    #[test]
    fn parameter_decoder_rejects_truncated_values() {
        let valid = [0, 2, 0x0a, 0x42, 18, 82, 0x20, 2, 20, 0x83, 3, 0, 132];
        let parameters = parameter_list(&valid).unwrap();
        assert_eq!(
            parameters[0],
            Parameter {
                id: 2626,
                position: 18,
                value: 82
            }
        );
        assert_eq!(parameters[1].value, 196740);
        assert!(parameter_list(&valid[..valid.len() - 1]).is_err());
    }
}
