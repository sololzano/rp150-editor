// RP150 Editor — Copyright (C) 2026 sololzano
// SPDX-License-Identifier: GPL-3.0-only

use rp150_editor::Pedal;
use std::io;
use std::time::{Duration, Instant};

fn main() -> io::Result<()> {
    let mut pedal = Pedal::open()?;
    println!("DigiTech RP150 identified");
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
        for param in &preset.parameters {
            println!("  id {:5} position {:2} value {}", param.id, param.position, param.value);
        }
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
