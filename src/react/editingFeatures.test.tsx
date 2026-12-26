/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { timelineId, type TimelineClip, type TimelineDataSource, type TimelineEventCue, type TimelineItem } from "../core/contracts";
import { createLocalPlaybackController } from "../core/playback";
import { TimelineEditor, type TimelineEditing, type TimelineEditorProps } from "./TimelineEditor";

const clip = (id: string, start: number, end: number, extra: Partial<TimelineClip> = {}): TimelineClip =>
  ({ kind: "clip", id: timelineId(id), rowId: timelineId("row"), label: id, color: "#456", range: { start, end }, ...extra });
const cue: TimelineEventCue = { kind: "event-cue", id: timelineId("e"), rowId: timelineId("row"), label: "Hit", color: "#c80", eventType: "test", time: 5 };
const source = (...items: TimelineItem[]): TimelineDataSource => ({
  subscribe: () => () => undefined, getRevision: () => 1, getDomain: () => ({ kind: "seconds" }), getRange: () => ({ start: 0, end: 10 }),
  getGroups: () => [], getBindings: () => [], getRowCount: () => 1, getRows: () => [{ id: timelineId("row"), label: "row", kind: "track", depth: 0 }],
  getItems: vi.fn(({ range }) => items.filter(item => item.kind === "clip" ? item.range.start < range.end && item.range.end > range.start : item.time >= range.start && item.time < range.end)),
  getKeys: () => [],
});
const editing = (extra: Partial<TimelineEditing> = {}): TimelineEditing => ({ selectedClipId: null, canEditClip: () => true, canDropFiles: () => false,
  onSelectClip: vi.fn(), onMoveClip: vi.fn(), onResizeClip: vi.fn(), onDropFiles: vi.fn(), onDelete: vi.fn(), onUndo: vi.fn(), onRedo: vi.fn(), ...extra });
const show = (dataSource: TimelineDataSource, props: Partial<TimelineEditorProps> = {}) => render(<TimelineEditor dataSource={dataSource} frameRate={10} initialViewState={{ pixelsPerSecond: 100 }} {...props} />);

const viewport = () => screen.getByRole("application", { name: "Timeline scrubber" });
const element = (id: string) => document.querySelector<HTMLElement>(`[data-clip-id="${id}"], [data-cue-id="${id}"]`)!;
const handle = (id: string, edge: string) => element(id).querySelector<HTMLElement>(`[data-trim-edge="${edge}"]`)!;
const send = (target: Element, type: string, time: number, extra = {}) => fireEvent(target, Object.assign(new Event(type, { bubbles: true, cancelable: true }), { button: 0, pointerId: 1, clientX: time * 100, clientY: 13, ...extra }));
function drag(target: Element, from: number, to: number, extra = {}) {
  send(target, "pointerdown", from, extra); send(target, "pointermove", to, extra); send(target, "pointerup", to, extra);
}

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(200);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  Object.assign(HTMLElement.prototype, { setPointerCapture() {}, releasePointerCapture() {}, hasPointerCapture: () => true });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("keeps fixed clips selectable but hides the operations that are off", () => {
  const host = editing({ selectedClipId: timelineId("a"), getClipOperations: () => ({ move: false, resizeEnd: false }) });
  show(source(clip("a", 2, 4)), { editing: host });
  drag(element("a"), 3, 5);
  expect(host.onSelectClip).toHaveBeenCalledWith("a");
  expect(host.onMoveClip).not.toHaveBeenCalled();
  expect(handle("a", "start")).not.toBeNull();
  expect(handle("a", "end")).toBeNull();
  fireEvent.keyDown(viewport(), { key: "ArrowRight", ctrlKey: true });
  expect(host.onMoveClip).not.toHaveBeenCalled();
});

describe("snapTime", () => {
  const snapTime = vi.fn((time: number) => Math.abs(time - 6.03) < 0.2 ? 6.03 : null);
  beforeEach(() => { snapTime.mockClear(); });

  it("applies to clip moves, resized edges and cues, and falls back to frames", () => {
    const host = editing(), onMove = vi.fn();
    show(source(clip("a", 2, 4), cue), { editing: host, eventEditing: { selectedId: null, canEdit: () => true, onSelect: vi.fn(), onMove }, snapTime });
    drag(element("a"), 3, 7.1);
    expect(host.onMoveClip).toHaveBeenLastCalledWith("a", "row", 6.03);
    expect(snapTime.mock.lastCall).toEqual([expect.closeTo(6.1), { item: expect.objectContaining({ id: "a" }), mode: "move" }]);
    drag(handle("a", "end"), 4, 5.96);
    expect(host.onResizeClip).toHaveBeenLastCalledWith("a", { start: 2, end: 6.03 }, "end");
    drag(handle("a", "end"), 4, 5.44);
    expect(host.onResizeClip).toHaveBeenLastCalledWith("a", { start: 2, end: 5.4 }, "end");
    drag(element("e"), 5, 5.95);
    expect(onMove).toHaveBeenLastCalledWith("e", 6.03);
    snapTime.mockClear();
    drag(element("a"), 3, 7.1, { altKey: true });
    expect(snapTime).not.toHaveBeenCalled();
    expect(host.onMoveClip).toHaveBeenLastCalledWith("a", "row", expect.closeTo(6.1));
  });

  it("applies to Canvas editing", () => {
    const onCommit = vi.fn();
    show(source(clip("a", 2, 4)), { editing: { onCommit }, snapTime });
    drag(viewport(), 3, 7.1);
    expect(onCommit.mock.lastCall![0].next.range).toEqual({ start: 6.03, end: expect.closeTo(8.03) });
    drag(viewport(), 3.98, 5.9);
    expect(onCommit.mock.lastCall![0]).toMatchObject({ mode: "resize-end", next: { range: { start: 2, end: 6.03 } } });
  });
});

describe("onEditPreview", () => {
  it.each(["DOM clip", "event cue", "Canvas"])("reports changes and one final null for a %s", kind => {
    const calls: unknown[] = [];
    const commit = () => calls.push("commit");
    const onEditPreview = (edits: unknown) => calls.push(edits);
    const isCanvas = kind === "Canvas";
    show(source(clip("a", 2, 4), cue), { onEditPreview, editing: isCanvas ? { onCommit: commit } : editing({ onMoveClip: commit }),
      eventEditing: isCanvas ? undefined : { selectedId: null, canEdit: () => true, onSelect: vi.fn(), onMove: commit } });
    const target = isCanvas ? viewport() : element(kind === "event cue" ? "e" : "a");
    const from = kind === "event cue" ? 5 : 3;
    send(target, "pointerdown", from);
    send(target, "pointermove", from + 0.01);
    expect(calls).toEqual([]);
    send(target, "pointermove", from + 0.5);
    send(target, "pointermove", from + 0.51);
    expect(calls).toHaveLength(1);
    send(target, "pointermove", from + 1);
    send(target, "pointerup", from + 1);
    expect(calls).toHaveLength(4);
    expect(calls.slice(2)).toEqual(["commit", null]);
    calls.length = 0;
    send(target, "pointerdown", from);
    send(target, "pointermove", from + 1);
    // A pressed clip hands focus to the viewport; a cue keeps it.
    fireEvent.keyDown(kind === "event cue" ? target : viewport(), { key: "Escape" });
    expect(calls).toHaveLength(2);
    expect(calls[1]).toBeNull();
    // A click without a change reports nothing.
    calls.length = 0;
    send(target, "pointerdown", from);
    send(target, "pointerup", from);
    expect(calls).toEqual([]);
  });
});

it("lays editable clips out in lanes and treats bad lanes as a full row", () => {
  show(source(clip("top", 1, 2, { lane: { index: 0, count: 2 } }), clip("low", 1, 2, { lane: { index: 1, count: 2 }, waveform: [1] }), clip("bad", 4, 5, { lane: { index: 3, count: 2 } })), { editing: editing() });
  expect([element("top").style.top, element("top").style.height]).toEqual(["2px", "11px"]);
  expect([element("low").style.top, element("low").style.height]).toEqual(["13px", "11px"]);
  expect([element("bad").style.top, element("bad").style.height]).toEqual(["2px", "22px"]);
});

it("hits Canvas clips by lane", () => {
  const onSelect = vi.fn();
  show(source(clip("top", 1, 3, { lane: { index: 0, count: 2 } }), clip("low", 1, 3, { lane: { index: 1, count: 2 } })), { editing: { onSelect, onCommit: vi.fn() } });
  drag(viewport(), 2, 2, { clientY: 6 });
  expect(onSelect.mock.lastCall![0].id).toBe("top");
  drag(viewport(), 2, 2, { clientY: 20 });
  expect(onSelect.mock.lastCall![0].id).toBe("low");
});

it("extends clips without source media to the left, but not past the media of others", () => {
  const host = editing();
  show(source(clip("plain", 2, 4), clip("media", 6, 8, { sourceOffset: 0.5 })), { editing: host });
  drag(handle("plain", "start"), 2, 0.5);
  expect(host.onResizeClip).toHaveBeenLastCalledWith("plain", { start: 0.5, end: 4 }, "start");
  drag(handle("media", "start"), 6, 5);
  expect(host.onResizeClip).toHaveBeenLastCalledWith("media", { start: 5.5, end: 8 }, "start");
});

describe("rolling edits", () => {
  const items = [clip("left", 1, 3), clip("right", 3, 5), clip("other", 3, 6, { lane: { index: 1, count: 2 } })];

  it.each([["left", "end"], ["right", "start"]])("moves both sides from the %s clip and commits once", (id, edge) => {
    const host = editing({ canRollClips: vi.fn(() => true), onRollClips: vi.fn() });
    const onEditPreview = vi.fn();
    show(source(...items), { editing: host, onEditPreview });
    send(handle(id, edge), "pointerdown", 3);
    send(element(id), "pointermove", 3.5);
    expect(element("left").dataset.end).toBe("3.5");
    expect(element("right").dataset.start).toBe("3.5");
    expect(element("other").dataset.start).toBe("3");
    expect(onEditPreview.mock.lastCall![0]).toHaveLength(2);
    send(element(id), "pointermove", 9);
    send(element(id), "pointerup", 9);
    // The right clip keeps one frame.
    expect(host.onRollClips).toHaveBeenCalledTimes(1);
    expect(host.onRollClips).toHaveBeenCalledWith("left", "right", 4.9);
    expect(host.onResizeClip).not.toHaveBeenCalled();
    expect(host.canRollClips).toHaveBeenCalledWith(expect.objectContaining({ id: "left" }), expect.objectContaining({ id: "right" }));
  });

  it("falls back to resizing when the neighbour cannot take part", () => {
    const host = editing({ canRollClips: () => true, onRollClips: vi.fn(), getClipOperations: item => ({ resizeStart: item.id !== "right" }) });
    show(source(...items), { editing: host });
    drag(handle("left", "end"), 3, 3.5);
    expect(host.onRollClips).not.toHaveBeenCalled();
    expect(host.onResizeClip).toHaveBeenCalledWith("left", { start: 1, end: 3.5 }, "end");
  });
});

it("shows event labels only when asked", () => {
  const events = { selectedId: null, canEdit: () => true, onSelect: vi.fn(), onMove: vi.fn() };
  const data = source(cue);
  const view = show(data, { eventEditing: events });
  expect(element("e").textContent).toBe("");
  view.rerender(<TimelineEditor dataSource={data} eventEditing={{ ...events, showLabels: true }} />);
  expect(element("e").querySelector(".timeline-editor__event-cue-label")!.textContent).toBe("Hit");
});

it("reads the visible items once per change", () => {
  const data = source(clip("a", 2, 4), cue);
  const { rerender } = show(data, { editing: editing(), eventEditing: { selectedId: null, canEdit: () => true, onSelect: vi.fn(), onMove: vi.fn() } });
  const calls = vi.mocked(data.getItems).mock.calls.length;
  rerender(<TimelineEditor dataSource={data} frameRate={10} initialViewState={{ pixelsPerSecond: 100 }} editing={editing()} />);
  expect(vi.mocked(data.getItems).mock.calls.length).toBe(calls);
});

describe("shortcuts", () => {
  const data = source();
  const setup = (props: Partial<TimelineEditorProps> = {}) => {
    const run = Object.fromEntries(["Ctrl+S", "[", "Space", "Enter", "Left", "Delete"].map(key => [key, vi.fn()]));
    const playbackController = createLocalPlaybackController(10, 5);
    const dispatch = vi.spyOn(playbackController, "dispatch").mockImplementation(() => undefined);
    render(<><button>outside</button><input aria-label="text" /><input type="range" aria-label="slider" /><dialog open><button>in dialog</button></dialog>
      <TimelineEditor dataSource={data} playbackController={playbackController} shortcuts={Object.entries(run).map(([key, fn]) => ({ key, run: fn }))} {...props} /></>);
    return { run, dispatch };
  };

  it("overrides built-in keys inside the editor scope only", () => {
    const { run, dispatch } = setup();
    fireEvent.keyDown(viewport(), { key: "ArrowLeft" });
    fireEvent.keyDown(viewport(), { key: "s", ctrlKey: true });
    fireEvent.keyDown(screen.getByText("outside"), { key: "[" });
    expect(run.Left).toHaveBeenCalledTimes(1);
    expect(run["Ctrl+S"]).toHaveBeenCalledTimes(1);
    expect(run["Ctrl+S"].mock.calls[0][0]).toBeInstanceOf(KeyboardEvent);
    expect(run["["]).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
    fireEvent.keyDown(viewport(), { key: "ArrowRight" });
    expect(dispatch).toHaveBeenCalledTimes(1);
  });

  it("works from buttons in document scope but not from text, IME or dialogs", () => {
    const { run } = setup({ shortcutScope: "document" });
    const outside = screen.getByText("outside");
    for (const target of [outside, document.body, screen.getByRole("button", { name: "Play" })]) fireEvent.keyDown(target, { key: "[" });
    expect(run["["]).toHaveBeenCalledTimes(3);
    fireEvent.keyDown(screen.getByLabelText("text"), { key: "[" });
    fireEvent.keyDown(screen.getByText("in dialog"), { key: "[" });
    fireEvent.keyDown(outside, { key: "[", isComposing: true });
    expect(run["["]).toHaveBeenCalledTimes(3);
    fireEvent.keyDown(outside, { key: " " });
    fireEvent.keyDown(outside, { key: "Enter" });
    expect(run.Space).not.toHaveBeenCalled();
    expect(run.Enter).not.toHaveBeenCalled();
  });

  it("leaves value keys to sliders while Space still plays", () => {
    const { run, dispatch } = setup({ shortcutScope: "document" });
    const slider = screen.getByLabelText("slider");
    fireEvent.keyDown(slider, { key: "ArrowLeft" });
    fireEvent.keyDown(slider, { key: "[" });
    expect(run.Left).not.toHaveBeenCalled();
    expect(run["["]).toHaveBeenCalledTimes(1);
    expect(dispatch).not.toHaveBeenCalled();
    fireEvent.keyDown(slider, { key: " " });
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch.mock.lastCall![0].type).toBe("play");
  });
});

it("draws host grid lines instead of the time grid", () => {
  const moveTo = vi.fn();
  const context = new Proxy({} as Record<string, unknown>, { get: (target, key: string) => key === "moveTo" ? moveTo : key === "measureText" ? () => ({ width: 0 }) : target[key] ?? (() => undefined), set: (target, key: string, value) => { target[key] = value; return true; } });
  vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(context as unknown as never);
  const getGridLines = vi.fn(() => [{ time: 1.25, major: true }, { time: 2.5 }]);
  show(source(), { getGridLines });
  const xs = new Set(moveTo.mock.calls.filter(([x, y]) => y === 0 && x > 0).map(([x]) => Math.floor(x as number)));
  expect([...xs].sort((a, b) => a - b)).toEqual([125, 250]);
  expect(getGridLines).toHaveBeenCalledWith({ start: 0, end: 10 });
  expect(document.querySelectorAll(".timeline-editor__tick").length).toBeGreaterThan(2);
});
