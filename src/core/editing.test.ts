import { describe, expect, it } from "vitest";
import { timelineId, type TimelineClip } from "./contracts";
import { proposeTimelineGroupMove, proposeTimelineItemEdit } from "./editing";

const clip: TimelineClip = { kind: "clip", id: timelineId<"clip">("c"), rowId: timelineId<"row">("r"), label: "clip", color: "red", range: { start: 2, end: 4 } };
const bounds = { start: 0, end: 10 };
describe("host controlled edits", () => {
  it("moves while preserving length, snapping delta and bounding the result", () => {
    expect(proposeTimelineItemEdit(clip, "move", 100, bounds, 30).next).toMatchObject({ range: { start: 8, end: 10 } });
    expect(proposeTimelineItemEdit(clip, "move", -100, bounds, 30).next).toMatchObject({ range: { start: 0, end: 2 } });
    expect(proposeTimelineItemEdit(clip, "move", 0.04, bounds, 30).next).toMatchObject({ range: { start: 2 + 1 / 30, end: 4 + 1 / 30 } });
    expect(clip.range).toEqual({ start: 2, end: 4 });
  });
  it("resizes either edge without crossing or moving the opposite edge", () => {
    expect(proposeTimelineItemEdit(clip, "resize-start", -100, bounds, 30).next).toMatchObject({ range: { start: 0, end: 4 } });
    expect(proposeTimelineItemEdit(clip, "resize-end", 100, bounds, 30).next).toMatchObject({ range: { start: 2, end: 10 } });
    expect(proposeTimelineItemEdit(clip, "resize-end", -100, bounds, 30).next).toMatchObject({ range: { start: 2, end: 2 + 1 / 30 } });
  });
  it("moves cues, rejects unsupported resize and non-finite input", () => {
    const cue = { kind: "cue" as const, id: timelineId<"cue">("q"), rowId: clip.rowId, time: 5, label: "cue", color: "red" };
    expect(proposeTimelineItemEdit(cue, "move", -2, bounds, 30).next).toMatchObject({ time: 3 });
    expect(() => proposeTimelineItemEdit(cue, "resize-end", 1, bounds, 30)).toThrow();
    expect(() => proposeTimelineItemEdit(clip, "move", NaN, bounds, 30)).toThrow();
  });
});


it("keeps point edits inside half-open bounds and rejects malformed item times", () => {
  const cue = { kind: "cue" as const, id: timelineId<"cue">("q"), rowId: clip.rowId, time: 5, label: "cue", color: "red" };
  expect(proposeTimelineItemEdit(cue, "move", 100, bounds, 30).next).toMatchObject({ time: 10 - 1 / 30 });
  expect(proposeTimelineItemEdit(cue, "move", 100, { start: 0, end: .001 }, 30).next).toMatchObject({ time: 0 });
  expect(() => proposeTimelineItemEdit({ ...cue, time: NaN }, "move", 1, bounds, 30)).toThrow(RangeError);
  expect(() => proposeTimelineItemEdit({ ...clip, range: { start: NaN, end: 4 } }, "move", 1, bounds, 30)).toThrow(RangeError);
  expect(() => proposeTimelineItemEdit({ ...clip, range: { start: 2, end: Infinity } }, "resize-end", 1, bounds, 30)).toThrow(RangeError);
});

it("keeps subframe deltas with snapping disabled while retaining resize bounds", () => {
  expect(proposeTimelineItemEdit(clip, "move", 0.043, bounds, 30, false).next).toMatchObject({ range: { start: 2.043, end: 4.043 } });
  expect(proposeTimelineItemEdit(clip, "resize-start", 0.043, bounds, 30, false).next).toMatchObject({ range: { start: 2.043, end: 4 } });
  expect(proposeTimelineItemEdit(clip, "resize-end", -100, bounds, 30, false).next).toMatchObject({ range: { start: 2, end: 2 + 1 / 30 } });
});

describe("group moves and custom snapping", () => {
  const at = (id: string, start: number, end: number): TimelineClip => ({ ...clip, id: id as TimelineClip["id"], range: { start, end } });
  const starts = (edits: ReturnType<typeof proposeTimelineGroupMove>) => edits.map(({ next }) => next.kind === "clip" ? next.range.start : next.time);
  const items = [at("a", 1, 2), at("b", 3.05, 5)];

  it("snaps the anchor and shares its delta", () => {
    const moved = starts(proposeTimelineGroupMove(items, items[1], 1.02, { start: 0, end: 10 }, 10));
    expect(moved[1]).toBe(4.1);
    expect(moved[0]).toBeCloseTo(2.05);
    expect(starts(proposeTimelineGroupMove(items, items[0], 1, { start: 0, end: 10 }, 10, () => 2.34))[0]).toBe(2.34);
  });
  it("limits the delta so that every item stays in range", () => {
    expect(starts(proposeTimelineGroupMove(items, items[1], -9, { start: 0, end: 10 }, 10))).toEqual([0, expect.closeTo(2.05)]);
    expect(starts(proposeTimelineGroupMove(items, items[0], 9, { start: 0, end: 10 }, 10))).toEqual([6, expect.closeTo(8.05)]);
  });
  it("uses a custom snap within the usual limits", () => {
    const bounds = { start: 0, end: 10 };
    expect(proposeTimelineItemEdit(items[0], "resize-end", 0.4, bounds, 10, () => 2.77).next).toMatchObject({ range: { start: 1, end: 2.77 } });
    expect(proposeTimelineItemEdit(items[0], "resize-start", 0.4, bounds, 10, () => 5).next).toMatchObject({ range: { start: 1.9, end: 2 } });
    expect(proposeTimelineItemEdit(items[0], "move", 0.42, bounds, 10, () => null).next).toMatchObject({ range: { start: 1.4 } });
  });
});
