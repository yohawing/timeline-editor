import { useEffect, useRef } from "react";
import {
  isTimelinePlaybackJump,
  projectTimelinePlaybackTime,
  type TimelinePlaybackController,
  type TimelinePlaybackSnapshot,
} from "../core/playback";

/** Report discontinuous clock changes, including samples that do not re-render the editor. */
export function usePlaybackJumps(controller: TimelinePlaybackController | undefined, readSnapshot: () => TimelinePlaybackSnapshot, onJump: (time: number) => void) {
  const latest = useRef(onJump);
  useEffect(() => { latest.current = onJump; });
  useEffect(() => {
    if (!controller) return;
    let previous = readSnapshot();
    let receivedAt = Date.now();
    return controller.subscribe(() => {
      const next = readSnapshot();
      if (next === previous) return;
      const now = Date.now();
      const jumped = isTimelinePlaybackJump(previous, next, receivedAt, now);
      previous = next;
      receivedAt = now;
      if (jumped) latest.current(projectTimelinePlaybackTime(next, now));
    });
  }, [controller, readSnapshot]);
}
