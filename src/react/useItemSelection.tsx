import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactElement, type RefObject } from "react";
import type { RowId, TimeRange, TimelineDataSource, TimelineItem } from "../core/contracts";
import { proposeTimelineGroupMove, type TimelineItemEdit, type TimelineSnapFunction } from "../core/editing";
import { timelineClipBand } from "../core/lanes";
import type { EditSession } from "./editSession";

export type TimelineItemRef = Pick<TimelineItem, "id" | "kind">;

/** Host-owned multi-selection of clips, cues, markers and event cues. */
export interface TimelineItemSelection {
  items: readonly TimelineItemRef[];
  /** Receives the complete next selection. */
  onChange(items: readonly TimelineItemRef[]): void;
  canSelect?(item: TimelineItem): boolean;
  /** Commit a move of the selected items, once per gesture. Omit to disable moving them together. */
  onMove?(edits: readonly TimelineItemEdit[]): void;
  onDelete?(items: readonly TimelineItemRef[]): void;
}

interface Point { time: number; row: number }
interface Gesture {
  kind: "marquee" | "toggle" | "move";
  pointer: number;
  clientX: number;
  clientY: number;
  latest: { clientX: number; clientY: number; altKey: boolean };
  origin: Point;
  item: TimelineItem | undefined;
  additive: boolean;
  active: boolean;
  members: readonly TimelineItem[];
  edits: readonly TimelineItemEdit[];
  source: TimelineDataSource;
  revision: number;
  /** Shift-click on something other than an item. */
  click?: () => void;
}
type Draft = { kind: "marquee"; from: Point; to: Point; additive: boolean } | { kind: "move"; edits: readonly TimelineItemEdit[]; source: TimelineDataSource; revision: number };

const DRAG_THRESHOLD = 4;
const POINT_RADIUS = 5;
const EVERYTHING: TimeRange = { start: -Number.MAX_VALUE, end: Number.MAX_VALUE };
const NO_ITEMS: readonly TimelineItemRef[] = [];

export const itemKey = (item: TimelineItemRef) => `${item.kind}:${item.id}`;
const itemRef = (item: TimelineItem): TimelineItemRef => ({ id: item.id, kind: item.kind });

export function useItemSelection({ selection, dataSource, revision, viewport, range, scale, rowHeight, scrollLeft, scrollTop, fps, snap, hitTest, clickAt, canMove, moveBounds, selectItem, hasOwnCommands, session }: {
  selection: TimelineItemSelection | undefined;
  dataSource: TimelineDataSource; revision: number;
  viewport: RefObject<HTMLDivElement | null>;
  range: TimeRange; scale: number; rowHeight: number; scrollLeft: number; scrollTop: number;
  fps: number;
  snap(item: TimelineItem, bypass: boolean): boolean | TimelineSnapFunction;
  /** `edge` marks a resize handle, which keeps its own drag. */
  hitTest(event: PointerEvent<HTMLElement>): { item: TimelineItem | undefined; edge: boolean };
  /** Existing Shift-click behavior at this point, such as key selection. */
  clickAt(event: PointerEvent<HTMLElement>): (() => void) | undefined;
  canMove(item: TimelineItem): boolean;
  moveBounds(items: readonly TimelineItem[]): TimeRange;
  /** The single-selection callback of the item's editing path. */
  selectItem(item: TimelineItem): void;
  /** Whether single-item keyboard commands already act on this item. */
  hasOwnCommands(item: TimelineItemRef, target: HTMLElement): boolean;
  session: EditSession;
}) {
  const gesture = useRef<Gesture | null>(null);
  const suppressClick = useRef(false);
  const pressed = useRef<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const items = selection?.items ?? NO_ITEMS;
  const selectedKeys = useMemo(() => new Set(items.map(itemKey)), [items]);

  const unlockedRows = (query = { start: 0, count: dataSource.getRowCount() }) => dataSource.getRows(query).filter(row => !row.locked).map(row => row.id);
  const isSelectable = (item: TimelineItem) => Boolean(selection) && (selection!.canSelect?.(item) ?? true);
  const isRowLocked = (rowId: RowId) => !unlockedRows().includes(rowId);

  const pointAt = (clientX: number, clientY: number): Point => {
    const element = viewport.current!;
    const box = element.getBoundingClientRect();
    // Keep the marquee inside the visible area so that it never grows the scroll area.
    const x = element.clientWidth > 0 ? Math.max(0, Math.min(element.clientWidth, clientX - box.left)) : clientX - box.left;
    const y = element.clientHeight > 0 ? Math.max(0, Math.min(element.clientHeight, clientY - box.top)) : clientY - box.top;
    return { time: range.start + (x + element.scrollLeft) / scale, row: (y + element.scrollTop) / rowHeight };
  };

  const itemsInside = (from: Point, to: Point): TimelineItem[] => {
    const time = { start: Math.min(from.time, to.time), end: Math.max(from.time, to.time) };
    const top = Math.min(from.row, to.row) * rowHeight;
    const bottom = Math.max(from.row, to.row) * rowHeight;
    const firstRow = Math.max(0, Math.floor(top / rowHeight));
    const lastRow = Math.min(dataSource.getRowCount() - 1, Math.floor(bottom / rowHeight));
    if (lastRow < firstRow) return [];
    const rows = dataSource.getRows({ start: firstRow, count: lastRow - firstRow + 1 });
    const rowIndex = new Map(rows.map((row, index) => [row.id, firstRow + index]));
    const reach = POINT_RADIUS / scale;
    const candidates = dataSource.getItems({ rowIds: rows.filter(row => !row.locked).map(row => row.id), range: { start: time.start - reach, end: time.end + reach } });
    return candidates.filter(item => {
      const index = rowIndex.get(item.rowId);
      if (index === undefined || !isSelectable(item)) return false;
      if (item.kind !== "clip") {
        const centre = (index + 0.5) * rowHeight;
        return Math.abs(Math.max(time.start, Math.min(time.end, item.time)) - item.time) <= reach && centre + POINT_RADIUS >= top && centre - POINT_RADIUS <= bottom;
      }
      const band = timelineClipBand(item, index * rowHeight + 2, rowHeight - 4);
      return item.range.start <= time.end && item.range.end >= time.start && band.top <= bottom && band.top + band.height >= top;
    });
  };
  const marqueeResult = (from: Point, to: Point, additive: boolean): TimelineItemRef[] => {
    const found = itemsInside(from, to).map(itemRef);
    return additive ? [...items, ...found.filter(item => !selectedKeys.has(itemKey(item)))] : found;
  };
  const selectedItems = () => dataSource.getItems({ rowIds: unlockedRows(), range: EVERYTHING }).filter(item => selectedKeys.has(itemKey(item)));

  const update = () => {
    const current = gesture.current;
    if (!current || !current.active || !viewport.current) return;
    const { clientX, clientY, altKey } = current.latest;
    if (current.kind === "marquee") {
      setDraft({ kind: "marquee", from: current.origin, to: pointAt(clientX, clientY), additive: current.additive });
    } else if (current.kind === "move" && current.item && current.members.length > 0) {
      const element = viewport.current;
      const time = range.start + (clientX - element.getBoundingClientRect().left + element.scrollLeft) / scale;
      current.edits = proposeTimelineGroupMove(current.members, current.item, time - current.origin.time, moveBounds(current.members), fps, snap(current.item, altKey));
      setDraft({ kind: "move", edits: current.edits, source: current.source, revision: current.revision });
      const anchor = itemKey(current.item);
      session.report(current.edits, current.edits.find(edit => itemKey(edit.item) === anchor));
    }
  };
  // Content under a still pointer changes when the view scrolls or zooms.
  useLayoutEffect(update, [scrollLeft, scrollTop, scale, rowHeight, range.start]);

  const finish = (cancelled: boolean) => {
    const current = gesture.current;
    if (!current) return;
    gesture.current = null;
    setDraft(null);
    try {
      if (!cancelled && selection) {
        if (!current.active) {
          if (current.kind === "move") {
            selection.onChange([itemRef(current.item!)]);
            selectItem(current.item!);
          } else if (current.item && isSelectable(current.item)) {
            const key = itemKey(current.item);
            selection.onChange(selectedKeys.has(key) ? items.filter(item => itemKey(item) !== key) : [...items, itemRef(current.item)]);
          } else current.click?.();
        } else if (current.kind === "marquee") {
          selection.onChange(marqueeResult(current.origin, pointAt(current.latest.clientX, current.latest.clientY), current.additive));
        } else if (current.source === dataSource && current.revision === revision && current.edits.some(isChanged)) {
          selection.onMove?.(current.edits);
        }
      }
    } finally {
      session.finish();
      if (viewport.current?.hasPointerCapture(current.pointer)) viewport.current.releasePointerCapture(current.pointer);
    }
  };

  const handlers = {
    onPointerDownCapture: (event: PointerEvent<HTMLDivElement>) => {
      suppressClick.current = false;
      if (!selection || event.button !== 0 || gesture.current || (event.target as HTMLElement).closest(".timeline-editor__range-action")) return;
      const { item, edge } = hitTest(event);
      pressed.current = item ? itemKey(item) : null;
      const click = clickAt(event);
      const toggles = event.ctrlKey || event.metaKey;
      const kind = event.shiftKey ? "marquee"
        : click || !item || isRowLocked(item.rowId) || !isSelectable(item) ? null
        : toggles ? "toggle"
        : items.length > 1 && selectedKeys.has(itemKey(item)) && !edge ? "move" : null;
      if (!kind) {
        // The item's own click or drag continues; it is now the whole selection.
        if (item && !click && !isRowLocked(item.rowId) && isSelectable(item)) selection.onChange([itemRef(item)]);
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      suppressClick.current = true;
      const element = event.currentTarget;
      element.focus();
      gesture.current = {
        kind, pointer: event.pointerId, clientX: event.clientX, clientY: event.clientY,
        latest: { clientX: event.clientX, clientY: event.clientY, altKey: event.altKey },
        origin: pointAt(event.clientX, event.clientY), additive: toggles, active: false,
        item: item && !isRowLocked(item.rowId) && !click ? item : undefined,
        members: [], edits: [], source: dataSource, revision, click,
      };
      session.begin(element);
      element.setPointerCapture(event.pointerId);
    },
    onPointerMoveCapture: (event: PointerEvent<HTMLDivElement>) => {
      const current = gesture.current;
      if (!current || current.pointer !== event.pointerId) return;
      event.stopPropagation();
      current.latest = { clientX: event.clientX, clientY: event.clientY, altKey: event.altKey };
      if (!current.active) {
        if (Math.hypot(event.clientX - current.clientX, event.clientY - current.clientY) < DRAG_THRESHOLD) return;
        current.active = true;
        if (current.kind === "move" && selection?.onMove && canMove(current.item!)) current.members = selectedItems().filter(canMove);
      }
      update();
    },
    onPointerUpCapture: (event: PointerEvent<HTMLDivElement>) => {
      if (gesture.current?.pointer !== event.pointerId) return;
      event.stopPropagation();
      // A move commits its last preview; a marquee includes the release point.
      gesture.current.latest = { clientX: event.clientX, clientY: event.clientY, altKey: event.altKey };
      finish(false);
    },
    onPointerCancelCapture: (event: PointerEvent<HTMLDivElement>) => {
      if (gesture.current?.pointer !== event.pointerId) return;
      event.stopPropagation();
      finish(true);
    },
    onLostPointerCaptureCapture: (event: PointerEvent<HTMLDivElement>) => { if (gesture.current?.pointer === event.pointerId) finish(true); },
    onClickCapture: (event: MouseEvent<HTMLDivElement>) => {
      if (suppressClick.current && event.detail !== 0) { event.stopPropagation(); return; }
      // Enter and Space on a focused event cue.
      if (event.detail === 0 && selection) selectFocused(event.target as HTMLElement);
    },
    onDoubleClickCapture: (event: MouseEvent<HTMLDivElement>) => { if (suppressClick.current) event.stopPropagation(); },
    onKeyDownCapture: (event: KeyboardEvent<HTMLDivElement>) => {
      const target = event.target as HTMLElement;
      if (!selection || event.defaultPrevented || target.closest(".timeline-editor__range-action")) return;
      if (event.key === "Enter" && target.matches("[data-clip-id]")) selectFocused(target);
      onKeyDown(event);
    },
  };
  function selectFocused(target: HTMLElement) {
    const { clipId, cueId } = target.closest<HTMLElement>("[data-clip-id], [data-cue-id]")?.dataset ?? {};
    const item = dataSource.getItems({ rowIds: unlockedRows(), range: EVERYTHING }).find(item => clipId !== undefined ? item.kind === "clip" && item.id === clipId : item.kind === "event-cue" && item.id === cueId);
    if (item && isSelectable(item)) selection?.onChange([itemRef(item)]);
  }

  /** Selection commands that replace the single-item ones. Returns true when handled. */
  const onKeyDown = (event: KeyboardEvent<HTMLElement>): boolean => {
    if (!selection) return false;
    const consume = () => { event.preventDefault(); event.stopPropagation(); return true; };
    const command = event.ctrlKey || event.metaKey;
    const isDelete = event.key === "Delete" || event.key === "Backspace";
    const isNudge = command && (event.key === "ArrowLeft" || event.key === "ArrowRight");
    if (event.key === "Escape") {
      if (gesture.current) { finish(true); return consume(); }
      // Existing Escape handling still runs, for example to clear key selection.
      if (!session.isActive() && items.length > 0) selection.onChange([]);
      return false;
    }
    if (gesture.current) return isDelete || isNudge || (command && ["z", "y"].includes(event.key.toLowerCase())) ? consume() : false;
    if (!(isDelete || isNudge) || items.length === 0 || session.isActive()) return false;
    if (items.length === 1 && (hasOwnCommands(items[0], event.target as HTMLElement) || !(isDelete ? selection.onDelete : selection.onMove))) return false;
    if (isDelete) {
      if (!event.repeat) selection.onDelete?.(items);
    } else if (selection.onMove) {
      const members = selectedItems().filter(canMove);
      if (members.length > 0) {
        const edits = proposeTimelineGroupMove(members, members[0], (event.key === "ArrowLeft" ? -1 : 1) / fps, moveBounds(members), fps, false);
        if (edits.some(isChanged)) { selection.onMove(edits); session.nudge(edits.find(edit => itemKey(edit.item) === pressed.current) ?? edits[0]); }
      }
    }
    return consume();
  };

  const candidates = useMemo(
    () => draft?.kind === "marquee" ? new Set(marqueeResult(draft.from, draft.to, draft.additive).map(itemKey)) : null,
    [draft, dataSource, revision, rowHeight, scale, selectedKeys],
  );
  const highlighted = candidates ?? selectedKeys;
  const moving = draft?.kind === "move" && draft.source === dataSource && draft.revision === revision ? draft.edits : null;
  let marquee: ReactElement | null = null;
  if (draft?.kind === "marquee") {
    const { from, to } = draft;
    marquee = <div className="timeline-editor__marquee" aria-hidden="true" style={{
      left: (Math.min(from.time, to.time) - range.start) * scale, top: Math.min(from.row, to.row) * rowHeight,
      width: Math.abs(to.time - from.time) * scale, height: Math.abs(to.row - from.row) * rowHeight,
    }} />;
  }
  return {
    handlers, onKeyDown, marquee, moving,
    /** Changes whenever `isSelected` may answer differently. */
    highlighted,
    /** `fallback` is the single-selection state, used for items outside this selection. */
    isSelected: (item: TimelineItem, fallback: boolean) => selection && isSelectable(item) ? highlighted.has(itemKey(item)) : fallback,
  };
}

function isChanged({ item, next }: TimelineItemEdit): boolean {
  return item.kind === "clip" && next.kind === "clip" ? item.range.start !== next.range.start : item.kind !== "clip" && next.kind !== "clip" && item.time !== next.time;
}
