import { expect, test, type Page } from "@playwright/test";

/** Page coordinates of a fixture key glyph centre. */
async function keyPoint(page: Page, rowIndex: number, time: number) {
  return page.evaluate(({ rowIndex, time }) => {
    const viewport = document.querySelector<HTMLElement>(".timeline-editor__viewport")!;
    const content = document.querySelector<HTMLElement>(".timeline-editor__content")!;
    const row = document.querySelector<HTMLElement>(".timeline-editor__row")!.getBoundingClientRect().height;
    const box = viewport.getBoundingClientRect();
    const scale = content.getBoundingClientRect().width / 12;
    return { x: box.left + time * scale - viewport.scrollLeft, y: box.top + rowIndex * row + 19 * row / 26 - viewport.scrollTop };
  }, { rowIndex, time });
}

/** Canvas pixel under a page point, as `rgb(r, g, b)`. */
async function canvasColor(page: Page, x: number, y: number) {
  return page.evaluate(({ x, y }) => {
    const canvas = document.querySelector<HTMLCanvasElement>("canvas.timeline-editor__canvas")!;
    const box = canvas.getBoundingClientRect();
    const ratio = canvas.width / box.width;
    const [r, g, b] = canvas.getContext("2d")!.getImageData(Math.round((x - box.left) * ratio), Math.round((y - box.top) * ratio), 1, 1).data;
    return `rgb(${r}, ${g}, ${b})`;
  }, { x, y });
}

test("host-controlled key selection does not seek, empty lanes still seek, Escape clears", async ({ page }) => {
  await page.goto("/selection.html");
  const readout = page.getByRole("button", { name: "Current time" });
  await expect(readout).toBeVisible();
  const before = await readout.textContent();
  const selectedColor = await page.locator(".timeline-editor").evaluate(element => {
    const probe = document.createElement("span");
    probe.style.color = getComputedStyle(element).getPropertyValue("--timeline-key-selected");
    element.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });

  // Row 1 is Root Motion; its third key sits at 2.1s.
  const key = await keyPoint(page, 1, 2.1);
  expect(await canvasColor(page, key.x, key.y)).not.toBe(selectedColor);
  await page.mouse.click(key.x + 5, key.y);
  await expect(page.getByLabel("Selected keys")).toHaveText("key-root-2 @ 2.1s");
  await expect(readout).toHaveText(before!);
  await expect.poll(() => canvasColor(page, key.x, key.y)).toBe(selectedColor);

  const other = await keyPoint(page, 2, 2.8);
  await page.keyboard.down("Shift");
  await page.mouse.click(other.x, other.y);
  await page.keyboard.up("Shift");
  await expect(page.getByLabel("Selected keys")).toHaveText("key-root-2 @ 2.1s, key-body-2 @ 2.8s");
  await expect(readout).toHaveText(before!);

  await page.mouse.click(key.x + 60, key.y);
  await expect(readout).not.toHaveText(before!);
  await expect(page.getByLabel("Selected keys")).toHaveText("key-root-2 @ 2.1s, key-body-2 @ 2.8s");

  await page.keyboard.press("Escape");
  await expect(page.getByLabel("Selected keys")).toHaveText("No keys selected");
});

test("host-controlled rows follow the scene selection and report row clicks", async ({ page }) => {
  await page.goto("/selection.html");
  const row = (label: string) => page.locator(".timeline-editor__row", { hasText: label });
  const node = (name: string) => page.getByRole("button", { name, exact: true });

  await page.getByRole("button", { name: "Select Body Motion" }).click();
  await expect(node("Hero / body")).toHaveAttribute("aria-pressed", "true");
  await expect(row("Body Motion")).toHaveClass(/is-selected/);

  await page.getByRole("button", { name: "Select Face" }).click({ modifiers: ["ControlOrMeta"] });
  await expect(node("Hero / face")).toHaveAttribute("aria-pressed", "true");
  await expect(row("Body Motion")).toHaveClass(/is-selected/);
  await expect(row("Face")).toHaveClass(/is-selected/);

  // Scene-side selection drives the timeline highlight.
  await node("Shot camera").click();
  await expect(row("Shot Camera")).toHaveClass(/is-selected/);
  await expect(row("Face")).not.toHaveClass(/is-selected/);

  const rowButton = page.getByRole("button", { name: "Select Body Motion" });
  await rowButton.focus();
  await page.keyboard.press("Enter");
  await expect(node("Hero / body")).toHaveAttribute("aria-pressed", "true");
  await expect(node("Shot camera")).toHaveAttribute("aria-pressed", "false");

  const tree = await page.locator(".timeline-editor__tree-viewport").boundingBox();
  await page.mouse.click(tree!.x + 20, tree!.y + tree!.height - 4);
  await expect(page.locator(".timeline-editor__row.is-selected")).toHaveCount(0);
});
