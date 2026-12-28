import type { TimelineItem, TimeRange } from "./contracts";

export type TimelineEditMode = "move" | "resize-start" | "resize-end";
export interface TimelineItemEdit {
  item: TimelineItem;
  mode: TimelineEditMode;
  next: TimelineItem;
}

/** Snapped time for an unsnapped one, or `null` to fall back to the nearest frame. */
export type TimelineSnapFunction = (time: number) => number | null;

function customSnap(snap: boolean | TimelineSnapFunction, time: number): number | null {
  const snapped = typeof snap === "function" ? snap(time) : null;
  return snapped !== null && Number.isFinite(snapped) ? snapped : null;
}

/** Snap an absolute time: the custom snap first, then the nearest frame. */
export function snapTimelineEditTime(time: number, fps: number, snap: boolean | TimelineSnapFunction): number {
  if (!snap) return time;
  return customSnap(snap, time) ?? Math.round(time * fps) / fps;
}

/**
 * Move several items by one shared delta. `anchor` is the item being dragged:
 * its time is snapped. The delta is limited so that every item stays in bounds.
 */
export function proposeTimelineGroupMove(items: readonly TimelineItem[], anchor: TimelineItem, delta: number, bounds: TimeRange, fps: number, snap: boolean | TimelineSnapFunction = true): TimelineItemEdit[] {
  if (!Number.isFinite(delta) || !Number.isFinite(fps) || fps <= 0) throw new RangeError("Invalid move delta or frame rate");
  const startOf = (item: TimelineItem) => item.kind === "clip" ? item.range.start : item.time;
  // Items already outside the bounds may stay where they are, never go further out.
  let min = -Infinity;
  let max = Infinity;
  for (const item of items) {
    min = Math.max(min, Math.min(0, bounds.start - startOf(item)));
    max = Math.min(max, Math.max(0, (item.kind === "clip" ? bounds.end - item.range.end : bounds.end - 1 / fps - item.time)));
  }
  const origin = startOf(anchor);
  const target = snapTimelineEditTime(origin + delta, fps, snap);
  const shift = Math.max(min, Math.min(max, target - origin));
  const move = (time: number) => time === origin && shift === target - origin ? target : time + shift;
  return items.map(item => ({
    item,
    mode: "move",
    next: item.kind === "clip"
      ? { ...item, range: { start: move(item.range.start), end: move(item.range.start) + (item.range.end - item.range.start) } }
      : { ...item, time: move(item.time) },
  }));
}

/** Propose a bounded edit without mutating the data source. */
export function proposeTimelineItemEdit(item: TimelineItem, mode: TimelineEditMode, delta: number, bounds: TimeRange, fps: number, snap: boolean | TimelineSnapFunction = true): TimelineItemEdit {
  if (!Number.isFinite(delta) || !Number.isFinite(fps) || fps <= 0 ||
    !Number.isFinite(bounds.start) || !Number.isFinite(bounds.end) || bounds.end <= bounds.start) throw new RangeError("Invalid edit bounds or delta");
  const moved = (time: number) => customSnap(snap, time + delta) ?? time + (snap ? Math.round(delta * fps) / fps : delta);
  const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
  if (item.kind !== "clip") {
    if (!Number.isFinite(item.time)) throw new RangeError("Invalid item time");
    if (mode !== "move") throw new RangeError("Only clips can be resized");
    return { item, mode, next: { ...item, time: clamp(moved(item.time), bounds.start, Math.max(bounds.start, bounds.end - 1 / fps)) } };
  }
  const { start, end } = item.range;
  const length = end - start;
  if (!Number.isFinite(start) || !Number.isFinite(end)) throw new RangeError("Invalid clip range");
  if (length <= 0 || length > bounds.end - bounds.start) throw new RangeError("Clip cannot fit edit bounds");
  let range: TimeRange;
  if (mode === "move") {
    const nextStart = clamp(moved(start), bounds.start, bounds.end - length);
    range = { start: nextStart, end: nextStart + length };
  } else if (mode === "resize-start") {
    range = { start: clamp(moved(start), bounds.start, end - Math.min(length, 1 / fps)), end };
  } else {
    range = { start, end: clamp(moved(end), start + Math.min(length, 1 / fps), bounds.end) };
  }
  return { item, mode, next: { ...item, range } };
}
