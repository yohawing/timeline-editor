import { createAudioWaveform } from "./waveform";
export { createAudioWaveform } from "./waveform";
import type { TimeRange } from "../core/contracts";
import type { TimelinePlaybackSnapshot } from "../core/playback";
import { clampTimelineLoopRange } from "../core/display";

/** Length of one scrub sample. A newer position cuts it short. */
const SCRUB_SECONDS = 0.12;
/** Shortest time between two scrub samples; positions in between are skipped. */
const SCRUB_INTERVAL = 0.06;
/** Fade at both ends of a scrub sample, against clicks. */
const SCRUB_FADE = 0.004;
/** Envelopes are scheduled this far ahead, past the blocks already rendered. */
const SCRUB_LEAD = 0.01;

type TimelineAudioPlacement = TimeRange & { sourceOffset?: number; loop?: boolean };

/** One audio asset, following fresh host samples in canonical seconds.
 * The caller owns the context and must resume it from a user gesture.
 */
export function createTimelineAudio(context: AudioContext, driftTolerance = 0.08) {
  if (!Number.isFinite(driftTolerance) || driftTolerance <= 0) throw new RangeError("Invalid drift tolerance");
  let buffer: AudioBuffer | null = null;
  let source: AudioBufferSourceNode | null = null;
  let output: GainNode | null = null;
  let volume = 1;
  let generation = 0;
  let disposed = false;
  let anchorStart = 0;
  let anchorOffset = 0;
  let anchorLoop = false;
  let anchorTime = 0;
  let anchorContext = 0;
  let rate = 1;
  let end = 0;
  let lastTime = -Infinity;
  let grain: { node: AudioBufferSourceNode; gain: AudioParam; start: number; fadeOut: number } | null = null;
  let scrubTimer: ReturnType<typeof setTimeout> | undefined;
  let scrubKey = "";
  let scrubbedAt = -Infinity;
  /** Fades the sounding scrub sample out early, once its fade-in is complete. */
  const releaseGrain = () => {
    if (!grain) return;
    const { node, gain, start, fadeOut } = grain;
    const at = Math.max(context.currentTime + SCRUB_LEAD, start + SCRUB_FADE);
    grain = null;
    if (at >= fadeOut) return;
    gain.cancelScheduledValues(fadeOut);
    gain.setValueAtTime(1, at);
    gain.linearRampToValueAtTime(0, at + SCRUB_FADE);
    node.stop(at + SCRUB_FADE);
  };
  const stopScrub = () => {
    if (scrubTimer !== undefined) clearTimeout(scrubTimer);
    scrubTimer = undefined;
    scrubKey = "";
    releaseGrain();
  };
  const playGrain = (offset: number, seconds: number, looping: boolean) => {
    releaseGrain();
    const start = context.currentTime + SCRUB_LEAD;
    const fade = Math.min(SCRUB_FADE, seconds / 2);
    const fadeOut = start + seconds - fade;
    const node = context.createBufferSource();
    const envelope = context.createGain();
    node.buffer = buffer;
    node.loop = looping;
    // Rounding can apply the event at `start` one sample late, after the source
    // has begun; without this that sample would pass at full level and click.
    envelope.gain.value = 0;
    envelope.gain.setValueAtTime(0, start);
    envelope.gain.linearRampToValueAtTime(1, start + fade);
    envelope.gain.setValueAtTime(1, fadeOut);
    envelope.gain.linearRampToValueAtTime(0, start + seconds);
    node.connect(envelope);
    envelope.connect(output ?? context.destination);
    node.onended = () => { node.disconnect(); envelope.disconnect(); };
    node.start(start, offset, seconds);
    grain = { node, gain: envelope.gain, start, fadeOut };
  };
  const stop = () => {
    if (source) {
      source.onended = null;
      source.stop();
      source.disconnect();
      source = null;
    }
  };
  return {
    /** Linear gain, 0..2. Changes gain without restarting playback. */
    setVolume(value: number): void {
      if (!Number.isFinite(value) || value < 0 || value > 2) throw new RangeError("Volume must be between 0 and 2");
      if (disposed || value === volume) return;
      volume = value;
      if (!output) {
        output = context.createGain();
        output.connect(context.destination);
        if (source) { source.disconnect(); source.connect(output); }
      }
      output.gain.setTargetAtTime(value, context.currentTime, 0.01);
    },
    /** Returns null for superseded loads. A failed decode preserves the old asset. */
    async load(bytes: ArrayBuffer | Promise<ArrayBuffer>): Promise<{ duration: number; waveform: readonly number[] } | null> {
      if (disposed) throw new Error("Audio follower is disposed");
      const ticket = ++generation;
      let decoded: AudioBuffer;
      try {
        const data = await bytes;
        if (ticket !== generation || disposed) return null;
        decoded = await context.decodeAudioData(data.slice(0));
      }
      catch (error) { if (ticket !== generation || disposed) return null; throw error; }
      if (ticket !== generation || disposed) return null;
      stop();
      stopScrub();
      buffer = decoded;
      return { duration: decoded.duration, waveform: createAudioWaveform(decoded) };
    },
    /** Call each host frame, and immediately after operations. Set discontinuity
     * for explicit seeks (including seeks smaller than the drift tolerance).
     * No wall-clock projection is performed here. sourceOffset is the media time
     * at placement.start (default zero); loop repeats the full source.
     * Placement end or the transport boundary stops this clip.
     */
    sync(sample: TimelinePlaybackSnapshot, discontinuity = false, placement?: TimelineAudioPlacement): void {
      if (disposed) return;
      if (sample.playing) stopScrub();
      const timelineStart = sample.range?.start ?? 0;
      const start = placement?.start ?? timelineStart;
      const finish = sample.range?.end ?? sample.duration;
      const nextRate = sample.rate ?? 1;
      const loop = sample.looping ? clampTimelineLoopRange(sample.loopRange, { start: timelineStart, end: finish }) : null;
      const boundary = Math.min(loop?.end ?? finish, placement?.end ?? finish);
      const elapsed = sample.time - start;
      const sourceOffset = placement?.sourceOffset ?? 0;
      const looping = placement?.loop ?? false;
      const mediaTime = elapsed + sourceOffset;
      const offset = looping && buffer ? mediaTime % buffer.duration : mediaTime;
      const backwards = sample.time < lastTime;
      lastTime = sample.time;
      if (!buffer || !sample.available || !sample.playing || context.state !== "running" ||
          ![start, finish, boundary, sample.time, nextRate].every(Number.isFinite) || nextRate <= 0 ||
          elapsed < 0 || !Number.isFinite(sourceOffset) || sourceOffset < 0 || offset < 0 || offset >= buffer.duration || sample.time >= boundary) {
        stop(); return;
      }
      const predicted = anchorTime + (context.currentTime - anchorContext) * rate;
      if (source && !discontinuity && !backwards && nextRate === rate && boundary === end && start === anchorStart && sourceOffset === anchorOffset && looping === anchorLoop &&
          Math.abs(predicted - sample.time) <= driftTolerance) return;
      stop();
      const node = context.createBufferSource();
      node.buffer = buffer;
      node.loop = looping;
      node.playbackRate.value = nextRate;
      node.connect(output ?? context.destination);
      anchorStart = start; anchorOffset = sourceOffset; anchorLoop = looping;
      anchorTime = sample.time;
      anchorContext = context.currentTime;
      rate = nextRate;
      end = boundary;
      source = node;
      // Retain the ended source as an anchor until the host reaches the end,
      // wraps, seeks or drifts. A slightly late sample must not replay the tail.
      node.onended = () => { node.disconnect(); };
      node.start(anchorContext, offset, looping ? boundary - sample.time : Math.min(buffer.duration - offset, boundary - sample.time));
    },
    /** Sounds a short sample at `time`; made for the editor's `onScrub`, while the
     * transport is stopped. Call it for every new position: samples are
     * spaced out, and the latest position always sounds. Repeating a position
     * while it sounds is ignored. Needs a running context, like `sync`; without a
     * placement, audio zero is timeline zero.
     */
    scrub(time: number, placement?: TimelineAudioPlacement): void {
      if (disposed || !buffer || context.state !== "running") return;
      const looping = placement?.loop ?? false;
      const mediaTime = time - (placement?.start ?? 0) + (placement?.sourceOffset ?? 0);
      const offset = looping ? mediaTime % buffer.duration : mediaTime;
      const seconds = Math.min(SCRUB_SECONDS, (placement?.end ?? Infinity) - time, looping ? Infinity : buffer.duration - offset);
      // A position without sound also silences the previous one.
      if (!(time >= (placement?.start ?? -Infinity) && offset >= 0 && seconds > 0)) { stopScrub(); return; }
      const now = context.currentTime;
      const key = `${offset}:${seconds}`;
      const repeated = key === scrubKey && now - scrubbedAt < SCRUB_SECONDS;
      scrubKey = key;
      scrubbedAt = now;
      if (repeated) return;
      if (scrubTimer !== undefined) clearTimeout(scrubTimer);
      scrubTimer = undefined;
      const wait = grain ? grain.start + SCRUB_INTERVAL - now : 0;
      if (wait <= 0) playGrain(offset, seconds, looping);
      else scrubTimer = setTimeout(() => { scrubTimer = undefined; if (context.state === "running") playGrain(offset, seconds, looping); }, wait * 1000);
    },
    /** Silences `scrub`. `sync` does this by itself once playback runs. */
    stopScrub,
    clear(): void { ++generation; stop(); stopScrub(); buffer = null; },
    dispose(): void { disposed = true; ++generation; stop(); stopScrub(); buffer = null; output?.disconnect(); output = null; },
  };
}
