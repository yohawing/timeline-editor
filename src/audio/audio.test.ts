import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTimelineAudio } from "./index";
import type { TimelinePlaybackSnapshot } from "../core/playback";

const sample = (time: number, overrides: Partial<TimelinePlaybackSnapshot> = {}): TimelinePlaybackSnapshot => ({ available: true, time, duration: 12, playing: true, looping: false, ...overrides });
function fixture() {
  const nodes: { start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn>; playbackRate: { value: number }; onended: (() => void) | null }[] = [];
  const context = {
    currentTime: 0, state: "running", destination: {},
    decodeAudioData: vi.fn(async () => ({ duration: 20, length: 0, numberOfChannels: 0 } as AudioBuffer)),
    createGain: vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn(), gain: { setTargetAtTime: vi.fn(), setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), cancelScheduledValues: vi.fn() } })),
    createBufferSource: () => {
      const node = { start: vi.fn(), stop: vi.fn(), connect: vi.fn(), disconnect: vi.fn(), playbackRate: { value: 1 }, onended: null };
      nodes.push(node); return node;
    },
  };
  const audio = createTimelineAudio(context as unknown as AudioContext);
  return { audio, context, nodes };
}
describe("audio follows the host clock", () => {
  it("updates gain without restarting the source and releases it on dispose", async () => {
    const { audio, context, nodes } = fixture(); await audio.load(new ArrayBuffer(0));
    audio.sync(sample(0)); audio.setVolume(0.25); audio.sync(sample(0));
    expect(nodes).toHaveLength(1);
    const gain = context.createGain.mock.results[0].value;
    expect(gain.gain.setTargetAtTime).toHaveBeenCalledWith(0.25, 0, 0.01);
    audio.setVolume(0.25); expect(gain.gain.setTargetAtTime).toHaveBeenCalledTimes(1);
    expect(() => audio.setVolume(Number.NaN)).toThrow(RangeError);
    expect(() => audio.setVolume(-1)).toThrow(RangeError);
    audio.dispose(); expect(gain.disconnect).toHaveBeenCalled();
  });
  it("starts only inside the placed clip and resyncs after moving it", async () => {
    const { audio, nodes } = fixture(); await audio.load(new ArrayBuffer(0));
    audio.sync(sample(1), false, { start: 3, end: 8 }); expect(nodes).toHaveLength(0);
    audio.sync(sample(4), false, { start: 3, end: 8 });
    expect(nodes[0].start).toHaveBeenCalledWith(0, 1, 4);
    audio.sync(sample(4), false, { start: 2, end: 7 });
    expect(nodes[1].start).toHaveBeenCalledWith(0, 2, 3);
    audio.sync(sample(7), false, { start: 2, end: 7 }); expect(nodes[1].stop).toHaveBeenCalled();
  });
  it("resyncs a changed audio origin and does not replay a naturally ended tail", async () => {
    const { audio, context, nodes } = fixture(); await audio.load(new ArrayBuffer(0));
    audio.sync(sample(3));
    audio.sync(sample(3, { range: { start: 2, end: 12 } }));
    expect(nodes).toHaveLength(2);
    expect(nodes[1].start).toHaveBeenCalledWith(0, 1, 9);
    context.currentTime = 9;
    nodes[1].onended?.();
    audio.sync(sample(11.98, { range: { start: 2, end: 12 } }));
    expect(nodes).toHaveLength(2);
    audio.sync(sample(2, { range: { start: 2, end: 12 } }));
    expect(nodes).toHaveLength(3);
  });
  it("supersedes a pending decode as soon as the next file read begins", async () => {
    const { audio, context } = fixture();
    let finishDecode!: (buffer: AudioBuffer) => void;
    let finishRead!: (bytes: ArrayBuffer) => void;
    context.decodeAudioData.mockImplementationOnce(() => new Promise((resolve) => { finishDecode = resolve; }));
    const first = audio.load(new ArrayBuffer(0)); await Promise.resolve();
    const second = audio.load(new Promise((resolve) => { finishRead = resolve; }));
    finishDecode({ duration: 2, length: 0, numberOfChannels: 0 } as AudioBuffer);
    expect(await first).toBeNull();
    finishRead(new ArrayBuffer(0)); expect(await second).toEqual({ duration: 20, waveform: [] });
  });
  it("keeps continuous frames on one source, resyncs drift and explicit small seeks", async () => {
    const { audio, context, nodes } = fixture(); await audio.load(new ArrayBuffer(0));
    audio.sync(sample(0)); context.currentTime = 0.02; audio.sync(sample(0.02));
    expect(nodes).toHaveLength(1);
    audio.sync(sample(0.03), true); expect(nodes).toHaveLength(2);
    expect(nodes[0].stop).toHaveBeenCalledOnce();
    context.currentTime = 1; audio.sync(sample(2)); expect(nodes).toHaveLength(3);
    audio.sync(sample(2, { playing: false })); expect(nodes[2].stop).toHaveBeenCalledOnce();
  });
  it("bounds long audio, applies rate, restarts at loop wrap, and stays silent after short audio", async () => {
    const { audio, context, nodes } = fixture(); await audio.load(new ArrayBuffer(0));
    audio.sync(sample(3, { rate: 2, looping: true, loopRange: { start: 2, end: 4 } }));
    expect(nodes[0].start).toHaveBeenCalledWith(0, 3, 1);
    expect(nodes[0].playbackRate.value).toBe(2);
    context.currentTime = 0.5; audio.sync(sample(2, { rate: 2, looping: true, loopRange: { start: 2, end: 4 } }));
    expect(nodes).toHaveLength(2);
    audio.sync(sample(12)); expect(nodes[1].stop).toHaveBeenCalledOnce();
    context.decodeAudioData.mockResolvedValueOnce({ duration: 1, length: 0, numberOfChannels: 0 } as AudioBuffer);
    await audio.load(new ArrayBuffer(0)); audio.sync(sample(2)); expect(nodes).toHaveLength(2);
    audio.sync(sample(0)); expect(nodes).toHaveLength(3);
  });
  it("keeps the old asset on decode failure and discards superseded/cleared loads", async () => {
    const { audio, context, nodes } = fixture(); await audio.load(new ArrayBuffer(0));
    context.decodeAudioData.mockRejectedValueOnce(new Error("bad file"));
    await expect(audio.load(new ArrayBuffer(0))).rejects.toThrow("bad file");
    audio.sync(sample(0)); expect(nodes).toHaveLength(1);
    let resolve!: (buffer: AudioBuffer) => void;
    context.decodeAudioData.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    const pending = audio.load(new ArrayBuffer(0)); await Promise.resolve();
    await audio.load(new ArrayBuffer(0)); resolve({ duration: 1, length: 0, numberOfChannels: 0 } as AudioBuffer);
    expect(await pending).toBeNull(); audio.sync(sample(2)); expect(nodes).toHaveLength(2);
    context.decodeAudioData.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    const cleared = audio.load(new ArrayBuffer(0)); await Promise.resolve(); audio.clear(); resolve({ duration: 20, length: 0, numberOfChannels: 0 } as AudioBuffer);
    expect(await cleared).toBeNull(); audio.sync(sample(0)); expect(nodes).toHaveLength(2);
    audio.dispose(); await expect(audio.load(new ArrayBuffer(0))).rejects.toThrow("disposed");
  });
  it("maps negative range starts to audio zero and stops when context suspends", async () => {
    const { audio, context, nodes } = fixture(); await audio.load(new ArrayBuffer(0));
    audio.sync(sample(-1, { range: { start: -2, end: 10 } }));
    expect(nodes[0].start).toHaveBeenCalledWith(0, 1, 11);
    context.state = "suspended"; audio.sync(sample(0)); expect(nodes[0].disconnect).toHaveBeenCalled();
  });
});

it("loops a trimmed source without restarting on each source wrap", async () => {
  const { audio, nodes, context } = fixture(); await audio.load(new ArrayBuffer(0));
  const placement = { start: 5, end: 60, sourceOffset: 3, loop: true };
  audio.sync(sample(24, { duration: 60 }), false, placement);
  expect(nodes[0]).toMatchObject({ loop: true });
  expect(nodes[0].start).toHaveBeenCalledWith(0, 2, 36);
  context.currentTime = 20;
  audio.sync(sample(44, { duration: 60 }), false, placement);
  expect(nodes).toHaveLength(1);
  audio.sync(sample(44, { duration: 60 }), false, { ...placement, sourceOffset: 4 });
  expect(nodes).toHaveLength(2);
  expect(nodes[1].start).toHaveBeenCalledWith(20, 3, 16);
  audio.sync(sample(60, { duration: 60 }), false, placement);
  expect(nodes[1].stop).toHaveBeenCalled();
});


it("plays a negative placement from the matching source offset at frame zero and on loop restart", async () => {
  const { audio, nodes } = fixture(); await audio.load(new ArrayBuffer(0));
  const placement = { start: -2, end: 18 };
  audio.sync(sample(0), false, placement);
  expect(nodes[0].start).toHaveBeenCalledWith(0, 2, 12);
  audio.sync(sample(5), true, placement);
  expect(nodes[1].start).toHaveBeenCalledWith(0, 7, 7);
  audio.sync(sample(0, { looping: true, loopRange: { start: 0, end: 5 } }), true, placement);
  expect(nodes[2].start).toHaveBeenCalledWith(0, 2, 5);
  audio.dispose();
});

describe("scrub samples", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  const offsets = (nodes: ReturnType<typeof fixture>["nodes"]) => nodes.map(node => node.start.mock.calls[0][1]);
  async function loaded() {
    const f = fixture(); await f.audio.load(new ArrayBuffer(0));
    /** Timers and the audio clock move together. */
    const wait = (ms: number) => { for (let i = 0; i < ms; i += 5) { f.context.currentTime += 0.005; vi.advanceTimersByTime(5); } };
    return { ...f, wait };
  }

  it("sounds one short faded sample at the position", async () => {
    const { audio, context, nodes, wait } = await loaded();
    audio.scrub(4); wait(500);
    expect(nodes).toHaveLength(1);
    expect(nodes[0].start).toHaveBeenCalledWith(0.01, 4, 0.12);
    const { gain } = context.createGain.mock.results[0].value;
    expect(gain).toMatchObject({ value: 0 }); // silent before the first event, or the first sample can click
    expect(gain.setValueAtTime.mock.calls[0]).toEqual([0, 0.01]);
    expect(gain.linearRampToValueAtTime.mock.calls.at(-1)).toEqual([0, 0.13]);
  });
  it("spaces out a fast drag, fades each sample into the next and always ends on the last position", async () => {
    const { audio, context, nodes, wait } = await loaded();
    for (let i = 0; i <= 20; i++) { audio.scrub(5 + i / 10); wait(10); }
    wait(300);
    expect(nodes.length).toBeGreaterThanOrEqual(3);
    expect(nodes.length).toBeLessThanOrEqual(5);
    expect(offsets(nodes)[0]).toBe(5);
    expect(offsets(nodes).at(-1)).toBe(7);
    const starts = nodes.map(node => node.start.mock.calls[0][0] as number);
    starts.slice(1).forEach((start, i) => expect(start - starts[i]).toBeGreaterThan(0.055));
    nodes.slice(0, -1).forEach((node, i) => { expect(node.stop.mock.calls[0][0]).toBeCloseTo(starts[i + 1] + 0.004, 6); });
    expect(nodes.at(-1)!.stop).not.toHaveBeenCalled();
    expect(context.createGain).toHaveBeenCalledTimes(nodes.length);
  });
  it("ignores a snapped position repeated by pointer moves, but sounds a later return to it", async () => {
    const { audio, nodes, wait } = await loaded();
    for (let i = 0; i < 40; i++) { audio.scrub(3); wait(10); }
    expect(nodes).toHaveLength(1);
    wait(200); audio.scrub(3); expect(nodes).toHaveLength(2);
  });
  it("respects the placement and stays silent outside the audio", async () => {
    const { audio, nodes, wait } = await loaded();
    const placement = { start: 3, end: 8, sourceOffset: 2 };
    audio.scrub(2.9, placement); audio.scrub(8, placement); audio.scrub(-1); audio.scrub(20); audio.scrub(Number.NaN); wait(200);
    expect(nodes).toHaveLength(0);
    audio.scrub(4, placement); expect(nodes[0].start).toHaveBeenCalledWith(expect.any(Number), 3, 0.12);
    wait(200); audio.scrub(7.95, placement);
    expect(nodes[1].start.mock.calls[0][2]).toBeCloseTo(0.05, 6);
    wait(200); audio.scrub(24, { start: 3, end: 60, loop: true });
    expect(nodes[2]).toMatchObject({ loop: true }); expect(offsets(nodes)[2]).toBe(1);
  });
  it("drops the pending sample when playback starts, on stopScrub, clear and a suspended context", async () => {
    const { audio, context, nodes, wait } = await loaded();
    audio.scrub(1); wait(10); audio.scrub(2); audio.sync(sample(2)); wait(200);
    expect(offsets(nodes)).toEqual([1, 2]); // the second one is the follower
    expect(nodes[1].start).toHaveBeenCalledWith(expect.any(Number), 2, 10);
    expect(nodes[0].stop).toHaveBeenCalledOnce();
    audio.sync(sample(2, { playing: false }));
    audio.scrub(3); wait(10); audio.scrub(4); audio.stopScrub(); wait(200); expect(nodes).toHaveLength(3);
    audio.scrub(4); audio.sync(sample(4, { playing: false })); expect(nodes[3].stop).not.toHaveBeenCalled();
    context.state = "suspended"; wait(200); audio.scrub(5); expect(nodes).toHaveLength(4);
    context.state = "running"; audio.clear(); audio.scrub(6); expect(nodes).toHaveLength(4);
  });
});
