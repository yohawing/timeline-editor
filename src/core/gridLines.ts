export interface TimelineGridLine {
  time: number;
  major?: boolean;
}

const MIN_GRID_SPACING = 6;
/** Wide enough that the first lines of neighbouring cells are never closer than the minimum. */
export const TIMELINE_GRID_CELL = MIN_GRID_SPACING * 2;

/**
 * Host grid lines that stay readable at this zoom: every line when they are at
 * least 6px apart, otherwise only the major ones, thinned out if still dense.
 * Cells are anchored at `origin` so thinning does not flicker while scrolling.
 */
export function visibleTimelineGridLines(lines: readonly TimelineGridLine[], origin: number, pixelsPerSecond: number): TimelineGridLine[] {
  const byTime = new Map<number, TimelineGridLine>();
  for (const line of lines) {
    if (Number.isFinite(line.time) && (line.major || !byTime.has(line.time))) byTime.set(line.time, line);
  }
  const sorted = [...byTime.values()].sort((a, b) => a.time - b.time);
  // The median ignores a single short bar or tempo change.
  const isDense = (values: readonly TimelineGridLine[]) => {
    const gaps = values.slice(1).map((line, index) => (line.time - values[index].time) * pixelsPerSecond).sort((a, b) => a - b);
    return gaps.length > 0 && gaps[Math.floor(gaps.length / 2)] < MIN_GRID_SPACING - 1e-6;
  };
  if (!isDense(sorted)) return sorted;
  const major = sorted.filter(line => line.major);
  const candidates = major.length > 0 ? major : sorted;
  if (!isDense(candidates)) return candidates;
  let lastCell = -Infinity;
  return candidates.filter(line => {
    const cell = Math.floor((line.time - origin) * pixelsPerSecond / TIMELINE_GRID_CELL + 1e-6);
    if (cell === lastCell) return false;
    lastCell = cell;
    return true;
  });
}
