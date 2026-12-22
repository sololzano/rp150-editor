// RP150 Editor — Copyright (C) 2026 sololzano
// SPDX-License-Identifier: GPL-3.0-only

import { test as base, expect } from "@playwright/test";

const USER = 1;
const FACTORY = 0;
const PRESET_LEVEL = { id: 2626, position: 18 };

// Every test starts connected on user preset 03, and fails on any script error.
const test = base.extend({
  query: ["", { option: true }],
  theme: ["dark", { option: true }],
  page: async ({ page, query, theme }, use) => {
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.addInitScript((value) => localStorage.setItem("rp150-theme", value), theme);
    await page.goto(`/${query}`);
    await expect(page.locator("#connection")).toHaveText(query ? "Disconnected" : "Pedal connected · USB");
    await use(page);
    expect(errors).toEqual([]);
  },
});

const sent = (page, command) =>
  page.evaluate((name) => pedal.log.filter((entry) => entry.command === name).map((entry) => entry.args), command);
const edits = async (page) => (await sent(page, "edit_parameter")).map((args) => args.value);
const footswitch = (page, bank, index) => page.evaluate(([b, i]) => pedal.footswitch(b, i), [bank, index]);
const setLatency = (page, ms) => page.evaluate((value) => { pedal.latency = value; }, ms);
const makeUnsaved = (page) => page.evaluate(({ id, position }) => pedal.turnKnob(id, position, 50), PRESET_LEVEL);
const block = (page, key) => page.locator(`[data-key=${key}]`);
const toggle = (page, title) => page.getByRole("switch", { name: new RegExp(`Turn ${title} `) });
const dial = (page) => page.locator(".knob").first();
const presetRow = (page, number) => page.locator(".prow", { hasText: number }).first();
// Long enough for a delayed dial edit (250 ms) and its reply. Used to show that nothing more happens.
const quiet = (page) => page.waitForTimeout(500);

async function startDrag(page, locator, dx, dy) {
  const box = await locator.boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 5 });
}

test.describe("storing", () => {
  test("a footswitch change blocks an open store dialog", async ({ page }) => {
    await page.click("#rename");
    await page.fill("#store-name", "NEWNAME");
    await footswitch(page, USER, 9);
    await expect(page.locator("#store-submit")).toBeDisabled();
    await expect(page.locator("#store-note")).toContainText("The pedal changed");
    await page.press("#store-name", "Enter");
    await quiet(page);
    expect(await sent(page, "save_preset")).toEqual([]);
  });

  test("a waiting store is dropped when the preset changes", async ({ page }) => {
    await makeUnsaved(page);
    await setLatency(page, 300);
    await page.click("#read-all");
    await page.keyboard.press("Control+s");
    await footswitch(page, USER, 9);
    await expect(page.locator("#status-detail")).toContainText("The pedal changed");
    await quiet(page);
    expect(await sent(page, "save_preset")).toEqual([]);
  });

  test("storing right after a key edit includes it", async ({ page }) => {
    await dial(page).focus();
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("Control+s");
    await expect.poll(() => page.evaluate(() => pedal.log.map((entry) => entry.command)))
      .toEqual(["edit_parameter", "save_preset"]);
  });

  test("rename", async ({ page }) => {
    await page.click("#rename");
    await page.fill("#store-name", "NEW");
    await page.keyboard.press("Enter");
    await expect(page.locator("#preset-name")).toHaveText("NEW");
    await expect(page.locator("#store-dialog")).toBeHidden();
  });

  test("a factory preset is stored to a chosen user slot", async ({ page }) => {
    await footswitch(page, FACTORY, 4);
    await page.keyboard.press("Control+s");
    await page.selectOption("#store-slot", "6");
    await page.click("#store-submit");
    await expect(page.locator("#preset-number")).toHaveText("07");
    expect((await sent(page, "save_preset")).map((args) => args.index)).toEqual([6]);
  });
});

test.describe("closing", () => {
  test("closing right after a key edit asks to save", async ({ page }) => {
    await dial(page).focus();
    await page.keyboard.press("ArrowUp");
    await page.evaluate(() => pedal.requestClose());
    await expect(page.locator("#close-dialog")).toBeVisible();
    expect(await page.evaluate(() => pedal.closed)).toBe(false);
  });

  test("save and close", async ({ page }) => {
    await makeUnsaved(page);
    await page.evaluate(() => pedal.requestClose());
    await page.click("#save-and-close");
    await expect.poll(() => page.evaluate(() => pedal.closed)).toBe(true);
    expect((await sent(page, "save_preset")).map((args) => args.index)).toEqual([2]);
  });

  test("closing without changes does not ask", async ({ page }) => {
    await page.evaluate(() => pedal.requestClose());
    await expect.poll(() => page.evaluate(() => pedal.closed)).toBe(true);
  });
});

test.describe("preset list", () => {
  test("loading right after a key edit asks first", async ({ page }) => {
    await dial(page).focus();
    await page.keyboard.press("ArrowUp");
    await presetRow(page, "08").click();
    await expect(page.locator("#confirm-dialog")).toBeVisible();
    expect(await sent(page, "load_preset")).toEqual([]);
  });

  test("discard and load", async ({ page }) => {
    await makeUnsaved(page);
    await presetRow(page, "08").click();
    await page.click("#confirm-ok");
    await expect(page.locator("#preset-number")).toHaveText("08");
  });

  test("two quick clicks end on the second preset", async ({ page }) => {
    await setLatency(page, 150);
    await presetRow(page, "06").click();
    await presetRow(page, "09").click();
    await expect(page.locator("#preset-number")).toHaveText("09");
    await quiet(page);
    await expect(page.locator("#preset-number")).toHaveText("09");
  });

  test("Enter loads the first search result, but nothing for an empty search", async ({ page }) => {
    await page.focus("#search");
    await page.keyboard.press("Enter");
    await quiet(page);
    expect(await sent(page, "load_preset")).toEqual([]);
    await page.fill("#search", "metal");
    await page.keyboard.press("Enter");
    await expect(page.locator("#preset-number")).toHaveText("12");
  });

  test("arrow keys move through presets", async ({ page }) => {
    await presetRow(page, "03").focus();
    await page.keyboard.press("ArrowDown");
    await expect(presetRow(page, "04")).toBeFocused();
  });

  test("focus survives a list refresh", async ({ page }) => {
    await presetRow(page, "03").focus();
    await page.evaluate(() => pedal.renameSlot(2, "RENAMED"));
    await expect(presetRow(page, "RENAMED")).toBeFocused();
  });
});

test.describe("blocks and models", () => {
  test("a double toggle returns to the starting state", async ({ page }) => {
    await setLatency(page, 200);
    await expect(toggle(page, "Amp")).toBeChecked();
    await toggle(page, "Amp").click();
    await toggle(page, "Amp").click();
    await expect.poll(() => edits(page)).toEqual([0, 1]);
    await quiet(page);
    await expect(toggle(page, "Amp")).toBeChecked();
  });

  test("holding Space toggles once", async ({ page }) => {
    await block(page, "amp").focus();
    await page.keyboard.down(" ");
    await page.waitForTimeout(150);
    await page.keyboard.down(" ");
    await page.keyboard.up(" ");
    await quiet(page);
    expect(await edits(page)).toEqual([0]);
  });

  test("the model list shows the choice while it is sent", async ({ page }) => {
    await setLatency(page, 1000);
    await page.selectOption("#model-select", { label: "JCM800" });
    await expect.poll(() => edits(page)).toEqual([317]);
    await expect(page.locator("#model-name")).not.toHaveText("JCM800");
    await expect(page.locator("#model-select")).toHaveValue("317");
    await expect(page.locator("#model-name")).toHaveText("JCM800");
  });

  test("errors show, then clear", async ({ page }) => {
    await page.clock.install();
    await page.evaluate(() => pedal.failNext("The pedal rejected it"));
    await toggle(page, "Amp").click();
    await page.clock.runFor(1000);
    await expect(page.locator("#status-detail")).toHaveText("The pedal rejected it");
    await page.clock.runFor(8000);
    await expect(page.locator("#status-detail")).toHaveText("RP150 on USB");
  });
});

test.describe("dials and sliders", () => {
  test("dragging a dial sends one edit", async ({ page }) => {
    await startDrag(page, dial(page), 0, -40);
    expect(await edits(page)).toEqual([]);
    await page.mouse.up();
    await quiet(page);
    expect(await edits(page)).toEqual([81]);
  });

  test("a footswitch change drops a drag", async ({ page }) => {
    await startDrag(page, dial(page), 0, -40);
    await footswitch(page, USER, 9);
    await page.mouse.move(700, 400);
    await page.mouse.up();
    await quiet(page);
    expect(await edits(page)).toEqual([]);
  });

  test("Shift and the wheel step by 10", async ({ page }) => {
    await dial(page).hover();
    await page.keyboard.down("Shift");
    await page.mouse.wheel(0, -100);
    await expect.poll(() => edits(page)).toEqual([69]);
  });

  test("the wheel takes larger steps on frequencies", async ({ page }) => {
    await block(page, "eq").click();
    await page.locator(".knob", { hasText: "Mid freq" }).hover();
    await page.mouse.wheel(0, -100);
    await expect.poll(() => edits(page)).toEqual([2820 + 47]);
  });

  test("a level slider follows the pedal after a click that changes nothing", async ({ page }) => {
    const slider = page.getByLabel("Preset level");
    await slider.dispatchEvent("pointerdown");
    await slider.dispatchEvent("pointerup");
    await page.evaluate(({ id, position }) => pedal.turnKnob(id, position, 33), PRESET_LEVEL);
    await expect(slider).toHaveValue("33");
    await footswitch(page, USER, 9);
    await slider.press("ArrowRight");
    await expect.poll(() => edits(page)).toEqual([81]);
  });

  test("dragging a level slider sends one edit", async ({ page }) => {
    const box = await page.getByLabel("Preset level").boundingBox();
    await page.mouse.move(box.x + box.width * 0.79, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.3, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    await quiet(page);
    const values = await edits(page);
    expect(values).toHaveLength(1);
    expect(values[0]).toBeLessThan(40);
  });
});

test("pause for the tuner and resume", async ({ page }) => {
  await page.keyboard.press("Control+t");
  await expect(page.locator("#connection")).toHaveText("Paused");
  await page.getByRole("button", { name: "Resume editing" }).click();
  await expect(page.locator("#connection")).toHaveText("Pedal connected · USB");
});

test.describe("layout", () => {
  test("dragging the list edge collapses it and can bring it back", async ({ page }) => {
    const handle = page.locator("#sidebar-resize");
    await startDrag(page, handle, -240, 0);
    await expect(page.locator("#sidebar-rail")).toBeVisible();
    await page.mouse.move(320, 400, { steps: 5 });
    await expect(page.locator("#preset-list")).toBeVisible();
    await page.mouse.move(60, 400, { steps: 5 });
    await page.mouse.up();
    await expect(page.locator("#sidebar-rail")).toBeVisible();
    await expect(page.locator("body")).not.toHaveAttribute("data-resizing");
  });

  test.describe("small window", () => {
    test.use({ viewport: { width: 1100, height: 760 } });
    test("selecting a block reveals its dials", async ({ page }) => {
      await expect(dial(page)).not.toBeInViewport({ ratio: 1 });
      await block(page, "wah").click();
      await expect(dial(page)).toBeInViewport({ ratio: 1 });
    });

    test("scrolling the page over dials changes nothing", async ({ page }) => {
      await page.mouse.move(700, 300);
      for (let i = 0; i < 14; i += 1) {
        await page.mouse.wheel(0, 60);
        await page.waitForTimeout(40);
      }
      await quiet(page);
      expect(await edits(page)).toEqual([]);
    });
  });

  test.describe("smallest window", () => {
    test.use({ viewport: { width: 700, height: 620 } });
    test("nothing overflows sideways", async ({ page }) => {
      const overflowing = await page.evaluate(() =>
        [...document.querySelectorAll(".editor, .transport, .app-header, .blocks, .block, .detail-head")]
          .filter((node) => node.scrollWidth > node.clientWidth + 1)
          .map((node) => node.className));
      expect(overflowing).toEqual([]);
    });
  });
});

test.describe("disconnected", () => {
  test.use({ query: "?offline" });
  test("no model or preset is shown", async ({ page }) => {
    await expect(page.locator("#preset-name")).toHaveText("No preset loaded");
    await expect(page.locator("#model-select")).toHaveValue("");
    await expect(page.locator("#model-select")).toBeDisabled();
  });
});

// Text below WCAG AA contrast (4.5:1), ignoring disabled controls.
function lowContrast() {
  const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const flatten = (colors) => {
    for (const color of ["#fff", ...colors]) {
      canvas.fillStyle = color;
      canvas.fillRect(0, 0, 1, 1);
    }
    return [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3);
  };
  const luminance = (rgb) => {
    const [r, g, b] = rgb.map((value) => {
      const channel = value / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const found = {};
  for (const node of document.querySelectorAll("body *")) {
    const hasText = [...node.childNodes].some((child) => child.nodeType === Node.TEXT_NODE && child.textContent.trim());
    if (!hasText || !node.offsetParent || node.closest(":disabled, option")) continue;
    const backgrounds = [];
    for (let parent = node; parent; parent = parent.parentElement) backgrounds.unshift(getComputedStyle(parent).backgroundColor);
    const { color } = getComputedStyle(node);
    const [low, high] = [luminance(flatten(backgrounds)), luminance(flatten([...backgrounds, color]))].sort((a, b) => a - b);
    const ratio = (high + 0.05) / (low + 0.05);
    if (ratio < 4.5) found[`${node.id || node.className || node.tagName} ${color}`] = Number(ratio.toFixed(2));
  }
  return found;
}

for (const theme of ["dark", "light"]) {
  test.describe(`${theme} theme`, () => {
    test.use({ theme });
    test("text contrast in every connection state", async ({ page }) => {
      await makeUnsaved(page);
      await page.mouse.move(0, 0);
      expect(await page.evaluate(lowContrast)).toEqual({});
      await page.click("#pause");
      await expect(page.locator("#connection")).toHaveText("Paused");
      expect(await page.evaluate(lowContrast)).toEqual({});
      await page.evaluate(() => pedal.disconnect());
      expect(await page.evaluate(lowContrast)).toEqual({});
    });
  });
}
