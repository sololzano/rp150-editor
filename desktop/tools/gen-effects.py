#!/usr/bin/env python3
# RP150 Editor — Copyright (C) 2026 sololzano
# SPDX-License-Identifier: GPL-3.0-only
"""Generate the RP150 effect catalog from gdigi's effect tables.

Writes ui/rp150-effects.js for the interface and src/catalog.rs, which the
device worker uses to range-check every write. Run from the desktop folder:

    python3 tools/gen-effects.py [path/to/gdigi]

The generated tables carry gdigi's RP150 parameter IDs, ranges and labels.
gdigi is licensed under the GNU General Public License, version 3, as is this
project; see NOTICE.md.
"""

import json
import pathlib
import subprocess
import sys
import tempfile

HERE = pathlib.Path(__file__).resolve().parent
DESKTOP = HERE.parent
GDIGI = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else DESKTOP.parent / "gdigi"

# gdigi's list label (and effect index) -> editor block.
BLOCKS = [
    # key, gdigi list, effect index, short label, full label
    ("pickup", "Pickup", 0, "Pickup", "Pickup"),
    ("wah", "Wah", 0, "Wah", "Wah"),
    ("comp", "Compressor", 0, "Comp", "Compressor"),
    ("dist", "Distortion", 0, "Drive", "Distortion"),
    ("amp", "Amplifier", 0, "Amp", "Amp"),
    ("cab", "Amplifier", 1, "Cabinet", "Cabinet"),
    ("eq", "Equalizer", 0, "EQ", "EQ"),
    ("gate", "Noisegate", 0, "Gate", "Noise gate"),
    ("mod", "Chorus/FX", 0, "Mod / FX", "Chorus / FX"),
    ("delay", "Delay", 0, "Delay", "Delay"),
    ("reverb", "Reverb", 0, "Reverb", "Reverb"),
]

MODEL_NAMES = {
    ("pickup", "SC>HB"): "Single coil → humbucker",
    ("pickup", "HB>SC"): "Humbucker → single coil",
    ("gate", "Gate"): "Noise gate",
    ("gate", "Swell"): "Auto swell",
    ("reverb", "Twin"): "Twin spring",
}

PARAM_NAMES = {
    "Attn": "Attenuation",
    "Sens": "Sensitivity",
    "Regen": "Regeneration",
    "Delay Tape Wow": "Wow",
    "Predelay": "Pre-delay",
    "Mid Hz": "Mid freq",
    "Treb Hz": "Treble freq",
    "Ducker thresh": "Duck threshold",
    "Ducker level": "Duck level",
}

LEVEL_NAMES = {
    "Preset Level": "Preset level",
    "Volume Pre FX": "Volume before effects",
    "Volume Post FX": "Volume after effects",
}

# Value type bits from gdigi's effects.h.
SUFFIX, OFFSET, STEP, LABEL, EXTRA, DECIMAL = 1, 2, 4, 8, 16, 32


def dump():
    with tempfile.TemporaryDirectory() as tmp:
        binary = pathlib.Path(tmp) / "dump"
        glib = subprocess.run(
            ["pkg-config", "--cflags", "--libs", "glib-2.0", "gtk+-3.0", "libxml-2.0"],
            check=True, capture_output=True, text=True,
        ).stdout.split()
        subprocess.run(
            ["gcc", "-w", f"-I{GDIGI}", str(HERE / "dump-effects.c"), "-o", str(binary),
             *glib, "-Wl,--unresolved-symbols=ignore-all"],
            check=True,
        )
        return json.loads(subprocess.run([str(binary)], check=True, capture_output=True, text=True).stdout)


def values(v):
    """Keep only the formatting fields gdigi uses for this range."""
    out = {"min": int(v["min"]), "max": int(v["max"])}
    if v["type"] & LABEL:
        out["labels"] = v["labels"]
    else:
        if v["type"] & OFFSET:
            out["offset"] = v["offset"]
        if v["type"] & STEP:
            out["step"] = v["step"]
        if v["type"] & DECIMAL:
            out["decimal"] = v["decimal"] or 1
        if v["type"] & SUFFIX:
            out["suffix"] = v["suffix"]
    if v["type"] & EXTRA and v["extra"]:
        out["extra"] = values(v["extra"])
    return out


def top(v):
    return max(int(v["max"]), top(v["extra"]) if v.get("extra") else 0)


def main():
    lists = {entry["label"]: entry["effects"] for entry in dump()}
    blocks, levels, limits = [], [], {}

    def limit(id_, position, low, high):
        key = (id_, position)
        old = limits.get(key)
        if isinstance(old, list):
            raise SystemExit(f"{key} is both a selector and a range")
        limits[key] = (min(low, old[0]), max(high, old[1])) if old else (low, high)

    for key, source, index, short, title in BLOCKS:
        effect = lists[source][index]
        models = []
        for group in effect["groups"]:
            params = []
            for setting in group["settings"]:
                v = values(setting["values"])
                params.append({
                    "id": setting["id"], "position": setting["position"],
                    "label": PARAM_NAMES.get(setting["label"], setting["label"]), "values": v,
                })
                limit(setting["id"], setting["position"], v["min"], top(v))
            models.append({
                "code": group["type"],
                "name": MODEL_NAMES.get((key, group["label"]), group["label"]),
                "params": params,
            })
        enable = effect["id"] if effect["id"] >= 0 else None
        if enable is not None:
            limit(enable, effect["position"], 0, 1)
        limits[(effect["type"], effect["position"])] = sorted(model["code"] for model in models)
        blocks.append({
            "key": key, "label": short, "title": title, "position": effect["position"],
            "enable": enable, "type": effect["type"], "models": models,
        })

    for effect in lists["Pickup"][1:]:
        for setting in effect["groups"][0]["settings"]:
            v = values(setting["values"])
            levels.append({"id": setting["id"], "position": setting["position"], "label": LEVEL_NAMES.get(setting["label"], setting["label"]), "values": v})
            limit(setting["id"], setting["position"], v["min"], top(v))

    header = (
        "// Generated by tools/gen-effects.py from gdigi's RP150 tables. Do not edit.\n"
        "// RP150 Editor — Copyright (C) 2026 sololzano\n"
        "// Derived from gdigi's effects.c and effects.h,\n"
        "// Copyright (C) 2009 Tomasz Moń and the gdigi contributors.\n"
        "// SPDX-License-Identifier: GPL-3.0-only\n"
    )
    (DESKTOP / "ui" / "rp150-effects.js").write_text(
        header
        + "\nexport const blocks = " + json.dumps(blocks, ensure_ascii=False, indent=1) + ";\n\n"
        + "export const levels = " + json.dumps(levels, ensure_ascii=False, indent=1) + ";\n"
    )

    arms = []
    for (id_, position), rule in sorted(limits.items()):
        if isinstance(rule, list):
            arms.append(f"        ({id_}, {position}) => Some(Limit::Choices(&[{', '.join(map(str, rule))}])),")
        else:
            arms.append(f"        ({id_}, {position}) => Some(Limit::Range({rule[0]}, {rule[1]})),")
    (DESKTOP / "src" / "catalog.rs").write_text(
        header
        + "\n/// The values the editor may write to one RP150 parameter.\n"
        + "#[derive(Clone, Copy, Debug, PartialEq, Eq)]\n"
        + "pub enum Limit {\n    Range(u32, u32),\n    Choices(&'static [u32]),\n}\n\n"
        + "impl Limit {\n    pub fn allows(self, value: u32) -> bool {\n        match self {\n"
        + "            Limit::Range(low, high) => (low..=high).contains(&value),\n"
        + "            Limit::Choices(values) => values.contains(&value),\n        }\n    }\n}\n\n"
        + "pub fn limit(id: u16, position: u8) -> Option<Limit> {\n    match (id, position) {\n"
        + "\n".join(arms)
        + "\n        _ => None,\n    }\n}\n"
    )
    print(f"{len(blocks)} blocks, {sum(len(b['models']) for b in blocks)} models, {len(limits)} writable parameters")


if __name__ == "__main__":
    main()
