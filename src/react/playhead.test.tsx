/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { TimelineDataSource } from "../core/contracts";
import { createLocalPlaybackController, type TimelinePlaybackController, type TimelinePlaybackSnapshot } from "../core/playback";
import { TimelineEditor, type TimelineEditorHandle, type TimelineEditorProps } from "./TimelineEditor";

const NOW = 1_700_000_000_000;
const source: TimelineDataSource = {
  subscribe: () => () => undefined, getRevision: () => 1, getDomain: () => ({ kind: "seconds" }), getRange: () => ({ start: 0, end: 100 }),
  getGroups: () => [], getBindings: () => [], getRowCount: () => 0, getRows: () => [], getItems: () => [], getKeys: () => [],
};

function host(initial: Partial<TimelinePlaybackSnapshot> = {}) {
  let snapshot: TimelinePlaybackSnapshot = { available: true, time: 0, duration: 100, playing: false, looping: false, sampledAtUnixMs: NOW, ...initial };
  const listeners = new Set<() => void>();
  const controller: TimelinePlaybackController = {
    getSnapshot: () => snapshot,
    subscribe: listener => { listeners.add(listener); return () => listeners.delete(listener); },
    dispatch: vi.fn(),
  };
  return { controller, emit: (next: Partial<TimelinePlaybackSnapshot>) => act(() => { snapshot = { ...snapshot, sampledAtUnixMs: Date.now(), ...next }; listeners.forEach(listener => listener()); }) };
}

// 1000px wide at 100px/s: the view shows 10 seconds.
const editor = (props: Partial<TimelineEditorProps> = {}) => <TimelineEditor dataSource={source} frameRate={10} initialViewState={{ pixelsPerSecond: 100 }} {...props} />;
const viewport = () => screen.getByRole("application", { name: "Timeline scrubber" });
const headX = () => Number(/translate3d\(([-\d.]+)px/.exec(document.querySelector<HTMLElement>(".timeline-editor__playhead")!.style.transform)![1]);
const readout = () => screen.getByRole("button", { name: "Current time" }).textContent;
const scrollTo = (left: number) => { viewport().scrollLeft = left; fireEvent.scroll(viewport()); };

let frames: FrameRequestCallback[] = [];
const runFrame = () => act(() => { const pending = frames; frames = []; pending.forEach(callback => callback(0)); });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval", "performance"] });
  vi.setSystemTime(NOW);
  frames = [];
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(200);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { frames.push(callback); return frames.length; });
  vi.stubGlobal("cancelAnimationFrame", () => { frames = []; });
  Object.assign(HTMLElement.prototype, { setPointerCapture() {}, releasePointerCapture() {}, hasPointerCapture: () => true });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("keeps the projected playhead and readout when the editor re-renders while playing", () => {
  const { controller } = host({ time: 1, playing: true });
  const view = render(editor({ playbackController: controller }));
  vi.setSystemTime(NOW + 500);
  runFrame();
  expect(headX()).toBeCloseTo(150);
  scrollTo(20);
  expect(headX()).toBeCloseTo(130);
  view.rerender(editor({ playbackController: controller, frameRate: 20 }));
  expect(headX()).toBeCloseTo(130);
  expect(readout()).toContain("0030");
});

it("holds the head through a small clock correction and follows seeks, large corrections and pauses at once", () => {
  const { controller, emit } = host({ time: 1, playing: true });
  render(editor({ playbackController: controller }));
  vi.setSystemTime(NOW + 500);
  runFrame();
  emit({ time: 1.4 });
  runFrame();
  expect(headX()).toBeCloseTo(150);
  vi.setSystemTime(NOW + 700);
  runFrame();
  expect(headX()).toBeCloseTo(160);
  emit({ time: 1.2 });
  runFrame();
  expect(headX()).toBeCloseTo(120);
  emit({ time: 1.1, playing: false });
  expect(headX()).toBeCloseTo(110);
});

it("applies the editor's own small seek and a controller change without holding", () => {
  const local = createLocalPlaybackController(100, 5);
  local.dispatch({ type: "play", target: null });
  const view = render(editor({ playbackController: local, frameRate: 10 }));
  runFrame();
  expect(headX()).toBeCloseTo(500);
  fireEvent.click(screen.getByRole("button", { name: "Previous frame" }));
  runFrame();
  expect(headX()).toBeCloseTo(490);
  view.rerender(editor({ playbackController: host({ time: 4.8, playing: true }).controller }));
  runFrame();
  expect(headX()).toBeCloseTo(480);
  act(() => local.dispatch({ type: "pause", target: null }));
});

it("reveals a paused seek at 20% of the view and leaves a visible head alone", () => {
  const { controller, emit } = host({ time: 2 });
  const onViewStateChange = vi.fn();
  render(editor({ playbackController: controller, onViewStateChange }));
  expect(viewport().scrollLeft).toBe(0);
  emit({ time: 9 });
  expect(viewport().scrollLeft).toBe(0);
  emit({ time: 50 });
  expect(viewport().scrollLeft).toBeCloseTo(4800);
  expect(headX()).toBeCloseTo(200);
  expect(onViewStateChange.mock.calls.at(-1)![0].pixelsPerSecond).toBe(100);
  // Browsing away without a time change stays put.
  scrollTo(0);
  emit({ sampledAtUnixMs: NOW + 5 });
  expect(viewport().scrollLeft).toBe(0);
  emit({ time: 100 });
  expect(viewport().scrollLeft).toBeCloseTo(9000);
});

it("does not reveal the initial time", () => {
  const { controller } = host({ time: 50 });
  render(editor({ playbackController: controller }));
  expect(viewport().scrollLeft).toBe(0);
});

it.each([undefined, 50])("reveals toolbar, shortcut and typed seeks (controller at %s)", initial => {
  const controller = initial === undefined ? undefined : createLocalPlaybackController(100, initial);
  render(editor({ playbackController: controller }));
  fireEvent.click(screen.getByRole("button", { name: "Skip to end" }));
  expect(viewport().scrollLeft).toBeCloseTo(9000);
  fireEvent.keyDown(viewport(), { key: "ArrowUp" });
  expect(viewport().scrollLeft).toBe(0);
  scrollTo(3000);
  // Already at the start: the command still brings the head back.
  fireEvent.click(screen.getByRole("button", { name: "Skip to start" }));
  expect(viewport().scrollLeft).toBe(0);
  fireEvent.click(screen.getByRole("button", { name: "Current time" }));
  const input = screen.getByRole("spinbutton", { name: "Current frame" });
  fireEvent.change(input, { target: { value: "400" } });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(viewport().scrollLeft).toBeCloseTo(3800);
  scrollTo(0);
  fireEvent.click(screen.getByRole("button", { name: "Next frame" }));
  expect(viewport().scrollLeft).toBeCloseTo(3810);
});

it("while playing follows seeks but not steady playback or a loop wrap", () => {
  const { controller, emit } = host({ time: 95, playing: true, looping: true });
  render(editor({ playbackController: controller }));
  scrollTo(5000);
  vi.setSystemTime(NOW + 1000);
  emit({ time: 96.1 });
  runFrame();
  expect(viewport().scrollLeft).toBe(5000);
  vi.setSystemTime(NOW + 5000);
  emit({ time: 0.1 });
  runFrame();
  expect(viewport().scrollLeft).toBe(5000);
  emit({ time: 30 });
  expect(viewport().scrollLeft).toBeCloseTo(2800);
  emit({ time: 29.95, playing: false });
  scrollTo(0);
  emit({ time: 29.95, playing: true });
  expect(viewport().scrollLeft).toBe(0);
});

it("does not scroll during a pointer scrub", () => {
  const { controller, emit } = host({ time: 2 });
  render(editor({ playbackController: controller }));
  const pointer = (type: string) => { const event = new Event(type, { bubbles: true }); Object.assign(event, { button: 0, pointerId: 1, clientX: 300, clientY: 5 }); fireEvent(viewport(), event); };
  pointer("pointerdown");
  emit({ time: 50 });
  expect(viewport().scrollLeft).toBe(0);
  pointer("pointerup");
});

it("reveals an arbitrary time through handleRef", () => {
  const handleRef = createRef<TimelineEditorHandle>();
  render(editor({ handleRef }));
  act(() => handleRef.current!.revealTime(5));
  expect(viewport().scrollLeft).toBe(0);
  act(() => handleRef.current!.revealTime(50));
  expect(viewport().scrollLeft).toBeCloseTo(4800);
});
