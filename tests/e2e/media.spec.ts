import { expect, test, type Page } from "@playwright/test";

interface Sample { at: number; media: number; projected: number; playing: boolean; sampled: boolean }
interface Fixture {
  media: HTMLAudioElement;
  controller: { getSnapshot(): { available: boolean; playing: boolean; time: number }; dispatch(command: object): void };
  samples: Sample[];
}

const samples = (page: Page) => page.evaluate(() => (window as unknown as { fixture: Fixture }).fixture.samples);
const dispatch = (page: Page, ...commands: object[]) => page.evaluate(list => {
  const { controller } = (window as unknown as { fixture: Fixture }).fixture;
  list.forEach(command => controller.dispatch({ target: null, ...command }));
}, commands);
const snapshot = (page: Page) => page.evaluate(() => (window as unknown as { fixture: Fixture }).fixture.controller.getSnapshot());
const wraps = (list: Sample[]) => list.filter((sample, index) => index > 0 && sample.media < list[index - 1].media - .3);

// Opening a real audio device can hold the media clock at zero for seconds, with or without the controller.
test.use({ launchOptions: { args: ["--disable-audio-output"] } });

test.beforeEach(async ({ page }) => {
  await page.goto("/media.html");
  await expect.poll(async () => (await snapshot(page)).available).toBe(true);
  await page.evaluate(() => { (window as unknown as { fixture: Fixture }).fixture.samples.length = 0; });
});

test("the projected playhead waits for the element and then follows it", async ({ page }) => {
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect.poll(async () => (await snapshot(page)).time).toBeGreaterThan(1);
  const recorded = (await samples(page)).filter(sample => sample.playing);
  expect(recorded[0].sampled).toBe(false);
  // Before the clock is known to run, nothing is extrapolated past the element.
  expect(recorded.filter(sample => !sample.sampled).every(sample => sample.projected <= sample.media + .001)).toBe(true);
  expect(recorded.filter(sample => sample.sampled).length).toBeGreaterThan(10);
  // One 100 ms sample is the most a stalling clock can be overrun by; the rest is timer slack.
  expect(Math.max(...recorded.map(sample => sample.projected - sample.media))).toBeLessThan(.15);
});

test("loops a sub-range", async ({ page }) => {
  await dispatch(page, { type: "setLooping", looping: true }, { type: "setLoopRange", range: { start: .5, end: 1.1 } }, { type: "seek", time: .5 });
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect.poll(async () => wraps(await samples(page)).length).toBeGreaterThanOrEqual(3);
  const recorded = (await samples(page)).filter(sample => sample.playing);
  expect(Math.min(...recorded.map(sample => sample.media))).toBeGreaterThanOrEqual(.49);
  expect(Math.max(...recorded.map(sample => sample.media))).toBeLessThan(1.25);
  expect((await snapshot(page)).playing).toBe(true);
});

test("loops the whole media through its end, and stops there without looping", async ({ page }) => {
  await dispatch(page, { type: "setLooping", looping: true });
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect.poll(async () => wraps(await samples(page)).length, { timeout: 10_000 }).toBeGreaterThanOrEqual(2);
  const recorded = await samples(page);
  const started = recorded.findIndex(sample => sample.playing);
  expect(recorded.slice(started).every(sample => sample.playing)).toBe(true);
  await dispatch(page, { type: "setLooping", looping: false });
  await expect.poll(() => snapshot(page)).toMatchObject({ playing: false, time: 2 });
});
