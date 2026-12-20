// RP150 Editor — Copyright (C) 2026 sololzano
// SPDX-License-Identifier: GPL-3.0-only

use rp150_editor::{Parameter, Pedal};
use std::io;
use std::time::{Duration, Instant};

fn print_parameters(parameters: &[Parameter]) {
    for param in parameters {
        println!("  id {:5} position {:2} value {}", param.id, param.position, param.value);
    }
}

/// Logs everything the pedal sends, decoding parameter changes where possible.
fn sniff(pedal: &mut Pedal, seconds: u64, poll: bool) -> io::Result<()> {
    pedal.enable_notifications()?;
    println!("Listening for {seconds} s. Use the drums and tuner on the pedal now.");
    let start = Instant::now();
    let mut reference = None;
    let mut next_poll = Instant::now();
    while start.elapsed() < Duration::from_secs(seconds) {
        // The pedal does not announce global changes, so poll the tuning reference.
        if poll && Instant::now() >= next_poll {
            next_poll = Instant::now() + Duration::from_millis(400);
            let value = pedal.parameter(12288, 0, Duration::from_millis(300))?;
            if value != reference {
                println!("{:6.2}s tuning reference {:?}", start.elapsed().as_secs_f32(), value);
                reference = value;
            }
        }
        for (command, payload) in pedal.sniff(Duration::from_millis(50))? {
            let hex: Vec<String> = payload.iter().map(|byte| format!("{byte:02x}")).collect();
            let t = start.elapsed().as_secs_f32();
            match payload.as_slice() {
                [hi, lo, position, rest @ ..] if command == 0x41 => println!(
                    "{t:6.2}s 0x41 param id {:5} position {:2} raw {}",
                    u16::from_be_bytes([*hi, *lo]),
                    position,
                    rest.iter().map(|byte| format!("{byte:02x}")).collect::<Vec<_>>().join(" ")
                ),
                _ => println!("{t:6.2}s 0x{command:02x} {}", hex.join(" ")),
            }
        }
    }
    Ok(())
}

fn main() -> io::Result<()> {
    let mut pedal = Pedal::open()?;
    println!("DigiTech RP150 identified");
    let args: Vec<String> = std::env::args().collect();
    if args.iter().any(|arg| arg == "--globals") {
        match pedal.globals() {
            Ok(globals) => {
                println!("Global parameters: {}", globals.len());
                print_parameters(&globals);
            }
            Err(error) => println!("Global parameters: {error}"),
        }
    }
    if let Some(index) = args.iter().position(|arg| arg == "--request") {
        // --request <command> <reply> [data bytes], hex. Only read requests.
        let hex = |text: &String| u8::from_str_radix(text, 16).expect("hex byte");
        let (command, reply) = (hex(&args[index + 1]), hex(&args[index + 2]));
        assert!(matches!(command, 0x10 | 0x21 | 0x28 | 0x2a | 0x3a | 0x40 | 0x50 | 0x52 | 0x5a), "not a read request");
        let data: Vec<u8> = args[index + 3..].iter().map(hex).collect();
        match pedal.request(command, reply, &data) {
            Ok(payload) => {
                println!("{} bytes", payload.len());
                println!("{}", payload.iter().map(|byte| format!("{byte:02x}")).collect::<Vec<_>>().join(" "));
                println!("{}", payload.iter().map(|&byte| if (0x20..0x7f).contains(&byte) { byte as char } else { '.' }).collect::<String>());
            }
            Err(error) => println!("{error}"),
        }
        return Ok(());
    }
    if let Some(index) = args.iter().position(|arg| arg == "--scan") {
        // --scan <position> <first id> <last id>: read-only parameter requests.
        let number = |offset: usize, default: u32| {
            args.get(index + offset).and_then(|value| value.parse().ok()).unwrap_or(default)
        };
        let position = number(1, 0) as u8;
        let (first, last) = (number(2, 12288) as u16, number(3, 12415) as u16);
        println!("Scanning ids {first}..={last} at position {position}");
        for id in first..=last {
            if let Some(value) = pedal.parameter(id, position, Duration::from_millis(150))? {
                println!("  id {id:5} position {position:2} value {value}");
            }
        }
        return Ok(());
    }
    if let Some(index) = args.iter().position(|arg| arg == "--sniff") {
        let seconds = args.get(index + 1).and_then(|value| value.parse().ok()).unwrap_or(60);
        return sniff(&mut pedal, seconds, args.iter().any(|arg| arg == "--poll"));
    }
    for bank in [1, 0] {
        let bank = pedal.bank(bank)?;
        println!("Bank {}: {} presets", bank.bank, bank.names.len());
        if std::env::args().any(|arg| arg == "--names") {
            println!("  {}", bank.names.join(" | "));
        }
    }
    let mut preset = pedal.preset()?;
    println!(
        "{:?} {} ({} parameters, modified: {})",
        preset.slot,
        preset.name,
        preset.parameters.len(),
        preset.modified
    );
    if std::env::args().any(|arg| arg == "--params") {
        print_parameters(&preset.parameters);
    }
    if std::env::args().any(|arg| arg == "--watch") {
        pedal.enable_notifications()?;
        let start = Instant::now();
        while start.elapsed() < Duration::from_secs(20) {
            if pedal.update_pending(Duration::from_millis(100))? {
                let next = pedal.preset()?;
                if next != preset {
                    println!(
                        "{:?} {} ({} parameters)",
                        next.slot,
                        next.name,
                        next.parameters.len()
                    );
                    preset = next;
                }
            }
        }
    }
    Ok(())
}
