/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { timelineId, type TimelineClip, type TimelineDataSource, type TimelineEventCue, type TimelineItem } from "../core/contracts";
import { createLocalPlaybackController } from "../core/playback";
import { TimelineEditor, type TimelineEditing, type TimelineEditorProps } from "./TimelineEditor";

const clip = (id: string, start: number, end: number): TimelineClip =>
  ({ kind: "clip", id: timelineId(id), rowId: timelineId("row"), label: id, color: "#456", range: { start, end } });
const cue: TimelineEventCue = { kind: "event-cue", id: timelineId("e"), rowId: timelineId("row"), label: "Hit", color: "#c80", eventType: "test", time: 8 };
const items: TimelineItem[] = [clip("a", 1, 3), clip("b", 3, 5), cue];
const dataSource: TimelineDataSource = {
  subscribe: () => () => undefined, getRevision: () => 1, getDomain: () => ({ kind: "seconds" }), getRange: () => ({ start: 0, end: 10 }),
  getGroups: () => [], getBindings: () => [], getRowCount: () => 1, getRows: () => [{ id: timelineId("row"), label: "row", kind: "track", depth: 0 }],
  getItems: ({ range }) => items.filter(item => item.kind === "clip" ? item.range.start < range.end && item.range.end > range.start : item.time >= range.start && item.time < range.end),
  getKeys: () => [],
};

let calls: unknown[];
const near = (time: number) => expect.closeTo(time, 6);
const ref = (time: number, id: string, mode = "move") => ({ time: near(time), item: id, mode });
const editing = (extra: Partial<TimelineEditing> = {}): TimelineEditing => ({ selectedClipId: null, canEditClip: () => true, canDropFiles: () => false,
  onSelectClip: vi.fn(), onMoveClip: () => calls.push("commit"), onResizeClip: vi.fn(), onDropFiles: vi.fn(), onDelete: vi.fn(), onUndo: vi.fn(), onRedo: vi.fn(), ...extra });
const eventEditing = { selectedId: null, canEdit: () => true, onSelect: vi.fn(), onMove: () => { calls.push("commit"); } };
function show(props: Partial<TimelineEditorProps> = {}) {
  const controller = createLocalPlaybackController(10, 0);
  render(<TimelineEditor dataSource={dataSource} frameRate={10} initialViewState={{ pixelsPerSecond: 100 }} playbackController={controller}
    onScrub={({ time, item, mode }) => calls.push(item ? { time, item: item.id, mode } : time)} {...props} />);
  return controller;
}
const viewport = () => screen.getByRole("application", { name: "Timeline scrubber" });
const element = (id: string) => document.querySelector<HTMLElement>(`[data-clip-id="${id}"], [data-cue-id="${id}"]`)!;
const handle = (id: string, edge: string) => element(id).querySelector<HTMLElement>(`[data-trim-edge="${edge}"]`)!;
const send = (target: Element, type: string, time: number) => fireEvent(target, Object.assign(new Event(type, { bubbles: true, cancelable: true }), { button: 0, pointerId: 1, clientX: time * 100, clientY: 13 }));
const drag = (target: Element, ...times: number[]) => { send(target, "pointerdown", times[0]); for (const time of times.slice(1)) send(target, "pointermove", time); send(target, "pointerup", times.at(-1)!); };

beforeEach(() => {
  calls = [];
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(200);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  Object.assign(HTMLElement.prototype, { setPointerCapture() {}, releasePointerCapture() {}, hasPointerCapture: () => true });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("onScrub for the playhead", () => {
  it("reports each new position of a drag once, and nothing on release", () => {
    show();
    drag(viewport(), 6, 6.01, 6.5, 6.51, 7);
    expect(calls).toEqual([6, 6.5, 7]);
  });
  it("reports a click where the playhead already is", () => {
    show();
    drag(viewport(), 6); drag(viewport(), 6);
    expect(calls).toEqual([6, 6]);
  });
  it("does not report returning to the origin on cancel", () => {
    show();
    send(viewport(), "pointerdown", 6); send(viewport(), "pointermove", 7); send(viewport(), "pointercancel", 7);
    expect(calls).toEqual([6, 7]);
  });
  it("reports steps and jumps, but not the host's own seeks", () => {
    const controller = show();
    void controller.dispatch({ type: "seek", time: 5 });
    expect(calls).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Next frame" }));
    fireEvent.keyDown(viewport(), { key: "ArrowLeft" });
    fireEvent.click(screen.getByRole("button", { name: "Skip to start" }));
    expect(calls).toEqual([near(5.1), 5, 0]);
  });
  it("is silent during playback, except for a drag that pauses it", () => {
    const controller = show({ editing: editing(), eventEditing });
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    fireEvent.click(screen.getByRole("button", { name: "Next frame" }));
    drag(element("a"), 2, 2.5);
    expect(calls).toEqual(["commit"]);
    calls = [];
    drag(viewport(), 6, 7);
    expect(calls).toEqual([6, 7]);
    expect(controller.getSnapshot().playing).toBe(true);
    void controller.dispatch({ type: "pause" });
  });
  it("works without a controller, but not with an unavailable one", () => {
    show({ playbackController: undefined });
    drag(viewport(), 6);
    fireEvent.keyDown(viewport(), { key: "ArrowRight" });
    expect(calls).toEqual([6, near(6.1)]);
    cleanup(); calls = [];
    const off = createLocalPlaybackController(10, 0);
    const snapshot = { ...off.getSnapshot(), available: false };
    show({ playbackController: { ...off, getSnapshot: () => snapshot } });
    drag(viewport(), 6);
    expect(calls).toEqual([]);
  });
});

describe("onScrub for items", () => {
  it("reports the dragged start or edge, after the preview", () => {
    show({ editing: editing(), eventEditing, onEditPreview: edits => calls.push(edits && "preview") });
    drag(element("a"), 2, 2.01, 2.5, 2.51);
    expect(calls).toEqual(["preview", ref(1.5, "a"), "commit", null]);
    calls = []; drag(handle("b", "end"), 5, 5.5);
    expect(calls).toEqual(["preview", ref(5.5, "b", "resize-end"), null]);
    calls = []; drag(handle("b", "start"), 3, 3.5);
    expect(calls).toEqual(["preview", ref(3.5, "b", "resize-start"), null]);
    calls = []; drag(element("e"), 8, 7);
    expect(calls).toEqual(["preview", ref(7, "e"), "commit", null]);
  });
  it("reports the way back to the original position", () => {
    show({ editing: editing() });
    drag(element("a"), 2, 2.5, 2);
    expect(calls).toEqual([ref(1.5, "a"), ref(1, "a"), "commit"]);
  });
  it("reports Canvas edits", () => {
    show({ editing: { onCommit: () => calls.push("commit") } });
    drag(viewport(), 2, 2.5);
    expect(calls).toEqual([ref(1.5, "a"), "commit"]);
  });
  it("reports the shared cut of a rolling edit for the dragged clip", () => {
    show({ editing: editing({ canRollClips: () => true, onRollClips: vi.fn() }) });
    drag(handle("a", "end"), 3, 3.5); drag(handle("b", "start"), 3, 3.5);
    expect(calls).toEqual([ref(3.5, "a", "resize-end"), ref(3.5, "b", "resize-start")]);
  });
  it("reports the dragged item of a group", () => {
    const itemSelection = { items: [{ id: timelineId("a"), kind: "clip" as const }, { id: timelineId("b"), kind: "clip" as const }], onChange: vi.fn(), onMove: () => { calls.push("commit"); } };
    show({ editing: editing(), itemSelection });
    drag(element("b"), 4, 4.5);
    expect(calls).toEqual([ref(3.5, "b"), "commit"]);
    // Keyboard moves follow the item pressed last.
    calls = []; fireEvent.keyDown(viewport(), { key: "ArrowRight", ctrlKey: true });
    expect(calls).toEqual(["commit", ref(3.1, "b")]);
  });
  it("reports keyboard moves after the commit, and none that hit the limit", () => {
    show({ editing: editing({ selectedClipId: timelineId("a") }), eventEditing });
    fireEvent.keyDown(viewport(), { key: "ArrowRight", ctrlKey: true });
    fireEvent.keyDown(element("e"), { key: "ArrowLeft" });
    expect(calls).toEqual(["commit", ref(1.1, "a"), "commit", ref(7.9, "e")]);
    cleanup(); calls = [];
    show({ editing: editing({ selectedClipId: timelineId("start") }), dataSource: { ...dataSource, getItems: () => [clip("start", 0, 1)] } });
    fireEvent.keyDown(viewport(), { key: "ArrowLeft", ctrlKey: true });
    expect(calls).toEqual(["commit"]);
  });
});
