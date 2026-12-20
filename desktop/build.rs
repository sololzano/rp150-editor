// RP150 Editor — Copyright (C) 2026 sololzano
// SPDX-License-Identifier: GPL-3.0-only

fn main() {
    if std::env::var_os("CARGO_FEATURE_DESKTOP").is_some() {
        tauri_build::build();
    }
}
