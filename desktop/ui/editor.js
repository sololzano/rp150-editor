// RP150 Editor — Copyright (C) 2026 sololzano
// Value display rules follow gdigi's gui.c, Copyright (C) 2009 Tomasz Moń and the gdigi contributors.
// SPDX-License-Identifier: GPL-3.0-only

import { blocks, levels } from "./rp150-effects.js";

/** How the shortcut key is written on this computer. */
const MOD = navigator.platform.startsWith("Mac") ? "⌘" : "Ctrl+";

const groups = [
  { label: "BEFORE THE AMP", keys: ["pickup", "wah", "comp", "dist"] },
  { label: "CORE TONE", keys: ["amp", "cab", "eq"], core: true },
  { label: "AFTER THE AMP", keys: ["gate", "mod", "delay", "reverb"] },
];
const coreKeys = new Set(groups.find((group) => group.core).keys);
const blockByKey = new Map(blocks.map((block) => [block.key, block]));

const HELP = {
  "pickup.Model": "Makes single-coil pickups sound like humbuckers, or the other way round.",
  "wah.Min": "Where the wah sweep sits with the pedal at the heel.",
  "wah.Max": "Where the wah sweep sits with the pedal at the toe.",
  "wah.Level": "Boost added by the wah.",
  "comp.Sustain": "Lifts quiet notes so they ring out longer and even out your picking.",
  "comp.Attack": "How fast the compressor reacts. Slower lets more pick attack through.",
  "comp.Tone": "From darker to brighter.",
  "comp.Level": "Volume after the compressor.",
  "dist.Drive": "How hard the pedal drives your signal. More drive, more distortion.",
  "dist.Gain": "How hard the pedal drives your signal. More gain, more distortion.",
  "dist.Tone": "From darker to brighter.",
  "dist.Level": "Output of the drive pedal, which also sets how hard it pushes the amp.",
  "dist.Dist": "How hard the pedal drives your signal. Higher is more distorted.",
  "dist.Fuzz": "How much fuzz the pedal adds.",
  "dist.Grunge": "How hard the pedal drives your signal. Higher is more distorted.",
  "dist.Sustain": "How much fuzz the pedal adds, and how long notes ring out.",
  "dist.Filter": "Rolls off the highs. Higher is darker.",
  "dist.Low": "Boost or cut the lows of the drive pedal.",
  "dist.Mid level": "Boost or cut the mids of the drive pedal.",
  "dist.Mid freq": "The centre frequency the Mid level control boosts or cuts.",
  "dist.High": "Boost or cut the highs of the drive pedal.",
  "dist.Butt": "Boost or cut the lows of the drive pedal.",
  "dist.Face": "Boost or cut the highs of the drive pedal.",
  "dist.Loud": "Output of the drive pedal, which also sets how hard it pushes the amp.",
  "dist.Volume": "Output of the drive pedal, which also sets how hard it pushes the amp.",
  "amp.Gain": "How much the amp model breaks up, from clean to saturated.",
  "amp.Level": "Volume of the amp model.",
  "eq.Bass": "Boost or cut the lows after the amp.",
  "eq.Mid": "Boost or cut the mids after the amp.",
  "eq.Treble": "Boost or cut the highs after the amp.",
  "eq.Mid freq": "The centre frequency the Mid control boosts or cuts.",
  "eq.Treble freq": "Where the Treble control starts to act.",
  "gate.Threshold": "How quiet things must get before the gate mutes them. Too high cuts off note tails.",
  "gate.Sensitivity": "How hard you must play before the swell starts.",
  "gate.Attack": "How fast the sound comes back when you start playing.",
  "gate.Release": "How fast the gate closes after you stop.",
  "gate.Attenuation": "How much the gate turns the signal down when closed.",
  "mod.Speed": "How fast the effect sweeps.",
  "mod.Depth": "How wide the sweep is. More depth, more wobble.",
  "mod.Level": "How much of the effect is mixed in with the dry sound.",
  "mod.Wave": "The shape of the sweep.",
  "mod.Regeneration": "How much of the effect feeds back into itself.",
  "mod.Width": "How wide the sweep is.",
  "mod.Manual": "Where in the frequency range the sweep sits.",
  "mod.Intensity": "How strong the effect is.",
  "mod.Doppler": "How much the pitch wobbles as the speaker turns.",
  "mod.Crossover": "The frequency that splits the sound between the horn and the bass rotor.",
  "mod.Sensitivity": "How hard you must play to open the filter.",
  "mod.Range": "How far the filter moves.",
  "mod.Amount": "How far the pitch is shifted.",
  "mod.Mix": "How much of the shifted sound is mixed in with the dry sound.",
  "mod.Pedal": "The current pitch-bend position, usually moved with the expression pedal.",
  "mod.Shift": "The interval of the added harmony.",
  "mod.Key": "The key you are playing in, so the harmony fits.",
  "mod.Scale": "The scale the harmony follows.",
  "delay.Time": "The gap between each echo.",
  "delay.Repeats": "How many echoes you hear before they fade out. Hold repeats forever.",
  "delay.Level": "How loud the echoes are.",
  "delay.Depth": "How much the echoes wobble in pitch.",
  "delay.Duck threshold": "How loud you must play before the echoes are turned down.",
  "delay.Duck level": "How much the echoes are turned down while you play.",
  "delay.Wow": "Slow pitch drift, like a worn tape machine.",
  "delay.Flutter": "Fast pitch wobble, like a worn tape machine.",
  "reverb.Pre-delay": "A short gap before the reverb starts, which keeps notes clear.",
  "reverb.Decay": "How long the reverb tail lasts.",
  "reverb.Liveliness": "How bright and reflective the space sounds.",
  "reverb.Level": "How much reverb is mixed in.",
  "reverb.Reverb": "How much spring reverb is mixed in.",
};

// Shorter names for the narrow signal-chain blocks.
const CHAIN_NAMES = {
  "Single coil → humbucker": "SC → HB",
  "Humbucker → single coil": "HB → SC",
  "Digital compressor": "Digital comp",
  "CS compressor": "CS comp",
};

const SIDEBAR = { min: 200, max: 480, default: 290, collapseBelow: 150 };

const byId = (id) => document.getElementById(id);
const desktop = window.__TAURI__?.core;
const root = document.documentElement;

let state = { revision: -1, status: "connecting", detail: "Looking for the RP150…", banks: [], preset: null, globals: [] };
let values = new Map();
let selected = "amp";
let actionError = "";
let errorTimer = null;
let lastRead = null;
let closing = false;
let closeSnapshot = null;
let closeBusy = false;
let closeDeferred = false;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function svg(tag, attributes = {}) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
}

const paramKey = (id, position) => `${id}:${position}`;
const value = (id, position) => values.get(paramKey(id, position));

function presetKey(preset = state.preset) {
  return JSON.stringify([preset?.slot?.bank, preset?.slot?.index, preset?.name]);
}

function slotNumber(bank, index) {
  return String((index + (bank === 0 ? 51 : 1)) % 100).padStart(2, "0");
}

const connected = () => state.status === "connected" && !closing;
const editable = () => connected() && Boolean(state.preset?.slot);

/* Values and formatting follow gdigi's display rules for each RP150 range. */
function rangeFor(range, raw) {
  let current = range;
  while (current && (raw < current.min || raw > current.max)) current = current.extra;
  return current;
}

function rangeMax(range) {
  return Math.max(range.max, range.extra ? rangeMax(range.extra) : 0);
}

function format(range, raw) {
  if (raw === undefined) return { text: "—", unit: "" };
  const part = rangeFor(range, raw);
  if (!part) return { text: String(raw), unit: "" };
  if (part.labels) {
    const label = part.labels[raw - part.min];
    return { text: label === "RHold" ? "Hold" : label ?? String(raw), unit: "" };
  }
  let number = raw + (part.offset ?? 0);
  if (part.step) number *= part.step;
  let text = part.decimal ? number.toFixed(part.decimal) : String(Math.trunc(number));
  const bipolar = part.min + (part.offset ?? 0) < 0;
  if (bipolar && number > 0) text = `+${text}`;
  return { text, unit: part.suffix ?? "" };
}

function describe(range, raw) {
  const { text, unit } = format(range, raw);
  return unit ? `${text} ${unit}` : text;
}

function modelFor(block) {
  const code = value(block.type, block.position);
  return { code, model: block.models.find((model) => model.code === code) };
}

function modelName(block) {
  const { code, model } = modelFor(block);
  return code === undefined ? "—" : model?.name ?? `Model ${code}`;
}

function enabled(block) {
  if (block.key === "cab") {
    const code = value(block.type, block.position);
    return code === undefined ? undefined : code !== 570 && enabled(blockByKey.get("amp")) === true;
  }
  const on = shown(block.enable, block.position);
  return on === undefined ? undefined : on !== 0;
}

function shown(id, position) {
  const pending = optimistic.get(paramKey(id, position));
  return pending && pending.preset === presetKey() ? pending.value : value(id, position);
}

/* Requests run one at a time. Parameter edits coalesce: the latest value wins. */
let queue = Promise.resolve();
let queued = 0;
const pendingEdits = new Map();
const optimistic = new Map();
let editsScheduled = false;

// Dials wait briefly before sending a key or wheel edit. Flush them before anything that
// stores, discards or closes, so the last adjustment is never skipped.
const drafts = new Set();
function flushDrafts() {
  for (const flush of [...drafts]) flush();
}

async function settle() {
  flushDrafts();
  while (queued) await queue;
}

const PEDAL_CHANGED = "The pedal changed. Review the current preset and try again.";

function reportError(message) {
  actionError = message;
  clearTimeout(errorTimer);
  errorTimer = setTimeout(() => {
    actionError = "";
    showStatus();
  }, 8000);
  render();
}

function task(work) {
  queued += 1;
  showStatus();
  const run = queue.then(work);
  queue = run.catch(() => {}).finally(() => {
    queued -= 1;
    showStatus();
    if (closeDeferred && queued === 0) {
      closeDeferred = false;
      void requestClose();
    }
  });
  return run;
}

async function call(command, args = {}) {
  if (!desktop) throw new Error("Open the desktop app to connect to your RP150.");
  actionError = "";
  try {
    acceptSnapshot(await desktop.invoke(command, args));
  } catch (error) {
    reportError(String(error));
    throw error;
  } finally {
    render();
  }
}

function run(command, args) {
  return task(() => call(command, typeof args === "function" ? args() : args)).catch(() => {});
}

// Requests can wait behind others. Never store a sound other than the one the user was looking at.
function store(preset, args) {
  return task(() => {
    if (presetKey() !== preset) {
      reportError(PEDAL_CHANGED);
      throw PEDAL_CHANGED;
    }
    return call("save_preset", { revision: state.revision, ...args });
  });
}

function edit(id, position, requested, preset = presetKey()) {
  // An edit started on one preset never lands on another.
  if (!editable() || preset !== presetKey()) {
    render();
    return;
  }
  const key = paramKey(id, position);
  const entry = { id, position, value: requested, preset };
  pendingEdits.set(key, entry);
  optimistic.set(key, entry);
  render();
  if (editsScheduled) return;
  editsScheduled = true;
  task(async () => {
    editsScheduled = false;
    while (pendingEdits.size) {
      const [next] = pendingEdits.values();
      pendingEdits.delete(paramKey(next.id, next.position));
      if (next.preset !== presetKey() || closing) {
        optimistic.delete(paramKey(next.id, next.position));
        continue;
      }
      try {
        await call("edit_parameter", { revision: state.revision, id: next.id, position: next.position, value: next.value });
      } catch {
        pendingEdits.clear();
      } finally {
        if (optimistic.get(paramKey(next.id, next.position)) === next) optimistic.delete(paramKey(next.id, next.position));
      }
    }
    optimistic.clear();
    render();
  });
}

function toggleBlock(block) {
  const on = enabled(block);
  if (block.enable === null || on === undefined) return;
  edit(block.enable, block.position, on ? 0 : 1);
}

/* Status */
function showStatus() {
  const chip = byId("connection");
  chip.dataset.status = state.status;
  chip.textContent = { connecting: "Connecting…", connected: "Pedal connected · USB", disconnected: "Disconnected", paused: "Paused" }[state.status];
  const footer = document.querySelector(".app-footer");
  footer.dataset.status = state.status;
  footer.dataset.error = String(Boolean(actionError));
  const detail = actionError || (queued ? "Waiting for the pedal…" : state.detail);
  if (byId("status-detail").textContent !== detail) byId("status-detail").textContent = detail;
  // Kept out of the live region so screen readers don't announce every read.
  const read = byId("last-read");
  read.hidden = Boolean(actionError || queued || state.status !== "connected" || !lastRead);
  if (lastRead) {
    read.textContent = `Last read ${lastRead.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`;
  }
}

/* Preset list */
const rows = new Map();
let listSignature = "";
let lastSearch = "";
let lastSlot = "";

function drawPresetList() {
  const search = byId("search").value.trim().toLowerCase();
  const signature = JSON.stringify([state.banks, search]);
  if (signature !== listSignature) {
    listSignature = signature;
    const list = byId("preset-list");
    const focused = [...rows].find(([, row]) => row === document.activeElement)?.[0];
    const scroll = search === lastSearch ? list.scrollTop : 0;
    lastSearch = search;
    rows.clear();
    list.replaceChildren();
    let matches = 0;
    for (const bank of [...state.banks].sort((a, b) => b.bank - a.bank)) {
      const visible = bank.names
        .map((name, index) => ({ name, index, number: slotNumber(bank.bank, index) }))
        .filter((entry) => !search || `${entry.number} ${entry.name}`.toLowerCase().includes(search));
      if (!visible.length) continue;
      matches += visible.length;
      const heading = element("div", "bank-heading");
      heading.append(
        element("span", "micro", bank.bank === 1 ? "USER" : "FACTORY"),
        element("span", "mono", bank.bank === 1 ? "01–50 · editable" : "51–00 · read-only"),
      );
      list.append(heading);
      for (const { name, index, number } of visible) {
        const row = element("button", "prow");
        row.type = "button";
        row.append(element("span", "mono", number), element("span", "preset-label", name || "Unnamed preset"));
        row.addEventListener("click", () => choosePreset(bank.bank, index));
        rows.set(`${bank.bank}:${index}`, row);
        list.append(row);
      }
    }
    if (!matches) {
      list.append(element("p", "empty", state.banks.length ? "No matching presets." : "Presets appear when the pedal connects."));
    }
    list.scrollTop = scroll;
    if (focused) rows.get(focused)?.focus({ preventScroll: true });
  }

  const slot = state.preset?.slot;
  const key = slot ? `${slot.bank}:${slot.index}` : "";
  // One tab stop for the whole list; the arrow keys move within it.
  const tabStop = rows.has(key) ? key : rows.keys().next().value;
  for (const [id, row] of rows) {
    row.disabled = !connected();
    row.tabIndex = id === tabStop ? 0 : -1;
    const current = id === key;
    if (current) row.setAttribute("aria-current", "true");
    else row.removeAttribute("aria-current");
    const dirty = current && state.preset?.modified;
    const dot = row.querySelector(".dirty-dot");
    if (dirty && !dot) {
      const marker = element("span", "dirty-dot");
      marker.title = "Unsaved changes";
      row.append(marker);
    } else if (!dirty && dot) {
      dot.remove();
    }
  }
  if (key && key !== lastSlot && rows.has(key)) rows.get(key).scrollIntoView({ block: "nearest" });
  lastSlot = key;
}

/* Signal chain: built once, then updated in place so focus survives pedal refreshes. */
const blockViews = new Map();
const groupViews = [];

function buildChain() {
  const container = byId("chain-groups");
  for (const group of groups) {
    const section = element("section", `signal-group${group.core ? " core" : ""}`);
    const heading = element("div", "group-heading");
    const count = element("span", "caption");
    heading.append(element("span", "micro", group.label), count);
    const cards = element("div", "blocks");
    for (const key of group.keys) {
      const block = blockByKey.get(key);
      const core = coreKeys.has(key);
      const card = element("div", `block${core ? " core" : ""}`);
      const select = element("button", "bsel");
      select.type = "button";
      select.dataset.key = key;
      const cat = element("span", "block-cat", block.label);
      const model = element("span", "block-model");
      const summary = element("span", "block-summary");
      select.append(cat, model);
      if (core) select.append(summary);
      select.addEventListener("click", () => {
        selected = key;
        render();
        // In small windows the dials sit below the chain, out of sight.
        const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
        byId("parameters").scrollIntoView({ block: "nearest", behavior: calm ? "auto" : "smooth" });
      });
      const foot = element("div", "block-foot");
      const stateText = element("span", "block-state");
      const toggle = element("button", "toggle");
      toggle.type = "button";
      toggle.setAttribute("role", "switch");
      toggle.append(element("i"));
      toggle.addEventListener("click", () => toggleBlock(block));
      foot.append(core ? stateText : element("span"), block.enable === null ? element("span") : toggle);
      card.append(select, foot);
      cards.append(card);
      blockViews.set(key, { card, select, model, summary, stateText, toggle });
    }
    section.append(heading, cards);
    container.append(section);
    groupViews.push({ group, count });
  }
}

function blockSummary(block) {
  const { model } = modelFor(block);
  const param = model?.params.find((p) => shown(p.id, p.position) !== undefined);
  return param ? `${param.label} ${describe(param.values, shown(param.id, param.position))}` : "";
}

function drawChain() {
  for (const [key, view] of blockViews) {
    const block = blockByKey.get(key);
    const on = enabled(block);
    view.card.dataset.on = String(Boolean(on));
    view.card.dataset.selected = String(key === selected);
    view.select.setAttribute("aria-pressed", String(key === selected));
    view.select.setAttribute("aria-label", `${block.title}: ${modelName(block)}, ${on === undefined ? "unknown" : on ? "on" : "off"}`);
    const name = modelName(block);
    view.model.textContent = CHAIN_NAMES[name] ?? name;
    view.model.title = name;
    view.summary.textContent = blockSummary(block);
    view.stateText.textContent = on === undefined ? "—" : key === "cab" && modelFor(block).code === 570 ? "Direct" : on ? "On" : "Off";
    view.toggle.hidden = on === undefined;
    view.toggle.setAttribute("aria-checked", String(Boolean(on)));
    view.toggle.setAttribute("aria-label", `Turn ${block.title} ${on ? "off" : "on"}`);
    view.toggle.disabled = !editable();
  }
  for (const { group, count } of groupViews) {
    const states = group.keys.map((key) => enabled(blockByKey.get(key)));
    count.textContent = state.preset ? `${states.filter(Boolean).length} of ${states.length} on` : "";
  }
}

/* Dials */
let lastPageWheel = -Infinity;
document.querySelector(".editor").addEventListener("wheel", () => { lastPageWheel = performance.now(); }, { passive: true });

function knob(param, block) {
  const { id, position, label, values: range } = param;
  const card = element("div", "knob");
  const name = element("span", "knob-name", label);
  if (range.labels && !range.extra) {
    card.classList.add("choice");
    const select = element("select", "select");
    select.setAttribute("aria-label", `${block.title} ${label}`);
    range.labels.forEach((text, index) => {
      const option = element("option", "", text);
      option.value = String(range.min + index);
      select.append(option);
    });
    select.addEventListener("change", () => edit(id, position, Number(select.value)));
    card.append(select, name);
    return {
      card,
      refresh() {
        const raw = shown(id, position);
        if (raw !== undefined) select.value = String(raw);
        select.disabled = !editable();
      },
    };
  }

  const min = range.min;
  const max = rangeMax(range);
  const arcLength = 117.8;
  const graphic = svg("svg", { width: 64, height: 64, viewBox: "0 0 64 64", "aria-hidden": "true" });
  graphic.append(
    svg("circle", { class: "track", cx: 32, cy: 32, r: 25, "stroke-dasharray": `${arcLength} 200`, transform: "rotate(135 32 32)" }),
  );
  const arc = svg("circle", { class: "arc", cx: 32, cy: 32, r: 25, transform: "rotate(135 32 32)" });
  const text = svg("text", { class: "knob-value", x: 32, y: 37, "text-anchor": "middle" });
  graphic.append(arc, text);
  const unit = element("span", "knob-unit");
  card.append(graphic, name, unit);
  card.setAttribute("role", "slider");
  card.tabIndex = 0;
  card.setAttribute("aria-label", `${block.title} ${label}`);
  card.setAttribute("aria-valuemin", String(min));
  card.setAttribute("aria-valuemax", String(max));
  card.title = `${label} · drag, scroll or use the arrow keys`;

  let drag = null;
  let draft = null;
  let draftPreset = null;
  let commitTimer = null;
  let wheelTravel = 0;
  // Frequency settings span thousands of steps, so the coarse controls scale with the range.
  const wheelStep = Math.max(1, Math.round((max - min) / 100));
  const pageStep = Math.max(10, Math.round((max - min) / 10));
  const current = () => draft ?? shown(id, position) ?? min;
  const paint = (raw) => {
    const { text: display, unit: suffix } = format(range, raw);
    text.textContent = display;
    unit.textContent = suffix;
    const fraction = raw === undefined || max === min ? 0 : (raw - min) / (max - min);
    arc.setAttribute("stroke-dasharray", `${(arcLength * fraction).toFixed(1)} 200`);
    if (raw !== undefined) card.setAttribute("aria-valuenow", String(raw));
    card.setAttribute("aria-valuetext", describe(range, raw));
  };
  const clamp = (raw) => Math.min(max, Math.max(min, Math.round(raw)));
  const commit = () => {
    clearTimeout(commitTimer);
    drafts.delete(commit);
    const requested = draft;
    draft = null;
    card.dataset.pending = "false";
    if (requested !== null && requested !== shown(id, position)) edit(id, position, requested, draftPreset);
    paint(shown(id, position));
  };
  const commitSoon = () => {
    clearTimeout(commitTimer);
    drafts.add(commit);
    commitTimer = setTimeout(commit, 250);
  };
  const discard = () => {
    clearTimeout(commitTimer);
    drafts.delete(commit);
    drag = null;
    draft = null;
    card.dataset.pending = "false";
  };
  const preview = (raw) => {
    if (draft === null) draftPreset = presetKey();
    draft = clamp(raw);
    card.dataset.pending = "true";
    paint(draft);
  };

  card.addEventListener("pointerdown", (event) => {
    if (!editable() || event.button !== 0) return;
    card.setPointerCapture(event.pointerId);
    card.focus({ preventScroll: true });
    clearTimeout(commitTimer);
    drafts.delete(commit);
    drag = { y: event.clientY, start: current(), fine: event.shiftKey };
    if (draft === null) draftPreset = presetKey();
  });
  card.addEventListener("pointermove", (event) => {
    if (!drag) return;
    if (event.shiftKey !== drag.fine) drag = { y: event.clientY, start: current(), fine: event.shiftKey };
    const span = drag.fine ? 600 : 180;
    preview(drag.start + ((drag.y - event.clientY) / span) * (max - min));
  });
  const release = () => {
    if (!drag) return;
    drag = null;
    commit();
  };
  card.addEventListener("pointerup", release);
  card.addEventListener("pointercancel", release);
  card.addEventListener("wheel", (event) => {
    // Scrolling the page must not change the sound when a dial passes under the pointer.
    if (!editable() || performance.now() - lastPageWheel < 250) return;
    // Shift turns vertical scrolling into horizontal on some systems.
    const delta = event.deltaY || (event.shiftKey ? event.deltaX : 0);
    if (!delta) return;
    event.preventDefault();
    event.stopPropagation();
    // Touchpads send many small deltas; a mouse wheel sends one large one per notch.
    if (Math.sign(delta) !== Math.sign(wheelTravel)) wheelTravel = 0;
    wheelTravel += event.deltaMode ? Math.sign(delta) * 30 : delta;
    if (Math.abs(wheelTravel) < 30) return;
    wheelTravel = 0;
    preview(current() - Math.sign(delta) * wheelStep * (event.shiftKey ? 10 : 1));
    commitSoon();
  }, { passive: false });
  card.addEventListener("keydown", (event) => {
    if (!editable()) return;
    const step = event.shiftKey ? 10 : 1;
    const next = {
      ArrowUp: current() + step, ArrowRight: current() + step,
      ArrowDown: current() - step, ArrowLeft: current() - step,
      PageUp: current() + pageStep, PageDown: current() - pageStep, Home: min, End: max,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    preview(next);
    commitSoon();
  });

  return {
    card,
    refresh() {
      card.setAttribute("aria-disabled", String(!editable()));
      if ((drag || draft !== null) && draftPreset === presetKey()) return;
      if (drag || draft !== null) discard();
      paint(shown(id, position));
    },
  };
}

let detailKey = "";
let knobViews = [];

function drawDetails() {
  const block = blockByKey.get(selected);
  const on = enabled(block);
  const { code, model } = modelFor(block);
  byId("effect-title").textContent = block.title.toUpperCase();
  byId("model-name").textContent = modelName(block);
  const chip = byId("effect-state");
  chip.hidden = on === undefined;
  chip.textContent = on ? "On" : "Bypassed";
  chip.className = `chip${on ? " chip-green" : ""}`;

  const select = byId("model-select");
  const optionsKey = JSON.stringify([block.key, code]);
  if (select.dataset.key !== optionsKey) {
    select.dataset.key = optionsKey;
    select.replaceChildren(...block.models.map((item) => {
      const option = element("option", "", item.name);
      option.value = String(item.code);
      return option;
    }));
    if (code !== undefined && !model) {
      const option = element("option", "", `Model ${code}`);
      option.value = String(code);
      select.prepend(option);
    }
    select.setAttribute("aria-label", `${block.title} model`);
  }
  select.value = String(shown(block.type, block.position) ?? "");
  select.disabled = !editable() || code === undefined;

  const params = (model?.params ?? []).filter((param) => value(param.id, param.position) !== undefined);
  // Same block, model and settings: update the dials in place so focus survives pedal refreshes.
  const key = JSON.stringify([selected, code, params.map((param) => paramKey(param.id, param.position)), Boolean(state.preset)]);
  if (key !== detailKey) {
    detailKey = key;
    knobViews = params.map((param) => knob(param, block));
    const container = byId("parameters");
    container.replaceChildren(...knobViews.map(({ card }) => card));
    if (!params.length) {
      container.append(element("p", "empty-detail", !state.preset
        ? "Connect the pedal to read effect settings."
        : model ? "This model has no adjustable settings." : "This model is not in the editor's RP150 catalog yet."));
    }
    const help = params
      .map((param) => [param.label, HELP[`${block.key}.${param.label}`]])
      .filter(([, text]) => text);
    if (block.key === "pickup" && state.preset) help.push(["Model", HELP["pickup.Model"]]);
    byId("help").replaceChildren(...help.map(([label, text]) => {
      const item = element("div");
      item.append(element("strong", "", label), element("span", "subtle", text));
      return item;
    }));
    byId("help-section").hidden = !help.length;
    byId("knob-hint").hidden = !knobViews.length;
  }
  byId("parameters").dataset.on = String(Boolean(on));
  for (const view of knobViews) view.refresh();
}

/* Preset column */
let levelViews = [];
function buildLevels() {
  levelViews = levels.map((level) => {
    const wrap = element("div", "level");
    const head = element("div", "level-head");
    const label = element("label", "subtle", level.label);
    const output = element("output");
    const slider = element("input");
    slider.type = "range";
    slider.id = `level-${level.position}`;
    slider.min = String(level.values.min);
    slider.max = String(rangeMax(level.values));
    label.htmlFor = slider.id;
    head.append(label, output);
    wrap.append(head, slider);
    let dragging = false;
    let startPreset = null;
    slider.addEventListener("pointerdown", () => {
      dragging = true;
      startPreset = presetKey();
      // Releasing at the original value fires no change event. When one does fire, it comes first.
      const release = () => setTimeout(() => {
        dragging = false;
        startPreset = null;
        refresh();
      });
      window.addEventListener("pointerup", release, { once: true });
      window.addEventListener("pointercancel", release, { once: true });
    });
    slider.addEventListener("input", () => { output.textContent = slider.value; });
    slider.addEventListener("change", () => {
      dragging = false;
      edit(level.id, level.position, Number(slider.value), startPreset ?? presetKey());
      startPreset = null;
    });
    byId("levels").append(wrap);
    function refresh() {
      const raw = shown(level.id, level.position);
      wrap.hidden = raw === undefined && Boolean(state.preset);
      slider.disabled = !editable() || raw === undefined;
      if (dragging) return;
      slider.value = String(raw ?? level.values.min);
      output.textContent = raw === undefined ? "—" : String(raw);
    }
    return { refresh };
  });
}

function expressionTarget(packed) {
  if (packed === undefined) return "—";
  if (packed === 0) return "Nothing";
  const position = packed >> 16;
  const id = packed & 0xffff;
  if (id === 132 && position === 3) return "Wah position";
  for (const block of blocks) {
    if (block.enable === id && block.position === position) return `${block.title} on/off`;
    for (const model of block.models) {
      const param = model.params.find((p) => p.id === id && p.position === position);
      if (param) return `${block.title} ${param.label.toLowerCase()}`;
    }
  }
  const level = levels.find((item) => item.id === id && item.position === position);
  return level ? level.label : `Parameter ${id}`;
}

function drawSide() {
  for (const view of levelViews) view.refresh();
  byId("exp-target").textContent = expressionTarget(value(8194, 20));
  const heel = value(8195, 20);
  const toe = value(8196, 20);
  byId("exp-range").textContent = heel === undefined || toe === undefined ? "—" : `${heel} → ${toe}`;
}

/* Drums and tuner bar */
const TUNING_REFERENCE = 12288;
// The pedal stores the three dropped tunings below A = 427 Hz.
const TUNINGS = ["A = G♭ (drop 3)", "A = G (drop 2)", "A = A♭ (drop 1)",
  ...Array.from({ length: 27 }, (_, index) => `A = ${427 + index} Hz`)];
const globalValue = (id) => state.globals?.find((param) => param.id === id && param.position === 0)?.value;

const tuningSelect = byId("tuning-reference");
tuningSelect.replaceChildren(...TUNINGS.map((label, index) => new Option(label, String(index))));
tuningSelect.addEventListener("change", () => {
  const value = Number(tuningSelect.value);
  task(() => call("set_global", { id: TUNING_REFERENCE, value })).catch(() => {});
});

// Any request ends the pedal's tuner and bypass, so the editor steps aside while tuning.
const pauseButton = byId("pause");
function togglePause() {
  const paused = state.status === "paused";
  if (!paused && !connected()) return;
  run(paused ? "resume" : "pause");
}
pauseButton.addEventListener("click", togglePause);

function drawTransport() {
  const paused = state.status === "paused";
  document.querySelector(".transport").dataset.paused = String(paused);
  pauseButton.textContent = paused ? "Resume editing" : "Tune on pedal";
  pauseButton.classList.toggle("primary", paused);
  pauseButton.disabled = closing || (!paused && !connected());
  byId("tuner-hint").textContent = paused
    ? "Hold both footswitches on the pedal to tune · Resume when you’re done"
    : "Pauses the editor so the pedal’s tuner and bypass work";
  const reference = globalValue(TUNING_REFERENCE);
  tuningSelect.disabled = !connected() || reference === undefined;
  tuningSelect.value = reference === undefined ? "" : String(reference);
}

/* Header */
function drawHeader() {
  const preset = state.preset;
  const slot = preset?.slot;
  const user = slot?.bank === 1;
  byId("preset-number").textContent = slot ? slotNumber(slot.bank, slot.index) : "—";
  byId("rail-number").textContent = slot ? slotNumber(slot.bank, slot.index) : "";
  byId("preset-name").textContent = preset?.name || (state.status === "connecting" ? "Connecting to RP150…" : "No preset loaded");
  byId("bank-chip").hidden = !slot;
  byId("bank-chip").textContent = user ? "User" : "Factory";
  byId("modified").hidden = !preset?.modified;
  const active = blocks.filter((block) => enabled(block)).length;
  byId("preset-meta").textContent = preset
    ? `${active} of ${blocks.length} blocks on · Click a block to edit it, use its switch to turn it on or off.`
    : state.detail;
  byId("revert").disabled = !editable() || !preset?.modified;
  byId("rename").disabled = !editable();
  byId("store-new").disabled = !editable();
  const storeButton = byId("store");
  storeButton.textContent = user ? `Store to ${slotNumber(1, slot.index)}` : "Store as user preset…";
  storeButton.disabled = !editable() || (user && !preset.modified);
  byId("read-all").disabled = !connected();
}

function render() {
  drawHeader();
  showStatus();
  drawPresetList();
  drawChain();
  drawDetails();
  drawSide();
  drawTransport();
}

function acceptSnapshot(snapshot) {
  if (snapshot.revision <= state.revision) return;
  const changedSound = presetKey(snapshot.preset) !== presetKey();
  if (snapshot.status !== state.status) actionError = "";
  state = snapshot;
  values = new Map((snapshot.preset?.parameters ?? []).map((param) => [paramKey(param.id, param.position), param.value]));
  if (changedSound) {
    pendingEdits.clear();
    optimistic.clear();
  }
  if (snapshot.status === "connected") lastRead = new Date();
  if (storeDialog.open) updateStoreNote();
  render();
}

/* Dialogs */
function confirmAction(title, text, confirmLabel) {
  const dialog = byId("confirm-dialog");
  if (document.querySelector("dialog[open]")) return Promise.resolve(false);
  byId("confirm-title").textContent = title;
  byId("confirm-text").textContent = text;
  byId("confirm-ok").textContent = confirmLabel;
  dialog.returnValue = "cancel";
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.addEventListener("close", () => resolve(dialog.returnValue === "confirm"), { once: true });
  });
}

async function choosePreset(bank, index) {
  if (!connected()) return;
  const slot = state.preset?.slot;
  if (slot?.bank === bank && slot.index === index) return;
  await settle();
  if (!connected()) return;
  const before = presetKey();
  const modified = Boolean(state.preset?.modified);
  if (modified) {
    const ok = await confirmAction(
      "Discard live edits?",
      `Loading another preset discards the unsaved changes to ${state.preset.name || "the current preset"}.`,
      "Discard and load",
    );
    if (!ok) return;
    if (presetKey() !== before) {
      reportError(PEDAL_CHANGED);
      return;
    }
  }
  // Only discard the edits the user agreed to discard.
  return run("load_preset", () => ({
    revision: state.revision, bank, index, discard: modified && presetKey() === before,
  }));
}

async function revert() {
  await settle();
  const slot = state.preset?.slot;
  if (!editable() || !slot || !state.preset.modified) return;
  const before = presetKey();
  const ok = await confirmAction(
    "Revert to the stored preset?",
    `This discards the live changes to ${state.preset.name || "this preset"} and reloads it from the pedal.`,
    "Revert",
  );
  if (!ok) return;
  if (presetKey() !== before) {
    reportError(PEDAL_CHANGED);
    return;
  }
  return run("load_preset", () => ({ revision: state.revision, bank: slot.bank, index: slot.index, discard: presetKey() === before }));
}

const storeDialog = byId("store-dialog");
const storeSlot = byId("store-slot");
const storeName = byId("store-name");
let storeBusy = false;
let storePreset = null;

function userBank() {
  return state.banks.find((bank) => bank.bank === 1);
}

function fillSlots(select, chosen, available = true) {
  const bank = available ? userBank() : undefined;
  const placeholder = element("option", "", bank ? "Choose a user slot…" : "Saving is unavailable");
  placeholder.value = "";
  placeholder.disabled = true;
  select.replaceChildren(placeholder);
  for (const [index, name] of (bank?.names ?? []).entries()) {
    const option = element("option", "", `User ${slotNumber(1, index)} · ${name || "Unnamed preset"}`);
    option.value = String(index);
    select.append(option);
  }
  select.value = bank && chosen !== undefined ? String(chosen) : "";
  return Boolean(bank);
}

function updateStoreNote() {
  const option = storeSlot.selectedOptions[0];
  const slot = state.preset?.slot;
  const same = slot?.bank === 1 && option?.value === String(slot.index);
  // The dialog describes the sound it was opened for; a footswitch may have changed it since.
  const stale = !storeBusy && storePreset !== presetKey();
  byId("store-note").textContent = stale
    ? "The pedal changed while this was open. Cancel and review the current preset before storing."
    : !option?.value
    ? "Choose the user slot to store into."
    : same ? `Stores the current sound in ${option.textContent.split(" · ")[0]}.` : `Replaces ${option.textContent} on the pedal.`;
  byId("store-submit").disabled = storeBusy || stale || !option?.value || !storeName.value.trim();
}

function openStore({ title, text, slot, focusName }) {
  if (!editable() || storeDialog.open) return;
  flushDrafts();
  storePreset = presetKey();
  byId("store-title").textContent = title;
  byId("store-text").textContent = text;
  storeName.value = state.preset?.name ?? "";
  fillSlots(storeSlot, slot);
  byId("store-error").hidden = true;
  updateStoreNote();
  storeDialog.showModal();
  if (focusName || slot !== undefined) {
    storeName.focus();
    storeName.select();
  } else {
    storeSlot.focus();
  }
}

async function storeCurrent() {
  const slot = state.preset?.slot;
  if (!editable()) return;
  if (slot?.bank === 1) {
    const preset = presetKey();
    await settle();
    if (!connected()) return;
    if (presetKey() !== preset) {
      reportError(PEDAL_CHANGED);
      return;
    }
    if (!state.preset.modified) return;
    return store(preset, { index: slot.index }).catch(() => {});
  }
  openStore({ title: "Store as user preset", text: "Factory presets are read-only. Choose a user slot for this sound.", slot: undefined });
}

storeSlot.addEventListener("change", updateStoreNote);
storeName.addEventListener("input", () => {
  const cleaned = storeName.value.replace(/[^\x20-\x7e]/g, "");
  if (cleaned !== storeName.value) storeName.value = cleaned;
  updateStoreNote();
});
byId("store-cancel").addEventListener("click", () => storeDialog.close());
storeDialog.addEventListener("cancel", (event) => { if (storeBusy) event.preventDefault(); });
byId("store-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (storeBusy || !storeSlot.value || !storeName.value.trim() || storePreset !== presetKey()) return;
  storeBusy = true;
  updateStoreNote();
  byId("store-error").hidden = true;
  const index = Number(storeSlot.value);
  const name = storeName.value.trim();
  try {
    await store(storePreset, { index, name });
    storeDialog.close();
  } catch (error) {
    byId("store-error").textContent = String(error);
    byId("store-error").hidden = false;
    fillSlots(storeSlot, index);
  } finally {
    storeBusy = false;
    updateStoreNote();
  }
});

/* Closing with unsaved edits */
const closeDialog = byId("close-dialog");
const saveSlot = byId("save-slot");

function showCloseError(message) {
  const error = byId("close-error");
  error.textContent = message;
  error.hidden = !message;
}

function updateSaveTarget() {
  const destination = saveSlot.selectedOptions[0];
  const available = Boolean(destination?.value);
  byId("save-target-note").textContent = available
    ? `Saving replaces ${destination.textContent} on the pedal.`
    : "Choose a user slot to save this preset.";
  byId("save-and-close").disabled = closeBusy || !available;
}

function populateSaveSlots(snapshot) {
  closeSnapshot = snapshot;
  const slot = snapshot?.preset?.slot;
  const usable = snapshot?.status === "connected" && Boolean(slot)
    && fillSlots(saveSlot, slot.bank === 1 ? slot.index : undefined);
  if (!usable) fillSlots(saveSlot, undefined, false);
  saveSlot.disabled = closeBusy || !usable;
  updateSaveTarget();
}

async function finishClose() {
  await desktop.invoke("finish_close");
}

async function requestClose() {
  if (closing) return;
  flushDrafts();
  if (queued) {
    closeDeferred = true;
    return;
  }
  closing = true;
  for (const dialog of [byId("confirm-dialog"), storeDialog]) if (dialog.open) dialog.close("cancel");
  render();
  let inspectionError = "";
  try {
    acceptSnapshot(await desktop.invoke("inspect_close"));
    if (!state.preset?.modified) {
      await finishClose();
      return;
    }
  } catch (error) {
    inspectionError = String(error);
  }
  byId("close-description").textContent = state.preset?.modified
    ? `The pedal has unsaved changes to ${state.preset.name || "the current preset"}. Closing without saving leaves those changes in the pedal’s edit buffer.`
    : "The editor could not check whether the pedal has unsaved changes.";
  populateSaveSlots(inspectionError || !state.preset?.modified ? null : state);
  showCloseError(inspectionError);
  closeDialog.showModal();
}

function setCloseBusy(busy) {
  closeBusy = busy;
  byId("cancel-close").disabled = busy;
  byId("close-without-saving").disabled = busy;
  saveSlot.disabled = busy || saveSlot.options.length <= 1;
  updateSaveTarget();
}

saveSlot.addEventListener("change", updateSaveTarget);
byId("cancel-close").addEventListener("click", () => {
  closing = false;
  closeDialog.close();
  render();
});
closeDialog.addEventListener("cancel", (event) => {
  if (closeBusy) event.preventDefault();
  else {
    closing = false;
    render();
  }
});
byId("close-without-saving").addEventListener("click", async () => {
  setCloseBusy(true);
  try {
    await finishClose();
  } catch (error) {
    showCloseError(String(error));
    setCloseBusy(false);
  }
});
closeDialog.querySelector("form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (closeBusy || !saveSlot.value || !closeSnapshot) return;
  setCloseBusy(true);
  showCloseError("");
  try {
    acceptSnapshot(await desktop.invoke("save_preset", { revision: closeSnapshot.revision, index: Number(saveSlot.value) }));
    await finishClose();
  } catch (error) {
    try {
      acceptSnapshot(await desktop.invoke("inspect_close"));
      populateSaveSlots(state.preset?.modified ? state : null);
    } catch {
      populateSaveSlots(null);
    }
    showCloseError(String(error));
    setCloseBusy(false);
  }
});

/* Sidebar: drag the handle to resize, drag it far left or press Ctrl+B to collapse. */
const handle = byId("sidebar-resize");

function sidebarWidth() {
  return byId("sidebar").getBoundingClientRect().width;
}

function maxSidebar() {
  return Math.max(SIDEBAR.min, Math.min(SIDEBAR.max, window.innerWidth * 0.5));
}

function setSidebarWidth(width, save = true) {
  const clamped = Math.round(Math.min(maxSidebar(), Math.max(SIDEBAR.min, width)));
  root.style.setProperty("--sidebar-width", `${clamped}px`);
  handle.setAttribute("aria-valuenow", String(clamped));
  handle.setAttribute("aria-valuemin", String(SIDEBAR.min));
  handle.setAttribute("aria-valuemax", String(Math.round(maxSidebar())));
  if (save) localStorage.setItem("rp150-sidebar-width", String(clamped));
}

function setCollapsed(collapsed, focusTarget = true) {
  if (collapsed) root.dataset.sidebar = "collapsed";
  else delete root.dataset.sidebar;
  localStorage.setItem("rp150-sidebar-collapsed", String(collapsed));
  const label = collapsed ? "Show presets" : "Hide presets";
  const toggle = byId("sidebar-toggle");
  toggle.setAttribute("aria-expanded", String(!collapsed));
  toggle.setAttribute("aria-label", label);
  toggle.title = `${label} (${MOD}B)`;
  if (focusTarget) (collapsed ? byId("sidebar-rail") : byId("search")).focus({ preventScroll: true });
}

const isCollapsed = () => root.dataset.sidebar === "collapsed";

handle.addEventListener("pointerdown", (event) => {
  if (event.button !== 0) return;
  event.preventDefault();
  handle.setPointerCapture(event.pointerId);
  handle.dataset.dragging = "true";
  document.body.dataset.resizing = "true";
  const start = { x: event.clientX, width: sidebarWidth() };
  const listening = new AbortController();
  const move = (moveEvent) => {
    const width = start.width + moveEvent.clientX - start.x;
    if (width < SIDEBAR.collapseBelow) {
      // Expanding again restores the width from before this drag.
      setSidebarWidth(start.width, false);
      if (!isCollapsed()) setCollapsed(true, false);
    } else {
      if (isCollapsed()) setCollapsed(false, false);
      setSidebarWidth(width, false);
    }
  };
  const end = () => {
    listening.abort();
    delete handle.dataset.dragging;
    delete document.body.dataset.resizing;
    if (!isCollapsed()) setSidebarWidth(sidebarWidth());
    else byId("sidebar-rail").focus({ preventScroll: true });
  };
  handle.addEventListener("pointermove", move, { signal: listening.signal });
  handle.addEventListener("pointerup", end, { signal: listening.signal });
  handle.addEventListener("pointercancel", end, { signal: listening.signal });
});
handle.addEventListener("dblclick", () => setSidebarWidth(SIDEBAR.default));
handle.addEventListener("keydown", (event) => {
  const step = event.shiftKey ? 48 : 16;
  const actions = {
    ArrowLeft: () => setSidebarWidth(sidebarWidth() - step),
    ArrowRight: () => setSidebarWidth(sidebarWidth() + step),
    Home: () => setSidebarWidth(SIDEBAR.min),
    End: () => setSidebarWidth(maxSidebar()),
    Enter: () => setCollapsed(true),
  };
  if (!actions[event.key]) return;
  event.preventDefault();
  actions[event.key]();
});
window.addEventListener("resize", () => {
  if (sidebarWidth() > maxSidebar() && !isCollapsed()) setSidebarWidth(maxSidebar(), false);
});
byId("sidebar-toggle").addEventListener("click", () => setCollapsed(!isCollapsed()));
byId("sidebar-collapse").addEventListener("click", () => setCollapsed(true));
byId("sidebar-rail").addEventListener("click", () => setCollapsed(false));

/* Theme */
const themeButton = byId("theme");
function setTheme(theme) {
  root.dataset.theme = theme;
  const next = theme === "light" ? "dark" : "light";
  themeButton.setAttribute("aria-label", `Switch to ${next} theme`);
  themeButton.title = `Switch to ${next} theme`;
  byId("theme-icon").setAttribute("d", theme === "light"
    ? "M13.5 9.5A5.5 5.5 0 0 1 6.5 2.5a5.5 5.5 0 1 0 7 7z"
    : "M8 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM8 1v1.5M8 13.5V15M1 8h1.5M13.5 8H15M3 3l1 1M12 12l1 1M3 13l1-1M12 4l1-1");
}
themeButton.addEventListener("click", () => {
  const next = root.dataset.theme === "light" ? "dark" : "light";
  setTheme(next);
  localStorage.setItem("rp150-theme", next);
});

/* Controls and keyboard */
byId("search").addEventListener("input", drawPresetList);
byId("search").addEventListener("keydown", (event) => {
  const [first] = rows.values();
  if (event.key === "Enter" && event.target.value.trim()) {
    if (first && !first.disabled) first.click();
  } else if (event.key === "ArrowDown" && first) {
    event.preventDefault();
    first.focus();
  } else if (event.key === "Escape" && event.target.value) {
    event.preventDefault();
    event.target.value = "";
    drawPresetList();
  }
});
byId("preset-list").addEventListener("keydown", (event) => {
  const list = [...rows.values()];
  const index = list.indexOf(event.target);
  const next = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: list.length - 1 }[event.key];
  if (index < 0 || next === undefined) return;
  event.preventDefault();
  if (next < 0) byId("search").focus();
  else list[next]?.focus();
});
byId("model-select").addEventListener("change", (event) => {
  const block = blockByKey.get(selected);
  edit(block.type, block.position, Number(event.target.value));
});
byId("revert").addEventListener("click", revert);
byId("rename").addEventListener("click", () => {
  const slot = state.preset?.slot;
  openStore({
    title: "Rename preset",
    text: "Stores this preset, including any live changes, under the new name.",
    slot: slot?.bank === 1 ? slot.index : undefined,
    focusName: true,
  });
});
byId("store").addEventListener("click", storeCurrent);
byId("store-new").addEventListener("click", () => openStore({
  title: "Store as user preset",
  text: "Saves the current sound, including live changes, to a user slot.",
  slot: undefined,
  focusName: true,
}));
byId("read-all").addEventListener("click", () => run("refresh"));
byId("about").addEventListener("click", async () => {
  byId("about-dialog").showModal();
  if (desktop) byId("about-version").textContent = await desktop.invoke("app_version").catch(() => "—");
});

document.addEventListener("keydown", (event) => {
  if (document.querySelector("dialog[open]")) return;
  const target = event.target;
  const typing = target.matches?.("input, select, textarea");
  const mod = event.ctrlKey || event.metaKey;
  if (mod && event.key.toLowerCase() === "s") {
    event.preventDefault();
    if (!event.repeat) void storeCurrent();
  } else if (mod && event.key.toLowerCase() === "t") {
    event.preventDefault();
    if (!event.repeat) togglePause();
  } else if (mod && event.key.toLowerCase() === "b") {
    event.preventDefault();
    if (!event.repeat) setCollapsed(!isCollapsed());
  } else if (mod && event.key.toLowerCase() === "f") {
    event.preventDefault();
    if (isCollapsed()) setCollapsed(false, false);
    byId("search").focus();
    byId("search").select();
  } else if (event.key === " " && !mod && !typing) {
    const onBlock = target.matches?.(".bsel, .knob");
    if (target !== document.body && !onBlock) return;
    event.preventDefault();
    if (!event.repeat) toggleBlock(blockByKey.get(target.dataset?.key ?? selected));
  }
});

/* Start */
if (MOD !== "Ctrl+") {
  document.querySelectorAll("[title*='Ctrl+']").forEach((node) => { node.title = node.title.replaceAll("Ctrl+", MOD); });
  const help = document.querySelector(".footer-help");
  help.textContent = help.textContent.replaceAll("Ctrl+", MOD);
}
buildChain();
buildLevels();
setTheme(root.dataset.theme === "light" ? "light" : "dark");
setCollapsed(isCollapsed(), false);
setSidebarWidth(parseFloat(getComputedStyle(root).getPropertyValue("--sidebar-width")) || SIDEBAR.default, false);
render();

if (desktop) {
  const channel = new desktop.Channel();
  channel.onmessage = (update) => {
    if (update.kind === "snapshot") acceptSnapshot(update.snapshot);
    if (update.kind === "close_requested") void requestClose();
  };
  desktop.invoke("subscribe", { channel }).catch((error) => {
    state = { ...state, status: "disconnected" };
    actionError = String(error);
    render();
  });
} else {
  state = { ...state, status: "disconnected", detail: "Open the desktop app to connect to your RP150." };
  render();
}
