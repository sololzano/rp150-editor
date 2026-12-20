# Notices

RP150 Editor
Copyright (C) 2026 sololzano

This program is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License as published by the Free Software Foundation, version 3 of the License.

This program is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the GNU General Public License for more details.

You should have received a copy of the GNU General Public License along with this program, in the file `LICENSE`. If not, see <https://www.gnu.org/licenses/>.

SPDX-License-Identifier: GPL-3.0-only

DigiTech and RP150 are trademarks of their respective owner. This project is not affiliated with or endorsed by DigiTech or its owners.

## gdigi

This program is based on gdigi, a free editor for DigiTech effects processors:
<https://github.com/desowin/gdigi>, at commit `1c2c89fe913bc807e148b8f62bc0dd4751b72124` (15 June 2020).

gdigi is Copyright (C) 2009 Tomasz Moń and its contributors, and is licensed under the GNU General Public License, version 3. Its contributors, as listed in gdigi's `AUTHORS` file:

- Tomasz Moń
- Stephen Rigler
- Jaco Kroon
- Rafael Moreno
- Andrew Shadura
- Andreas Karajannis
- Miklos Aubert
- Jonathan A. Tice
- John Hammen
- Ahmed Toulan
- Tim LaBerge
- Mauro Carvalho Chehab

What this program takes from gdigi:

- **Effect tables.** `desktop/ui/rp150-effects.js` and `desktop/src/catalog.rs` are generated from gdigi's `effects.c` and `effects.h` by `desktop/tools/gen-effects.py`, through `desktop/tools/dump-effects.c`, which compiles against gdigi's sources. They carry gdigi's RP150 models, parameter IDs, positions, ranges, value labels and display formats. Some model and parameter names were reworded.
- **Protocol.** The SysEx framing, 7-bit packing, checksum, multi-byte value encoding, preset dump sequence, preset load and store requests and notification handling in `desktop/src/lib.rs` follow gdigi's implementation in `gdigi.c` and `gdigi.h`. The value display rules in `desktop/ui/editor.js` follow `gui.c`.

The Rust and JavaScript code is a new implementation; no gdigi source file is included in this repository. The generator expects a gdigi checkout in `gdigi/` next to `desktop/`.

## Third-party software

- **Tauri** and the other Rust crates listed in `desktop/Cargo.lock` are used under their own licenses, mostly MIT or Apache-2.0, which are compatible with GPLv3. Their license texts are included with each crate's source.
- **`RP150 Editor.html`** is the design mockup the interface follows. It is a self-contained export that bundles React 18.3.1 and ReactDOM 18.3.1 (Copyright Facebook, Inc. and its affiliates, MIT License), whose license headers are kept inside the file. The mockup is reference material and is not part of the built program.
- The interface uses the Ubuntu and Ubuntu Mono typefaces when they are installed on the system. No font files are included.
