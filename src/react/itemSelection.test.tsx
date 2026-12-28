/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { timelineId, type TimelineClip, type TimelineDataSource, type TimelineEventCue, type TimelineItem, type TimelineRow } from "../core/contracts";
import { createLocalPlaybackController } from "../core/playback";
import { TimelineEditor, type TimelineEditing, type TimelineEditorProps, type TimelineItemRef, type TimelineItemSelection } from "./TimelineEditor";

const row = (id: string, extra: Partial<TimelineRow> = {}): TimelineRow => ({ id: timelineId(id), label: id, kind: "track", depth: 0, ...extra });
const clip = (id: string, rowId: string, start: number, end: number, extra: Partial<TimelineClip> = {}): TimelineClip =>
  ({ kind: "clip", id: timelineId(id), rowId: timelineId(rowId), label: id, color: "#456", range: { start, end }, ...extra });
const cue = (id: string, rowId: string, time: number): TimelineEventCue =>
  ({ kind: "event-cue", id: timelineId(id), rowId: timelineId(rowId), label: id, color: "#c80", eventType: "test", time });

const rows = [row("one"), row("locked", { locked: true }), row("two"), row("events")];
const allItems: TimelineItem[] = [clip("a", "one", 1, 2), clip("b", "one", 3, 4), clip("hidden", "locked", 1, 2), clip("c", "two", 2, 3), cue("e", "events", 2.5), clip("far", "one", 15, 16)];
const source = (items: readonly TimelineItem[] = allItems): TimelineDataSource => ({
  subscribe: () => () => undefined, getRevision: () => 1, getDomain: () => ({ kind: "seconds" }), getRange: () => ({ start: 0, end: 20 }),
  getGroups: () => [], getBindings: () => [], getRowCount: () => rows.length, getRows: ({ start, count }) => rows.slice(start, start + count),
  getItems: ({ rowIds, range }) => items.filter(item => rowIds.includes(item.rowId) && (item.kind === "clip"
    ? item.range.start < range.end && item.range.end > range.start : item.time >= range.start && item.time < range.end)),
  getKeys: () => [],
});
const clipEditing = (extra: Partial<TimelineEditing> = {}): TimelineEditing => ({ selectedClipId: null, canEditClip: () => true, canDropFiles: () => false,
  onSelectClip: vi.fn(), onMoveClip: vi.fn(), onResizeClip: vi.fn(), onDropFiles: vi.fn(), onDelete: vi.fn(), onUndo: vi.fn(), onRedo: vi.fn(), ...extra });

// 100px per second, 26px rows.
const viewport = () => screen.getByRole("application", { name: "Timeline scrubber" });
const at = (time: number, rowIndex: number, extra = {}) => ({ button: 0, pointerId: 1, detail: 1, clientX: time * 100, clientY: rowIndex * 26 + 13, ...extra });
const send = (target: Element, type: string, props: object) => fireEvent(target, Object.assign(new Event(type, { bubbles: true, cancelable: true }), props));
function drag(target: Element, from: object, to: object, release = true) {
  send(target, "pointerdown", from);
  send(viewport(), "pointermove", to);
  if (release) send(viewport(), "pointerup", to);
}
const element = (id: string) => document.querySelector<HTMLElement>(`[data-clip-id="${id}"], [data-cue-id="${id}"]`)!;
const ids = (items: readonly TimelineItemRef[]) => items.map(item => String(item.id));
const refs = (...names: string[]) => allItems.filter(item => names.includes(item.id)).map(({ id, kind }) => ({ id, kind }));

function setup(selected: readonly TimelineItemRef[] = [], props: Partial<TimelineEditorProps> = {}, options: Partial<TimelineItemSelection> = {}) {
  const onChange = vi.fn(), onMove = vi.fn(), onDelete = vi.fn();
  function Host() {
    const [items, setItems] = useState(selected);
    return <TimelineEditor dataSource={props.dataSource ?? stable} frameRate={10} initialViewState={{ pixelsPerSecond: 100 }}
      itemSelection={{ items, onChange: next => { onChange(next); setItems(next); }, onMove, onDelete, ...options }} {...props} />;
  }
  const stable = source();
  return { ...render(<Host />), onChange, onMove, onDelete };
}
const eventEditing = () => ({ selectedId: null, canEdit: () => true, onSelect: vi.fn(), onMove: vi.fn(), onDelete: vi.fn() });

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(200);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  Object.assign(HTMLElement.prototype, { setPointerCapture() {}, releasePointerCapture() {}, hasPointerCapture: () => true });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("marquee", () => {
  it("selects touched items across rows without seeking, pausing or picking locked rows", () => {
    const playbackController = createLocalPlaybackController(20, 0);
    const dispatch = vi.spyOn(playbackController, "dispatch");
    const editing = clipEditing();
    const { onChange } = setup([], { playbackController, editing, eventEditing: eventEditing() });
    drag(viewport(), at(0.5, 0, { shiftKey: true }), at(2.6, 3, { shiftKey: true }), false);
    expect(document.querySelector(".timeline-editor__marquee")).not.toBeNull();
    // Candidates are highlighted before release.
    expect(element("a").classList).toContain("is-selected");
    expect(element("b").classList).not.toContain("is-selected");
    expect(onChange).not.toHaveBeenCalled();
    send(viewport(), "pointerup", at(2.6, 3, { shiftKey: true }));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(ids(onChange.mock.calls[0][0])).toEqual(["a", "c", "e"]);
    expect(document.querySelector(".timeline-editor__marquee")).toBeNull();
    expect(dispatch).not.toHaveBeenCalled();
    expect(editing.onSelectClip).not.toHaveBeenCalled();
  });

  it("starts on a clip or cue and extends the selection with Ctrl", () => {
    const events = eventEditing();
    const { onChange } = setup(refs("b"), { editing: clipEditing(), eventEditing: events });
    drag(element("c"), at(2.5, 2, { shiftKey: true, ctrlKey: true }), at(2.6, 3, { shiftKey: true, ctrlKey: true }));
    expect(ids(onChange.mock.lastCall![0])).toEqual(["b", "c", "e"]);
    drag(element("e"), at(2.5, 3, { shiftKey: true }), at(2.4, 2, { shiftKey: true }));
    expect(ids(onChange.mock.lastCall![0])).toEqual(["c", "e"]);
    expect(events.onSelect).not.toHaveBeenCalled();
    expect(events.onMove).not.toHaveBeenCalled();
  });

  it("keeps its origin in the content while the view scrolls", () => {
    const { onChange } = setup([], { editing: clipEditing() });
    drag(viewport(), at(2.5, 0, { shiftKey: true }), at(5, 0, { shiftKey: true }), false);
    viewport().scrollLeft = 1000;
    fireEvent.scroll(viewport());
    send(viewport(), "pointerup", at(5.5, 0, { shiftKey: true }));
    // From 2.5s, now off-screen, to 15.5s.
    expect(ids(onChange.mock.lastCall![0])).toEqual(["b", "far"]);
  });

  it.each(["Escape", "pointercancel"])("cancels with %s", how => {
    const { onChange } = setup(refs("b"), { editing: clipEditing() });
    drag(viewport(), at(0.5, 0, { shiftKey: true }), at(2.6, 0, { shiftKey: true }), false);
    if (how === "Escape") fireEvent.keyDown(viewport(), { key: "Escape" }); else send(viewport(), how, at(2.6, 0));
    expect(document.querySelector(".timeline-editor__marquee")).toBeNull();
    send(viewport(), "pointerup", at(2.6, 0));
    expect(onChange).not.toHaveBeenCalled();
    expect(element("b").classList).toContain("is-selected");
  });

  it("honours canSelect and clip lanes", () => {
    const items = [clip("top", "one", 1, 2, { lane: { index: 0, count: 2 } }), clip("bottom", "one", 1, 2, { lane: { index: 1, count: 2 } }), clip("no", "one", 1.2, 2)];
    const { onChange } = setup([], { dataSource: source(items) }, { canSelect: item => item.id !== "no" });
    drag(viewport(), { ...at(0.5, 0, { shiftKey: true }), clientY: 3 }, { ...at(1.5, 0), clientY: 9 });
    expect(ids(onChange.mock.lastCall![0])).toEqual(["top"]);
  });
});

describe("clicks", () => {
  it.each(["shiftKey", "ctrlKey", "metaKey"])("toggles one item with %s", modifier => {
    const editing = clipEditing();
    const { onChange } = setup(refs("a"), { editing });
    drag(element("b"), at(3.5, 0, { [modifier]: true }), at(3.52, 0));
    expect(ids(onChange.mock.lastCall![0])).toEqual(["a", "b"]);
    drag(element("a"), at(1.5, 0, { [modifier]: true }), at(1.5, 0));
    expect(ids(onChange.mock.lastCall![0])).toEqual(["b"]);
    expect(editing.onSelectClip).not.toHaveBeenCalled();
    expect(editing.onMoveClip).not.toHaveBeenCalled();
  });

  it("ignores Shift-click on empty space", () => {
    const playbackController = createLocalPlaybackController(20, 0);
    const dispatch = vi.spyOn(playbackController, "dispatch");
    const { onChange } = setup(refs("a"), { playbackController });
    drag(viewport(), at(6, 0, { shiftKey: true }), at(6, 0));
    expect(onChange).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("adds onChange to plain clicks in every editing mode", () => {
    const editing = clipEditing(), events = eventEditing();
    const dom = setup([], { editing, eventEditing: events });
    send(element("a"), "pointerdown", at(1.5, 0)); send(element("a"), "pointerup", at(1.5, 0));
    expect(editing.onSelectClip).toHaveBeenCalledWith("a");
    expect(ids(dom.onChange.mock.lastCall![0])).toEqual(["a"]);
    send(element("e"), "pointerdown", at(2.5, 3)); send(element("e"), "pointerup", at(2.5, 3));
    expect(events.onSelect).toHaveBeenCalledWith("e");
    expect(ids(dom.onChange.mock.lastCall![0])).toEqual(["e"]);
    cleanup();
    const onSelect = vi.fn(), onCommit = vi.fn();
    const canvas = setup([], { editing: { onSelect, onCommit } });
    drag(viewport(), at(2.5, 2), at(2.5, 2));
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: "c" }));
    expect(ids(canvas.onChange.mock.lastCall![0])).toEqual(["c"]);
  });
});

describe("group editing", () => {
  it("moves every selected item by one snapped delta and commits once", () => {
    const editing = clipEditing(), events = eventEditing(), onEditPreview = vi.fn();
    const { onMove, onChange } = setup(refs("a", "c", "e", "far"), { editing, eventEditing: events, onEditPreview });
    drag(element("a"), at(1.5, 0), at(1.94, 0), false);
    expect(element("a").dataset.start).toBe("1.4");
    expect(Number(element("e").dataset.time)).toBeCloseTo(2.9);
    expect(onEditPreview).toHaveBeenCalledTimes(1);
    send(viewport(), "pointerup", at(1.94, 0));
    expect(onMove).toHaveBeenCalledTimes(1);
    const edits = onMove.mock.calls[0][0] as { next: TimelineItem }[];
    expect(edits.map(({ next }) => [next.id, Number((next.kind === "clip" ? next.range.start : next.time).toFixed(3))])).toEqual([["a", 1.4], ["c", 2.4], ["e", 2.9], ["far", 15.4]]);
    expect(onEditPreview.mock.calls.at(-1)).toEqual([null]);
    expect(onEditPreview.mock.invocationCallOrder.at(-1)).toBeGreaterThan(onMove.mock.invocationCallOrder[0]);
    expect(onChange).not.toHaveBeenCalled();
    expect(editing.onMoveClip).not.toHaveBeenCalled();
    expect(events.onMove).not.toHaveBeenCalled();
  });

  it("limits the shared delta, keeps fixed clips, and respects Escape", () => {
    const editing = clipEditing({ getClipOperations: item => ({ move: item.id !== "c" }) });
    const { onMove } = setup(refs("a", "b", "c"), { editing });
    drag(element("b"), at(3.5, 0), at(0.5, 0));
    const edits = onMove.mock.calls[0][0] as { next: TimelineClip }[];
    expect(edits.map(({ next }) => [next.id, next.range.start])).toEqual([["a", 0], ["b", 2]]);
    drag(element("b"), at(3.5, 0), at(5, 0), false);
    fireEvent.keyDown(viewport(), { key: "Escape" });
    send(viewport(), "pointerup", at(5, 0));
    // A fixed clip does not start a group move either.
    drag(element("c"), at(2.5, 2), at(5, 2));
    expect(onMove).toHaveBeenCalledTimes(1);
  });

  it("narrows to the pressed item when it is released without moving", () => {
    const editing = clipEditing();
    const { onChange, onMove } = setup(refs("a", "b"), { editing });
    drag(element("b"), at(3.5, 0), at(3.52, 0));
    expect(ids(onChange.mock.lastCall![0])).toEqual(["b"]);
    expect(editing.onSelectClip).toHaveBeenCalledWith("b");
    expect(onMove).not.toHaveBeenCalled();
  });

  it("does not move a group without onMove", () => {
    const editing = clipEditing();
    const { onChange } = setup(refs("a", "b"), { editing }, { onMove: undefined });
    drag(element("b"), at(3.5, 0), at(5, 0));
    expect(editing.onMoveClip).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("routes Delete, Ctrl+arrows and Escape to the selection only when several are selected", () => {
    const editing = clipEditing({ selectedClipId: timelineId("a") }), events = eventEditing();
    const { onDelete, onMove, onChange } = setup(refs("a", "e"), { editing, eventEditing: events });
    fireEvent.keyDown(viewport(), { key: "Delete" });
    element("e").focus();
    fireEvent.keyDown(element("e"), { key: "Backspace" });
    expect(onDelete).toHaveBeenCalledTimes(2);
    expect(ids(onDelete.mock.calls[0][0])).toEqual(["a", "e"]);
    fireEvent.keyDown(viewport(), { key: "ArrowRight", ctrlKey: true });
    expect(onMove).toHaveBeenCalledTimes(1);
    expect(onMove.mock.calls[0][0][0].next.range.start).toBeCloseTo(1.1);
    expect(editing.onDelete).not.toHaveBeenCalled();
    expect(events.onDelete).not.toHaveBeenCalled();
    expect(editing.onMoveClip).not.toHaveBeenCalled();
    fireEvent.keyDown(viewport(), { key: "Escape" });
    expect(onChange.mock.lastCall![0]).toEqual([]);
    fireEvent.keyDown(viewport(), { key: "Delete" });
    expect(editing.onDelete).toHaveBeenCalledTimes(1);
  });

  it("uses the clip's own commands for a single selected clip", () => {
    const editing = clipEditing({ selectedClipId: timelineId("a") });
    const { onDelete } = setup(refs("a"), { editing });
    fireEvent.keyDown(viewport(), { key: "Delete" });
    expect(editing.onDelete).toHaveBeenCalledTimes(1);
    expect(onDelete).not.toHaveBeenCalled();
  });
});

it.each([["unity", { button: 0, altKey: true }], ["ue", { button: 2 }], ["maya", { button: 1, altKey: true }]] as const)("leaves the %s pan gesture alone", (keyboardPreset, modifiers) => {
  const { onChange, onMove } = setup(refs("a", "b"), { editing: clipEditing(), initialViewState: { pixelsPerSecond: 100, keyboardPreset } });
  send(element("a"), "pointerdown", at(1.5, 0, modifiers));
  expect(document.querySelector(".is-panning")).not.toBeNull();
  send(viewport(), "pointermove", at(2.5, 0, modifiers));
  send(viewport(), "pointerup", at(2.5, 0, modifiers));
  expect(onChange).not.toHaveBeenCalled();
  expect(onMove).not.toHaveBeenCalled();
});
