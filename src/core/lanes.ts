import type { TimelineClip } from "./contracts";

/** The clip's lane within its row; a missing or invalid lane is the whole row. */
export function timelineClipLane(clip: TimelineClip): { index: number; count: number } {
  const lane = clip.lane;
  return lane && Number.isSafeInteger(lane.index) && Number.isSafeInteger(lane.count) && lane.index >= 0 && lane.index < lane.count
    ? lane
    : { index: 0, count: 1 };
}

/** Largest label font that fits a lane this tall. */
export const timelineLaneFontSize = (height: number) => height * 0.78;

/** Vertical band of a clip's lane inside a row area. */
export function timelineClipBand(clip: TimelineClip, top: number, height: number): { top: number; height: number } {
  const { index, count } = timelineClipLane(clip);
  return { top: top + height * index / count, height: height / count };
}
