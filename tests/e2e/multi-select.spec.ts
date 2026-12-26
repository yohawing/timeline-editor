import { expect, test, type Page } from "@playwright/test";

const selected = (page: Page) => page.getByLabel("Selected items");
const edits = (page: Page) => page.getByLabel("Edits");
const clip = (page: Page, id: string) => page.locator(`[data-clip-id="${id}"]`);
const start = async (page: Page, id: string) => Number(await clip(page, id).getAttribute("data-start"));

/** Client position of a time and a row (row 0.5 is the middle of the first row). */
async function position(page: Page, time: number, row: number) {
  return page.locator(".timeline-editor__viewport").evaluate((element, [time, row]) => {
    const box = element.getBoundingClientRect();
    const rowHeight = element.querySelector(".timeline-editor__content")!.getBoundingClientRect().height / 4;
    return { x: box.left + time * 100 - element.scrollLeft, y: box.top + row * rowHeight - element.scrollTop };
  }, [time, row]);
}
async function drag(page: Page, from: [number, number], to: [number, number], release = true) {
  const a = await position(page, ...from), b = await position(page, ...to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2);
  await page.mouse.move(b.x, b.y);
  if (release) await page.mouse.up();
}

for (const mode of ["dom", "canvas"]) {
  test.describe(mode, () => {
    test.beforeEach(async ({ page }) => { await page.goto(`/multi-select.html?mode=${mode}`); await expect(selected(page)).toHaveText("none"); });

    test("marquee, extend, group move and delete", async ({ page }) => {
      const head = page.locator(".timeline-editor__playhead");
      const before = await head.getAttribute("style");
      await page.keyboard.down("Shift");
      await drag(page, [0.5, 0.5], [2.2, 3.7], false);
      await expect(page.locator(".timeline-editor__marquee")).toBeVisible();
      await page.mouse.up();
      await expect(selected(page)).toHaveText("intro, upper, kick");
      // Starts on top of a clip and adds to the selection.
      await page.keyboard.down("Control");
      await drag(page, [3.5, 0.5], [3.6, 0.6]);
      await page.keyboard.up("Control");
      await page.keyboard.up("Shift");
      await expect(selected(page)).toHaveText("intro, upper, kick, verse");
      expect(await head.getAttribute("style")).toBe(before);
      await drag(page, [1.4, 0.5], [2.44, 0.5]);
      await expect(edits(page)).toHaveText("move intro+verse+upper+kick");
      await expect(selected(page)).toHaveText("intro, upper, kick, verse");
      await page.keyboard.press("Control+ArrowLeft");
      await expect(edits(page)).toHaveText("move intro+verse+upper+kick | move intro+verse+upper+kick");
      if (mode === "dom") {
        expect(await start(page, "intro")).toBeCloseTo(1.9);
        expect(await start(page, "upper")).toBeCloseTo(2.4);
      }
      await page.keyboard.press("Delete");
      await expect(edits(page)).toHaveText(/ \| delete 4$/);
      await expect(selected(page)).toHaveText("none");
    });

    test("clicks toggle, narrow and clear; Escape cancels gestures", async ({ page }) => {
      const click = async (time: number, row: number) => { const at = await position(page, time, row); await page.mouse.click(at.x, at.y); };
      await click(1.4, 0.5);
      await expect(selected(page)).toHaveText("intro");
      await page.keyboard.down("Shift"); await click(2, 3.5); await click(12, 0.5); await page.keyboard.up("Shift");
      await expect(selected(page)).toHaveText("intro, kick");
      await page.keyboard.down("Control"); await click(3.5, 0.5); await click(1.4, 0.5); await page.keyboard.up("Control");
      await expect(selected(page)).toHaveText("kick, verse");
      await drag(page, [3.5, 0.5], [5, 0.5], false);
      await page.keyboard.press("Escape");
      await page.mouse.up();
      await expect(edits(page)).toHaveText("");
      await expect(selected(page)).toHaveText("kick, verse");
      await click(3.5, 0.5);
      await expect(selected(page)).toHaveText("verse");
      await page.keyboard.press("Escape");
      await expect(selected(page)).toHaveText("none");
    });

    test("marquee keeps items scrolled out of view", async ({ page }) => {
      await page.keyboard.down("Shift");
      await drag(page, [2, 0.3], [3.2, 0.7], false);
      await page.mouse.wheel(0, 1700);
      await expect.poll(() => page.locator(".timeline-editor__viewport").evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
      const at = await position(page, 20.5, 0.7);
      await page.mouse.move(at.x, at.y);
      await page.mouse.up();
      await page.keyboard.up("Shift");
      await expect(selected(page)).toHaveText("intro, verse, fixed, ending");
    });
  });
}

test("DOM clips: cut between neighbours rolls, fixed clip stays, cue keeps its own drag", async ({ page }) => {
  await page.goto("/multi-select.html");
  await drag(page, [3.02, 0.5], [3.52, 0.5]);
  await expect(edits(page)).toHaveText("roll intro+verse 3.5");
  await expect(clip(page, "intro")).toHaveAttribute("data-end", "3.5");
  await expect(clip(page, "verse")).toHaveAttribute("data-start", "3.5");
  await drag(page, [6.5, 0.5], [8, 0.5]);
  await expect(selected(page)).toHaveText("fixed");
  await expect(clip(page, "fixed")).toHaveAttribute("data-start", "6");
  await drag(page, [4, 3.6], [4.5, 3.6]);
  await expect(edits(page)).toHaveText("roll intro+verse 3.5 | cue snare");
  await expect(selected(page)).toHaveText("snare");
});
