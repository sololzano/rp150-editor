// RP150 Editor — Copyright (C) 2026 sololzano
// SPDX-License-Identifier: GPL-3.0-only

// A simulated RP150 behind the same commands and snapshots as src/main.rs.
// Keep it in step with the Tauri commands there. It runs in the page as a classic script,
// before the interface loads, and `window.pedal` lets tests act as the hardware.
(() => {
  const NAMES = [
    "CLEANVRB", "BLUESJR", "PLEXI", "TWANG", "SURF", "CRUNCH", "JAZZBOX", "ROCKRHY", "LEADDLY", "SWELL",
    "FUNKWAH", "METAL", "AMBIENT", "ACOUSTC", "OCTAVE", "FUZZFAC", "VIBROLX", "BRITPOP", "SLAPBCK", "CHORUS",
    "PHASED", "GRUNGY", "SOLO80S", "COUNTRY", "ROTARY",
  ];
  const FACTORY = 0;
  const USER = 1;
  const ALWAYS_ON = ["amp", "eq", "delay", "reverb"];
  const EXPRESSION = { target: "8194:20", heel: "8195:20", toe: "8196:20" };
  const CHANGED = "The pedal changed. Review the current preset and try again.";

  const names = {
    [USER]: Array.from({ length: 50 }, (_, i) => (i < 25 ? NAMES[i] : `${NAMES[i - 25].slice(0, 6)} 2`)),
    [FACTORY]: Array.from({ length: 50 }, (_, i) => NAMES[(i * 7 + 3) % 25]),
  };
  const values = new Map();
  let blocks;
  let levels;
  let channel;
  let revision = 1;
  let status = "connecting";
  let detail = "Looking for the RP150…";
  let preset = null;
  let tuning = 16;
  let failure = null;

  const key = (id, position) => `${id}:${position}`;

  function setModel(block, code) {
    values.set(key(block.type, block.position), code);
    const isExpression = (param) => Object.values(EXPRESSION).includes(key(param.id, param.position));
    for (const model of block.models) {
      for (const param of model.params) if (!isExpression(param)) values.delete(key(param.id, param.position));
    }
    for (const { id, position, values: range } of block.models.find((model) => model.code === code).params) {
      if (!isExpression({ id, position })) {
        values.set(key(id, position), Math.round(range.min + (range.max - range.min) * 0.6));
      }
    }
  }

  function loadSlot(bank, index) {
    values.clear();
    blocks.forEach((block, n) => {
      setModel(block, block.models[(index * 3 + n * (bank + 1) + 2) % block.models.length].code);
      if (block.enable !== null) {
        values.set(key(block.enable, block.position), ALWAYS_ON.includes(block.key) || (index + n) % 3 === 0 ? 1 : 0);
      }
    });
    levels.forEach((level, i) => values.set(key(level.id, level.position), [80, 99, 75][i]));
    values.set(EXPRESSION.target, (3 << 16) | 132);
    values.set(EXPRESSION.heel, 0);
    values.set(EXPRESSION.toe, 99);
    preset = { slot: { bank, index }, name: names[bank][index], modified: false };
  }

  function snapshot() {
    const online = status === "connected" || status === "paused";
    return structuredClone({
      revision,
      status,
      detail,
      banks: online ? [USER, FACTORY].map((bank) => ({ bank, names: names[bank] })) : [],
      preset: preset && {
        ...preset,
        parameters: [...values].map(([param, value]) => {
          const [id, position] = param.split(":").map(Number);
          return { id, position, value };
        }),
      },
      globals: online ? [{ id: 12288, position: 0, value: tuning }] : [],
    });
  }

  function publish() {
    revision += 1;
    channel?.onmessage({ kind: "snapshot", snapshot: snapshot() });
  }

  function setStatus(next, text) {
    status = next;
    detail = text;
    publish();
  }

  function requireCurrent(expected) {
    if (status === "paused") throw "Resume editing first.";
    if (status !== "connected") throw "The RP150 is disconnected.";
    if (expected !== undefined && expected !== revision) throw CHANGED;
  }

  const resume = () => setStatus("connected", "RP150 on USB");

  // Commands that answer with a snapshot.
  const commands = {
    load_preset({ revision: expected, bank, index, discard }) {
      requireCurrent(expected);
      if (preset.modified && !discard) throw "Confirm discarding the live edits before loading another preset.";
      loadSlot(bank, index);
      publish();
    },
    edit_parameter({ revision: expected, id, position, value }) {
      requireCurrent(expected);
      if (!values.has(key(id, position))) throw "This parameter is unavailable in the current preset.";
      const block = blocks.find((item) => item.type === id && item.position === position);
      if (block) setModel(block, value);
      else values.set(key(id, position), value);
      preset.modified = true;
      publish();
    },
    save_preset({ revision: expected, index, name = preset?.name }) {
      requireCurrent(expected);
      names[USER][index] = name;
      preset = { slot: { bank: USER, index }, name, modified: false };
      publish();
    },
    set_global({ value }) {
      requireCurrent();
      tuning = value;
      publish();
    },
    refresh() {
      requireCurrent();
      publish();
    },
    pause: () => setStatus("paused", "Paused · the pedal’s tuner and bypass are free to use"),
    resume,
    inspect_close() {
      if (status === "paused") resume();
    },
  };

  const ready = import(new URL("rp150-effects.js", location.href)).then((catalog) => ({ blocks, levels } = catalog));

  const pedal = {
    /** Milliseconds each command takes. */
    latency: 30,
    /** Every command the interface sent, oldest first. */
    log: [],
    closed: false,
    connect(bank = USER, index = 2) {
      loadSlot(bank, index);
      resume();
    },
    disconnect() {
      preset = null;
      setStatus("disconnected", "Connect and power on your DigiTech RP150");
    },
    /** Changes preset as the footswitches do. */
    footswitch(bank, index) {
      loadSlot(bank, index);
      publish();
    },
    /** Changes a value as the pedal's own knobs do. */
    turnKnob(id, position, value) {
      values.set(key(id, position), value);
      preset.modified = true;
      publish();
    },
    /** Renames a stored preset, which makes the interface rebuild its list. */
    renameSlot(index, name) {
      names[USER][index] = name;
      publish();
    },
    failNext(message) {
      failure = message;
    },
    requestClose: () => channel.onmessage({ kind: "close_requested" }),
  };

  async function invoke(command, args = {}) {
    await ready;
    if (command === "subscribe") {
      channel = args.channel;
      channel.onmessage({ kind: "snapshot", snapshot: snapshot() });
      if (new URLSearchParams(location.search).has("offline")) pedal.disconnect();
      else pedal.connect();
      return null;
    }
    pedal.log.push({ command, args });
    await new Promise((resolve) => setTimeout(resolve, pedal.latency));
    if (failure) {
      const message = failure;
      failure = null;
      throw message;
    }
    if (command === "app_version") return "simulated";
    if (command === "finish_close") {
      pedal.closed = true;
      return null;
    }
    if (!commands[command]) throw `Unknown command: ${command}`;
    commands[command](args);
    return snapshot();
  }

  window.pedal = pedal;
  window.__TAURI__ = { core: { Channel: class {}, invoke } };
})();
