import { StrictMode, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { TimelineEditor, type TimelineItemRef } from "@yohawing/timeline-editor";
import { createLocalPlaybackController, timelineId, type TimelineClip, type TimelineDataSource, type TimelineItem, type TimelineRow } from "@yohawing/timeline-editor/core";
import "@yohawing/timeline-editor/styles.css";
import "./example.css";

const duration = 24;
const row = (id: string, extra: Partial<TimelineRow> = {}): TimelineRow => ({ id: timelineId(id), label: id, kind: "track", depth: 0, ...extra });
const clip = (id: string, rowId: string, start: number, end: number, extra: Partial<TimelineClip> = {}): TimelineClip =>
  ({ kind: "clip", id: timelineId(id), rowId: timelineId(rowId), label: id, color: "#4a6fa5", range: { start, end }, ...extra });
const cue = (id: string, time: number): TimelineItem => ({ kind: "event-cue", id: timelineId(id), rowId: timelineId("Events"), label: id, color: "#d9a441", eventType: "demo", time });

const rows = [row("Shots"), row("Locked", { locked: true }), row("Overlaps"), row("Events")];
const initialItems: TimelineItem[] = [
  clip("intro", "Shots", 1, 3), clip("verse", "Shots", 3, 5), clip("fixed", "Shots", 6, 7), clip("ending", "Shots", 20, 22),
  clip("guide", "Locked", 1, 4),
  clip("upper", "Overlaps", 1.5, 3.5, { lane: { index: 0, count: 2 } }), clip("lower", "Overlaps", 2.5, 4.5, { lane: { index: 1, count: 2 } }),
  cue("kick", 2), cue("snare", 4),
];
const itemKey = (item: TimelineItemRef) => `${item.kind}:${item.id}`;

/** `?mode=canvas` uses the compact host contract instead of editable DOM clips. */
const canvasMode = new URLSearchParams(location.search).get("mode") === "canvas";

function MultiSelectExample() {
  const [items, setItems] = useState(initialItems);
  const [selection, setSelection] = useState<readonly TimelineItemRef[]>([]);
  const [log, setLog] = useState<string[]>([]);
  const playbackController = useMemo(() => createLocalPlaybackController(duration, 0), []);
  const record = (entry: string) => setLog(current => [...current, entry]);
  const replace = (next: readonly TimelineItem[]) => setItems(current => current.map(item => next.find(changed => itemKey(changed) === itemKey(item)) ?? item));
  const updateClip = (id: string, change: (item: TimelineClip) => TimelineClip) => setItems(current => current.map(item => item.kind === "clip" && item.id === id ? change(item) : item));
  const dataSource = useMemo<TimelineDataSource>(() => ({
    subscribe: () => () => undefined, getRevision: () => 1, getDomain: () => ({ kind: "seconds" }), getRange: () => ({ start: 0, end: duration }),
    getGroups: () => [], getBindings: () => [], getRowCount: () => rows.length, getRows: ({ start, count }) => rows.slice(start, start + count),
    getItems: ({ rowIds, range }) => items.filter(item => rowIds.includes(item.rowId) && (item.kind === "clip"
      ? item.range.start < range.end && item.range.end > range.start : item.time >= range.start && item.time < range.end)),
    getKeys: () => [],
  }), [items]);
  const selectedId = (kind: TimelineItem["kind"]) => selection.length === 1 && selection[0].kind === kind ? selection[0].id : null;
  return (
    <main className="example-selection">
      <nav className="example-selection__scene" aria-label="State">
        <output aria-label="Selected items">{selection.map(item => item.id).join(", ") || "none"}</output>
        <output aria-label="Edits">{log.join(" | ")}</output>
      </nav>
      <TimelineEditor
        dataSource={dataSource}
        playbackController={playbackController}
        frameRate={10}
        showTitle={false}
        initialViewState={{ pixelsPerSecond: 100 }}
        itemSelection={{
          items: selection,
          onChange: setSelection,
          onMove: edits => { record(`move ${edits.map(edit => edit.item.id).join("+")}`); replace(edits.map(edit => edit.next)); },
          onDelete: refs => { record(`delete ${refs.length}`); const keys = new Set(refs.map(itemKey)); setItems(current => current.filter(item => !keys.has(itemKey(item)))); setSelection([]); },
        }}
        editing={canvasMode ? { onCommit: edit => { record(`commit ${edit.item.id}`); replace([edit.next]); } } : {
          selectedClipId: selectedId("clip") as TimelineClip["id"] | null,
          canEditClip: () => true,
          canDropFiles: () => false,
          getClipOperations: item => item.label === "fixed" ? { move: false, resizeStart: false, resizeEnd: false } : {},
          onSelectClip: () => undefined,
          onMoveClip: (id, _rowId, start) => { record(`clip ${id}`); updateClip(id, item => ({ ...item, range: { start, end: start + item.range.end - item.range.start } })); },
          onResizeClip: (id, range, edge) => { record(`resize ${id} ${edge}`); updateClip(id, item => ({ ...item, range })); },
          canRollClips: () => true,
          onRollClips: (left, right, time) => {
            record(`roll ${left}+${right} ${time}`);
            updateClip(left, item => ({ ...item, range: { start: item.range.start, end: time } }));
            updateClip(right, item => ({ ...item, range: { start: time, end: item.range.end } }));
          },
          onDropFiles: () => undefined,
          onDelete: () => record("editing.onDelete"),
          onUndo: () => undefined,
          onRedo: () => undefined,
        }}
        eventEditing={canvasMode ? undefined : {
          selectedId: selectedId("event-cue") as never, canEdit: () => true, showLabels: true,
          onSelect: () => undefined, onMove: (id, time) => { record(`cue ${id}`); setItems(current => current.map(item => item.kind === "event-cue" && item.id === id ? { ...item, time } : item)); },
          onDelete: () => record("eventEditing.onDelete"),
        }}
      />
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode><MultiSelectExample /></StrictMode>);
