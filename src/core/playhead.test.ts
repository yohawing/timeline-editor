import { describe, expect, it } from "vitest";
import { isTimelinePlaybackJump, settleTimelinePlayheadTime, type TimelinePlaybackSnapshot } from "./playback";
import { scrollLeftToReveal } from "./viewRange";

const at = (time: number, extra: Partial<TimelinePlaybackSnapshot> = {}): TimelinePlaybackSnapshot => ({ available: true, time, duration: 10, playing: true, looping: false, sampledAtUnixMs: 1000, ...extra });

describe("settleTimelinePlayheadTime", () => {
  it("holds small corrections only while playing", () => {
    expect(settleTimelinePlayheadTime(5, at(4.9), 1000)).toBe(5);
    expect(settleTimelinePlayheadTime(5, at(4.9), 1200)).toBeCloseTo(5.1);
    expect(settleTimelinePlayheadTime(5, at(4.75), 1000)).toBe(4.75);
    expect(settleTimelinePlayheadTime(5, at(4.9, { playing: false }), 1000)).toBe(4.9);
    expect(settleTimelinePlayheadTime(null, at(4.9), 1000)).toBe(4.9);
    expect(settleTimelinePlayheadTime(5, at(4.9, { sampledAtUnixMs: undefined }), 9000)).toBe(5);
  });
  it("wraps loops at once, even short ones, and rides out a late seam", () => {
    const loop = { looping: true, loopRange: { start: 2, end: 2.2 } };
    expect(settleTimelinePlayheadTime(2.19, at(2.01, loop), 1000)).toBe(2.01);
    expect(settleTimelinePlayheadTime(2.1, at(2.08, loop), 1000)).toBe(2.1);
    expect(settleTimelinePlayheadTime(9.99, at(0.01, { looping: true }), 1000)).toBe(0.01);
    expect(settleTimelinePlayheadTime(0.01, at(9.95, { looping: true }), 1000)).toBe(0.01);
    // The loop end moved before the head.
    expect(settleTimelinePlayheadTime(2.25, at(2.1, loop), 1000)).toBe(2.1);
  });
});

describe("isTimelinePlaybackJump", () => {
  it("counts every paused change and only large deviations while playing", () => {
    const paused = { playing: false };
    expect(isTimelinePlaybackJump(at(1, paused), at(1.01, paused), 1000, 1000)).toBe(true);
    expect(isTimelinePlaybackJump(at(1, paused), at(1, paused), 1000, 9000)).toBe(false);
    expect(isTimelinePlaybackJump(at(1), at(3.1, { sampledAtUnixMs: 3000 }), 1000, 3000)).toBe(false);
    expect(isTimelinePlaybackJump(at(1), at(3.3, { sampledAtUnixMs: 3000 }), 1000, 3000)).toBe(true);
    expect(isTimelinePlaybackJump(at(1), at(3, paused), 1000, 3000)).toBe(false);
    expect(isTimelinePlaybackJump(at(1), at(0, paused), 1000, 3000)).toBe(true);
    expect(isTimelinePlaybackJump(at(1, { available: false }), at(9), 1000, 1000)).toBe(false);
  });
  it("accepts either a stalled or a running clock when samples carry no time", () => {
    const stalled = { sampledAtUnixMs: undefined };
    expect(isTimelinePlaybackJump(at(1, stalled), at(1, stalled), 1000, 3000)).toBe(false);
    expect(isTimelinePlaybackJump(at(1, stalled), at(3, stalled), 1000, 3000)).toBe(false);
    expect(isTimelinePlaybackJump(at(1, stalled), at(4, stalled), 1000, 3000)).toBe(true);
  });
  it("ignores loop wraps on either side of the seam", () => {
    expect(isTimelinePlaybackJump(at(9.9, { looping: true }), at(0.02, { looping: true, sampledAtUnixMs: 1100 }), 1000, 1100)).toBe(false);
    expect(isTimelinePlaybackJump(at(9.9, { looping: true }), at(9.98, { looping: true, sampledAtUnixMs: 1110 }), 1000, 1110)).toBe(false);
  });
});

it("reveals off-screen positions 20% from the left edge", () => {
  expect(scrollLeftToReveal(100, 0, 1000)).toBeNull();
  expect(scrollLeftToReveal(1200, 0, 1000)).toBe(1000);
  expect(scrollLeftToReveal(50, 300, 1000)).toBe(-150);
  expect(scrollLeftToReveal(50, 300, 0)).toBeNull();
});
