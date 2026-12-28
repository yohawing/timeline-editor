import { expect, it } from "vitest";
import { visibleTimelineGridLines } from "./gridLines";

const beats = Array.from({ length: 41 }, (_, index) => ({ time: index * 0.5, major: index % 4 === 0 }));
const times = (pixelsPerSecond: number, lines = beats) => visibleTimelineGridLines(lines, 0, pixelsPerSecond).map(line => line.time);

it("keeps every line at 6px, then only major lines, then thins those", () => {
  expect(times(12)).toHaveLength(41);
  expect(times(11.9)).toEqual(beats.filter(line => line.major).map(line => line.time));
  const sparse = times(1);
  expect(sparse.length).toBeGreaterThan(1);
  sparse.slice(1).forEach((time, index) => expect(time - sparse[index]).toBeGreaterThanOrEqual(6));
  // Scrolling by whole cells keeps the same lines.
  expect(times(1, beats.filter(line => line.time >= 12))).toEqual(sparse.filter(time => time >= 12));
});

it("sorts, merges duplicates in favour of major lines and drops invalid times", () => {
  expect(visibleTimelineGridLines([{ time: 2 }, { time: 1 }, { time: 2, major: true }, { time: NaN }], 0, 100)).toEqual([{ time: 1 }, { time: 2, major: true }]);
});
