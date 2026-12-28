import { expect, test, type Page } from "@playwright/test";

/** Rectangles, font and box styles of everything the editor renders, in document order. */
async function snapshot(page: Page, query: string) {
  await page.goto(`/host-css.html?${query}`);
  await expect(page.locator(".timeline-editor__editable-clip").first()).toBeVisible();
  await page.getByLabel("Timeline settings").click();
  await page.getByRole("button", { name: "Toggle Details" }).click();
  await page.getByLabel("Timeline settings").click();
  await expect(page.locator(".timeline-editor__settings-panel")).toBeVisible();
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  return page.locator(".timeline-editor").evaluate(root => [root, ...root.querySelectorAll("*")].map(element => {
    const { x, y, width, height } = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return [element.getAttribute("class") ?? element.tagName, ...[x, y, width, height].map(value => Math.round(value * 100) / 100),
      style.fontSize, style.fontFamily, style.color, style.backgroundColor, style.borderRadius].join(" | ");
  }));
}

for (const variant of ["full", "compact"]) for (const borderBox of ["0", "1"]) {
  test(`host element selectors leave the ${variant} layout alone (border-box ${borderBox})`, async ({ page }) => {
    const query = `variant=${variant}&borderBox=${borderBox}`;
    const plain = await snapshot(page, query);
    expect(plain.length).toBeGreaterThan(80);
    expect(await snapshot(page, `${query}&hostile=1&unit=16px`)).toEqual(plain);
  });
}

test("host selectors still style slot content", async ({ page }) => {
  await page.goto("/host-css.html?slots=1&hostile=1&unit=16px");
  await page.getByLabel("Timeline settings").click();
  const hostButton = page.locator("[data-host-button]");
  await expect(hostButton).toHaveCSS("padding", "4px 10px");
  await expect(hostButton).toHaveCSS("background-color", "rgb(42, 45, 55)");
  await expect(hostButton).toHaveCSS("border-radius", "6px");
  for (const name of ["settings", "inspector"]) {
    const host = page.locator(`[data-host=${name}]`);
    await expect(host.locator("header")).toHaveCSS("padding", "8px 14px");
    await expect(host.locator("header")).toHaveCSS("display", "flex");
    await expect(host.locator("h2")).toHaveCSS("margin", "24px 0px 12px");
    await expect(host.locator("p")).toHaveCSS("margin", "16px 0px");
    await expect(host.locator("button")).toHaveCSS("padding", "4px 10px");
    await expect(host.locator("dl")).toHaveCSS("display", "grid");
  }
  await expect(page.locator("[data-host=inspector] label")).toHaveCSS("display", "inline-flex");
  await expect(page.locator("[data-host=inspector] input")).toHaveCSS("padding", "4px 10px");
});

test("--timeline-unit scales the measured row height and the default follows the root font size", async ({ page }) => {
  const rowStep = async () => {
    const clips = page.locator(".timeline-editor__editable-clip");
    const row = await page.locator(".timeline-editor__row").nth(2).boundingBox();
    const clip = await clips.filter({ hasText: "Waveform clip" }).boundingBox();
    return { height: row!.height, offset: clip!.y - row!.y };
  };
  await page.goto("/host-css.html");
  await expect.poll(rowStep).toEqual({ height: 26, offset: 2 });
  await page.goto("/host-css.html?hostile=1");
  await expect.poll(rowStep).toEqual({ height: 22.75, offset: 2 });
  await page.goto("/host-css.html?unit=20px");
  await expect.poll(rowStep).toEqual({ height: 32.5, offset: 2 });
});

test("small text stays at 10px or more", async ({ page }) => {
  for (const variant of ["full", "compact"]) {
    await page.goto(`/host-css.html?variant=${variant}&unit=12px`);
    await expect(page.locator(".timeline-editor__tick:not([aria-hidden])").first()).toBeVisible();
    const sizes = await page.locator(".timeline-editor").evaluate(root => [...root.querySelectorAll("*")]
      .filter(element => [...element.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent!.trim()))
      .map(element => parseFloat(getComputedStyle(element).fontSize)));
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(10);
    expect(await page.locator(".timeline-editor__ruler").evaluate(ruler => [...ruler.querySelectorAll(".timeline-editor__tick")]
      .every(tick => tick.getBoundingClientRect().bottom <= ruler.getBoundingClientRect().bottom))).toBe(true);
  }
});

test("clip labels are centred, sized by --timeline-clip-font-size and ellipsized", async ({ page }) => {
  const offCentre = (name: string) => page.getByRole("button", { name: `Clip ${name}`, exact: true }).evaluate(clip => {
    const box = clip.getBoundingClientRect(), label = clip.querySelector("span")!.getBoundingClientRect();
    return (label.top + label.bottom) / 2 - (box.top + box.bottom) / 2;
  });
  const canvasLabel = () => page.locator(".timeline-editor__canvas").evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
  await page.goto("/host-css.html");
  expect(Math.abs(await offCentre("Plain clip"))).toBeLessThan(.6);
  expect(await offCentre("Waveform clip")).toBeLessThan(-1);
  const narrow = page.getByRole("button", { name: "Clip A label too long for its clip", exact: true }).locator("span");
  await expect(narrow).toHaveCSS("text-overflow", "ellipsis");
  expect(await narrow.evaluate(label => label.scrollWidth > label.clientWidth && label.getBoundingClientRect().right <= label.parentElement!.getBoundingClientRect().right)).toBe(true);
  const small = await canvasLabel();
  await page.goto("/host-css.html?clipFont=calc(.5rem%20%2B%206px)");
  await expect(page.locator(".timeline-editor__editable-clip > span").first()).toHaveCSS("font-size", "14px");
  expect(Math.abs(await offCentre("Plain clip"))).toBeLessThan(.6);
  // Canvas clips resolve the same token.
  await expect.poll(canvasLabel).not.toBe(small);
});
