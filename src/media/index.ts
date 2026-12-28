import type { TimeRange, TimelinePlaybackTarget } from "../core/contracts";
import type { TimelinePlaybackController, TimelinePlaybackSnapshot } from "../core/playback";
import { clampTimelineLoopRange, clampTimelineTime } from "../core/display";

const SAMPLE_INTERVAL_MS = 100;
/** Two reads of the media clock this close together may return the same value. */
const CLOCK_GRANULARITY_MS = 50;

export interface MediaPlaybackControllerOptions {
  /** Playback bounds in media seconds; defaults to the whole media. */
  range?: TimeRange;
}

export interface MediaPlaybackController extends TimelinePlaybackController {
  /** Stops observing the element and hands `media.loop` back. Does not pause it. */
  dispose(): void;
}

function assertRange(range: TimeRange): TimeRange {
  if (!Number.isFinite(range.start) || !Number.isFinite(range.end) || range.end <= range.start) throw new RangeError("Invalid playback range");
  return { start: range.start, end: range.end };
}

function sameRange(left: TimeRange | null | undefined, right: TimeRange | null | undefined): boolean {
  return left?.start === right?.start && left?.end === right?.end;
}

/**
 * Drives an `<audio>` or `<video>` element as a timeline playback controller.
 *
 * `sampledAtUnixMs` is reported only while the media clock is known to advance,
 * so the playhead waits for slow starts, seeks and buffering instead of running
 * ahead. Looping is handled here (`media.loop` seeds it, then is turned off)
 * because the native flag cannot loop a sub-range.
 * The returned promise of a `play` command rejects when the browser refuses it.
 */
export function createMediaPlaybackController(media: HTMLMediaElement, options: MediaPlaybackControllerOptions = {}): MediaPlaybackController {
  let requestedRange = options.range ? assertRange(options.range) : null;
  let requestedLoop: TimeRange | null = null;
  let looping = media.loop;
  media.loop = false;
  let target: TimelinePlaybackTarget | null = null;
  /** Survives the native pause at the end of the media, so a loop can continue. */
  let wantsPlayback = !media.paused;
  /** False from a play request until `playing`, and from `waiting` until `playing`. */
  let clockStarted = !media.paused && media.readyState >= 3;
  let lastTime = media.currentTime;
  let lastTimeReadAt = Date.now();
  /** The clock moved between the last two reads of the same continuous run. */
  let clockAdvanced = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  const listeners = new Set<() => void>();

  const available = () => media.readyState >= 1 && !media.error && (requestedRange !== null || (Number.isFinite(media.duration) && media.duration > 0));
  const playbackRange = (): TimeRange => {
    if (!available()) return { start: 0, end: 0 };
    const end = Number.isFinite(media.duration) ? media.duration : Infinity;
    if (requestedRange) {
      const range = { start: Math.max(0, requestedRange.start), end: Math.min(end, requestedRange.end) };
      if (range.end > range.start) return range;
    }
    return { start: 0, end: Number.isFinite(end) ? end : requestedRange?.end ?? 0 };
  };
  const loopBounds = () => { const range = playbackRange(); return clampTimelineLoopRange(requestedLoop, range) ?? range; };
  /** `ended` with looping on is a loop waiting to restart, not a stop. */
  const isPlaying = () => !media.error && (media.ended ? looping && wantsPlayback : !media.paused);

  const read = (): TimelinePlaybackSnapshot => {
    const isAvailable = available();
    const range = playbackRange();
    const playing = isAvailable && isPlaying();
    const now = Date.now();
    const mediaTime = media.currentTime;
    clockAdvanced = mediaTime > lastTime || (mediaTime === lastTime && clockAdvanced && now - lastTimeReadAt < CLOCK_GRANULARITY_MS);
    if (mediaTime !== lastTime) { lastTime = mediaTime; lastTimeReadAt = now; }
    const clockRunning = playing && clockStarted && clockAdvanced && !media.seeking && !media.paused;
    return {
      available: isAvailable,
      time: isAvailable ? clampTimelineTime(mediaTime, range) : 0,
      duration: range.end - range.start,
      range,
      playing,
      looping,
      rate: media.playbackRate > 0 ? media.playbackRate : 1,
      loopRange: isAvailable ? clampTimelineLoopRange(requestedLoop, range) : null,
      target,
      ...(clockRunning ? { sampledAtUnixMs: lastTimeReadAt } : {}),
    };
  };
  let snapshot = read();

  const publish = () => {
    if (disposed) return;
    const previous = snapshot;
    const next = read();
    if (previous.available === next.available && previous.time === next.time && previous.playing === next.playing &&
        previous.looping === next.looping && previous.rate === next.rate && previous.target === next.target &&
        previous.sampledAtUnixMs === next.sampledAtUnixMs && sameRange(previous.range, next.range) && sameRange(previous.loopRange, next.loopRange)) return;
    snapshot = next;
    listeners.forEach(listener => listener());
  };

  /** The clock must advance from the current position before it is projected again. */
  const restartClock = () => { lastTime = media.currentTime; lastTimeReadAt = Date.now(); clockAdvanced = false; };
  const moveTo = (time: number) => { media.currentTime = time; restartClock(); };
  const stop = () => { wantsPlayback = false; media.pause(); };
  const start = (): Promise<void> => {
    if (media.paused) clockStarted = false;
    wantsPlayback = true;
    return Promise.resolve(media.play()).catch((error: unknown) => {
      // `pause()` or a new source interrupted the request; the media events report the state.
      if (disposed || (error as { name?: unknown } | null)?.name === "AbortError") return;
      stop();
      update();
      throw error;
    });
  };
  /** Wraps or stops at the end of the active range. */
  const enforceEnd = () => {
    if (!available() || !isPlaying() || media.seeking) return;
    const bounds = looping ? loopBounds() : playbackRange();
    if (!media.ended && media.currentTime < bounds.end) return;
    // Let the element end by itself so the host still receives `ended`.
    if (!looping && bounds.end >= media.duration) return;
    if (looping) {
      moveTo(bounds.start);
      // Nobody is waiting on this request; a refusal shows up as a stopped snapshot.
      if (media.paused) start().catch(() => undefined);
    } else {
      stop();
      if (media.currentTime !== bounds.end) moveTo(bounds.end);
    }
  };
  const schedule = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    if (disposed || !available() || !isPlaying()) return;
    // Wake early for the end of the range so a loop does not overshoot by a full sample.
    const remaining = snapshot.sampledAtUnixMs === undefined ? SAMPLE_INTERVAL_MS
      : ((looping ? loopBounds() : playbackRange()).end - media.currentTime) / media.playbackRate * 1000;
    timer = setTimeout(update, Math.max(4, Math.min(SAMPLE_INTERVAL_MS, remaining)));
  };
  function update() {
    if (disposed) return;
    enforceEnd();
    publish();
    schedule();
  }

  const onEvent = (event: Event) => {
    switch (event.type) {
      case "play": wantsPlayback = true; break;
      case "playing": clockStarted = true; break;
      case "waiting": clockStarted = false; break;
      case "emptied": wantsPlayback = false; clockStarted = false; restartClock(); break;
      case "pause":
        // A stale pause event may arrive after a loop already restarted playback.
        if (media.paused) { clockStarted = false; if (!media.ended || !looping) wantsPlayback = false; }
        break;
      case "seeking": restartClock(); break;
      case "timeupdate":
        // Samples come from the timer; this only catches the end in throttled tabs.
        if (looping ? media.currentTime < loopBounds().end : media.currentTime < playbackRange().end) return;
        break;
    }
    update();
  };
  const events = ["play", "playing", "pause", "waiting", "seeking", "seeked", "ended", "timeupdate", "ratechange", "loadedmetadata", "durationchange", "emptied", "error"];
  events.forEach(type => media.addEventListener(type, onEvent));
  schedule();

  return {
    getSnapshot: () => snapshot,
    subscribe: listener => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    dispatch: command => {
      if (disposed) return;
      switch (command.type) {
        case "play": {
          target = command.target;
          if (available() && !isPlaying()) {
            const range = playbackRange();
            const bounds = looping ? loopBounds() : range;
            if (media.ended || media.currentTime >= bounds.end) moveTo(bounds.start);
            else if (media.currentTime < range.start) moveTo(range.start);
          }
          const result = start();
          update();
          return result;
        }
        case "pause":
          stop();
          break;
        case "seek": {
          const time = available() ? clampTimelineTime(command.time, playbackRange()) : command.time;
          if (Number.isFinite(time)) moveTo(time);
          break;
        }
        case "setLooping": looping = command.looping; break;
        case "setLoopRange": requestedLoop = command.range && { ...command.range }; break;
        case "setRate": media.playbackRate = Number.isFinite(command.rate) && command.rate > 0 ? command.rate : 1; break;
        case "setPlaybackRange": {
          requestedRange = assertRange(command.range);
          const time = clampTimelineTime(media.currentTime, playbackRange());
          if (available() && time !== media.currentTime) moveTo(time);
          break;
        }
      }
      target = command.target;
      update();
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      media.loop = looping;
      if (timer !== undefined) clearTimeout(timer);
      events.forEach(type => media.removeEventListener(type, onEvent));
      listeners.clear();
    },
  };
}
