import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { projectTimelinePlaybackTime } from "../core/playback";
import { createMediaPlaybackController } from ".";

/** The parts of HTMLMediaElement the controller relies on; the test moves the clock. */
class FakeMedia extends EventTarget {
  duration = 10; readyState = 4; error: unknown = null; seeking = false; paused = true; loop = false;
  position = 0; rate = 1;
  play = vi.fn(async () => {
    if (this.ended) this.position = 0;
    if (this.paused) { this.paused = false; this.emit("play"); }
  });
  pause = vi.fn(() => { if (!this.paused) { this.paused = true; this.emit("pause"); } });
  get ended() { return this.position >= this.duration && !this.loop; }
  get currentTime() { return this.position; }
  set currentTime(value: number) { this.position = value; this.seeking = true; this.emit("seeking"); }
  get playbackRate() { return this.rate; }
  set playbackRate(value: number) { this.rate = value; this.emit("ratechange"); }
  emit(type: string) { this.dispatchEvent(new Event(type)); }
  seeked() { this.seeking = false; this.emit("seeked"); }
  /** Wall clock and media clock move together, 10 ms at a time. */
  run(ms: number) {
    for (let elapsed = 0; elapsed < ms; elapsed += 10) {
      if (!this.paused && !this.seeking) this.position = Math.min(this.duration, this.position + .01 * this.rate);
      vi.advanceTimersByTime(10);
      if (!this.paused && this.ended) { this.paused = true; this.emit("pause"); this.emit("ended"); }
    }
  }
}

const target = null;
function setup(options?: Parameters<typeof createMediaPlaybackController>[1], prepare?: (media: FakeMedia) => void) {
  const media = new FakeMedia();
  prepare?.(media);
  const controller = createMediaPlaybackController(media as unknown as HTMLMediaElement, options);
  return { media, controller, now: () => controller.getSnapshot() };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("media playback controller", () => {
  it("does not project until the media clock advances", () => {
    const { media, controller, now } = setup();
    void controller.dispatch({ type: "play", target });
    expect(now()).toMatchObject({ playing: true, time: 0 });
    expect(now()).not.toHaveProperty("sampledAtUnixMs");
    vi.advanceTimersByTime(500);
    expect(projectTimelinePlaybackTime(now())).toBe(0);
    media.emit("playing");
    vi.advanceTimersByTime(200);
    // `playing` alone is not enough: currentTime has not moved yet.
    expect(now()).not.toHaveProperty("sampledAtUnixMs");
    media.run(200);
    expect(now().sampledAtUnixMs).toBeTypeOf("number");
    expect(projectTimelinePlaybackTime(now())).toBeCloseTo(media.position, 1);
  });

  it("samples about every 100 ms and keeps one reference while nothing changes", () => {
    const { media, controller, now } = setup();
    const listener = vi.fn();
    const unsubscribe = controller.subscribe(listener);
    const idle = now();
    media.emit("durationchange"); vi.advanceTimersByTime(1000);
    expect(now()).toBe(idle);
    expect(listener).not.toHaveBeenCalled();
    void controller.dispatch({ type: "play", target });
    media.emit("playing");
    listener.mockClear();
    media.run(1000);
    expect(listener.mock.calls.length).toBeGreaterThanOrEqual(9);
    expect(listener.mock.calls.length).toBeLessThanOrEqual(11);
    const sampled = now();
    media.emit("ratechange");
    expect(now()).toBe(sampled);
    unsubscribe(); listener.mockClear(); media.run(200);
    expect(listener).not.toHaveBeenCalled();
  });

  it.each(["waiting", "frozen clock"])("drops the sample time on %s but stays playing", reason => {
    const { media, controller, now } = setup();
    void controller.dispatch({ type: "play", target });
    media.emit("playing"); media.run(300);
    expect(now().sampledAtUnixMs).toBeDefined();
    if (reason === "waiting") media.emit("waiting"); else vi.advanceTimersByTime(200);
    expect(now()).toMatchObject({ playing: true, time: media.position });
    expect(now()).not.toHaveProperty("sampledAtUnixMs");
    media.emit("playing"); media.run(200);
    expect(now().sampledAtUnixMs).toBeDefined();
  });

  it("holds a seek until it completes and the clock advances from there", () => {
    const { media, controller, now } = setup();
    void controller.dispatch({ type: "play", target });
    media.emit("playing"); media.run(300);
    controller.dispatch({ type: "seek", time: 6, target });
    expect(now()).toMatchObject({ playing: true, time: 6 });
    expect(now()).not.toHaveProperty("sampledAtUnixMs");
    media.seeked();
    expect(now()).not.toHaveProperty("sampledAtUnixMs");
    media.run(200);
    expect(now().sampledAtUnixMs).toBeDefined();
    controller.dispatch({ type: "seek", time: 99, target });
    expect(media.position).toBe(10);
  });

  it("wraps at the loop range end, and continues after the media really ended", () => {
    const { media, controller, now } = setup();
    controller.dispatch({ type: "setLooping", looping: true, target });
    controller.dispatch({ type: "setLoopRange", range: { start: 2, end: 3 }, target });
    controller.dispatch({ type: "seek", time: 2.8, target }); media.seeked();
    void controller.dispatch({ type: "play", target });
    media.emit("playing"); media.run(250);
    expect(media.position).toBe(2);
    expect(now()).toMatchObject({ playing: true, time: 2 });
    media.seeked();
    controller.dispatch({ type: "setLoopRange", range: null, target });
    controller.dispatch({ type: "setLoopRange", range: { start: 4, end: 10 }, target });
    media.position = 9.95;
    // The element ends before any timer of ours runs.
    media.position = 10; media.paused = true; media.emit("pause");
    expect(now().playing).toBe(true);
    media.emit("ended");
    expect(media.position).toBe(4);
    expect(media.paused).toBe(false);
    expect(now()).toMatchObject({ playing: true, time: 4 });
  });

  it("stops at the end, and does not restart when looping is turned on afterwards", () => {
    const { media, controller, now } = setup();
    controller.dispatch({ type: "seek", time: 9.9, target }); media.seeked();
    void controller.dispatch({ type: "play", target });
    media.emit("playing"); media.run(300);
    expect(now()).toMatchObject({ playing: false, time: 10 });
    controller.dispatch({ type: "setLooping", looping: true, target });
    expect(now()).toMatchObject({ playing: false, looping: true, time: 10 });
    void controller.dispatch({ type: "play", target });
    expect(now()).toMatchObject({ playing: true, time: 0 });
  });

  it("plays only the configured range and clamps to the media", () => {
    const { media, controller, now } = setup({ range: { start: 2, end: 3 } });
    expect(now()).toMatchObject({ available: true, range: { start: 2, end: 3 }, duration: 1, time: 2 });
    void controller.dispatch({ type: "play", target });
    expect(media.position).toBe(2);
    media.seeked(); media.emit("playing"); media.run(1200);
    expect(now()).toMatchObject({ playing: false, time: 3 });
    expect(media.paused).toBe(true);
    controller.dispatch({ type: "setPlaybackRange", range: { start: 5, end: 40 }, target });
    expect(now()).toMatchObject({ range: { start: 5, end: 10 }, time: 5 });
    expect(() => controller.dispatch({ type: "setPlaybackRange", range: { start: 5, end: 5 }, target })).toThrow(RangeError);
    expect(() => setup({ range: { start: 1, end: Number.NaN } })).toThrow(RangeError);
  });

  it("applies the rate and records the command target", () => {
    const { media, controller, now } = setup();
    const actor = { instanceId: "actor", clipIndex: 1 };
    controller.dispatch({ type: "setRate", rate: 2, target: actor });
    expect(media.rate).toBe(2);
    expect(now()).toMatchObject({ rate: 2, target: actor });
    controller.dispatch({ type: "setRate", rate: 0, target: actor });
    expect(now().rate).toBe(1);
  });

  it("returns play failures but swallows the AbortError of a pause", async () => {
    const { media, controller, now } = setup();
    media.play.mockRejectedValueOnce(new DOMException("blocked", "NotAllowedError"));
    await expect(controller.dispatch({ type: "play", target })).rejects.toThrow("blocked");
    expect(now().playing).toBe(false);
    media.play.mockImplementationOnce(async () => { media.paused = false; await Promise.resolve(); throw new DOMException("interrupted", "AbortError"); });
    const pending = controller.dispatch({ type: "play", target });
    controller.dispatch({ type: "pause", target });
    await expect(pending).resolves.toBeUndefined();
    expect(now().playing).toBe(false);
  });

  it("is unavailable until metadata arrives and after an error", () => {
    const { media, now } = setup(undefined, element => { element.readyState = 0; element.duration = Number.NaN; });
    expect(now()).toMatchObject({ available: false, duration: 0, playing: false });
    media.readyState = 4; media.duration = 8; media.emit("loadedmetadata");
    expect(now()).toMatchObject({ available: true, duration: 8 });
    media.error = {}; media.emit("error");
    expect(now().available).toBe(false);
  });

  it("takes over media.loop and gives it back on dispose without pausing", () => {
    const { media, controller, now } = setup(undefined, element => { element.loop = true; });
    expect(media.loop).toBe(false);
    expect(now().looping).toBe(true);
    void controller.dispatch({ type: "play", target });
    media.emit("playing"); media.run(200);
    const last = now();
    controller.dispose();
    media.run(300);
    controller.dispatch({ type: "pause", target });
    expect(now()).toBe(last);
    expect(media.loop).toBe(true);
    expect(media.paused).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });
});
