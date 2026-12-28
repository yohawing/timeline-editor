import { TimelineTooltip } from "./TimelineTooltip";
import { useEffect, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent, type RefObject } from "react";
import type { ClipId, RowId, TimeRange, TimelineClip, TimelineDataSource } from "../core/contracts";
import { snapTimelineEditTime, type TimelineEditMode, type TimelineItemEdit } from "../core/editing";
import { timelineClipBand, timelineClipLane, timelineLaneFontSize } from "../core/lanes";
import type { EditSession } from "./editSession";
import type { TimelineEditorLabels, TimelineSnapTime } from "./TimelineEditor";

/** Optional controlled editing. The host owns data, audio and undo history. */
export interface TimelineEditing {
  selectedClipId: ClipId | null;
  /** Allow moving a clip before the visible range without changing view bounds. */
  allowMoveBeforeRange?: boolean;
  canEditClip(clip: TimelineClip): boolean;
  canDropFiles(rowId: RowId): boolean;
  /** Defaults to the original row; file-drop eligibility is independent. */
  canMoveClip?(clip: TimelineClip, rowId: RowId): boolean;
  /** Restrict individual operations; omitted ones are allowed. Fixed clips stay selectable. */
  getClipOperations?(clip: TimelineClip): { move?: boolean; resizeStart?: boolean; resizeEnd?: boolean };
  onSelectClip(id: ClipId | null): void;
  /** Request a host-owned inspector; no panel or state is imposed by the editor. */
  onOpenClipProperties?(id: ClipId): void;
  /** `edge` is the side that was dragged. */
  onResizeClip?(id: ClipId, range: TimeRange, edge: "start" | "end"): void;
  /** Drag the shared edge of two touching clips as one cut. Requires `onRollClips`. */
  canRollClips?(left: TimelineClip, right: TimelineClip): boolean;
  /** Commit a rolling edit; `onResizeClip` is not called for it. */
  onRollClips?(leftId: ClipId, rightId: ClipId, time: number): void;
  onMoveClip(id: ClipId, rowId: RowId, start: number): void;
  onDropFiles(files: readonly File[], rowId: RowId, time: number): void;
  onDelete(): void;
  onUndo(): void;
  onRedo(): void;
}

/** Built-in clip keys and drags need both the host's permission and an operation that is not turned off. */
export function canMoveEditableClip(editing: TimelineEditing, clip: TimelineClip): boolean {
  return editing.canEditClip(clip) && editing.getClipOperations?.(clip).move !== false;
}

const SAME_TIME = 1e-6;

export function useClipEditing({ editing, neutral = false, labels, dataSource, viewport, scale, rowHeight, range, fps, displayMode = "frames", snap, scrollLeft, width, snapTime, session, isSelected }: {
  editing?: TimelineEditing; dataSource: TimelineDataSource;
  /** Neutral clips take their fill from CSS; `clip.color` becomes `--timeline-clip-color`. */
  neutral?: boolean;
  labels: Pick<TimelineEditorLabels, "clip" | "clipDisabled" | "trimClipStart" | "trimClipEnd" | "audioWaveform">;
  viewport: RefObject<HTMLDivElement | null>; scale: number; rowHeight: number;
  range: TimeRange; fps: number; displayMode?: "frames" | "seconds"; snap: boolean; scrollLeft: number; width: number;
  snapTime?: TimelineSnapTime;
  session?: EditSession;
  isSelected?(clip: TimelineClip, fallback: boolean): boolean;
}) {
  const formatTime = (time: number) => displayMode === "frames" ? `${Math.round(time * fps)} f` : `${time.toFixed(2)} s`;
  const [preview, setPreview] = useState<{ rowId: RowId; start: number; end?: number; label: string; roll?: { id: ClipId; start: number; end: number } } | null>(null);
  const drag = useRef<{ id: ClipId; rowId: RowId; start: number; offset: number; mode: "move" | "start" | "end"; pointer: number; element: HTMLElement; mounted: boolean; roll?: { left: TimelineClip; right: TimelineClip } } | null>(null);
  const previewRef = useRef(preview);
  const set = (value: typeof preview) => { previewRef.current = value; setPreview(value); };
  const latestStart = Math.max(range.start, range.end - 1 / fps);
  const moveStart = (start: number) => Math.max(editing?.allowMoveBeforeRange ? -Infinity : range.start, Math.min(latestStart, start));
  const pointerTime = (clientX: number) => {
    const element = viewport.current;
    return range.start + (clientX - (element?.getBoundingClientRect().left ?? 0) + (element?.scrollLeft ?? 0)) / scale;
  };
  const timeAt = (clientX: number, bypass = false, limit = latestStart) => {
    const raw = pointerTime(clientX);
    return Math.min(limit, Math.max(range.start, snap && !bypass ? Math.round(raw * fps) / fps : raw));
  };
  const snapClipTime = (time: number, clip: TimelineClip, mode: TimelineEditMode, bypass: boolean) =>
    snapTimelineEditTime(time, fps, snap && !bypass && (snapTime ? value => snapTime(value, { item: clip, mode }) : true));
  /** Earliest start that still has source media; clips without media can grow freely. */
  const minStart = (clip: TimelineClip) => clip.sourceOffset === undefined && clip.sourceDuration === undefined && clip.waveform === undefined
    ? range.start : Math.max(range.start, clip.range.start - (clip.sourceOffset ?? 0));
  const maxEnd = (clip: TimelineClip) => clip.sourceDuration !== undefined && !clip.loop
    ? clip.range.start + clip.sourceDuration - (clip.sourceOffset ?? 0) : range.end;
  const canResize = (clip: TimelineClip, edge: "start" | "end") =>
    editing?.getClipOperations?.(clip)[edge === "start" ? "resizeStart" : "resizeEnd"] !== false;
  /** The clips on both sides of this edge, when the host allows rolling them. */
  const rollPair = (clip: TimelineClip, edge: "start" | "end") => {
    if (!editing?.canRollClips || !editing.onRollClips || !canResize(clip, edge)) return undefined;
    const at = clip.range[edge];
    const other = edge === "start" ? "end" : "start";
    const lane = timelineClipLane(clip);
    for (const item of dataSource.getItems({ rowIds: [clip.rowId], range: { start: at - 1 / fps, end: at + 1 / fps } })) {
      if (item.kind !== "clip" || item.id === clip.id || item.rowId !== clip.rowId || Math.abs(item.range[other] - at) > SAME_TIME) continue;
      const itemLane = timelineClipLane(item);
      if (itemLane.index !== lane.index || itemLane.count !== lane.count || !editing.canEditClip(item) || !canResize(item, other)) continue;
      const pair = edge === "start" ? { left: item, right: clip } : { left: clip, right: item };
      if (editing.canRollClips(pair.left, pair.right)) return pair;
    }
    return undefined;
  };
  const moved = (clip: TimelineClip, rowId: RowId, start: number): TimelineItemEdit =>
    ({ item: clip, mode: "move", next: { ...clip, rowId, range: { start, end: start + clip.range.end - clip.range.start } } });
  const resized = (clip: TimelineClip, mode: "resize-start" | "resize-end", next: TimeRange): TimelineItemEdit => ({ item: clip, mode, next: { ...clip, range: next } });
  const rowAt = (clientY: number) => {
    const element = viewport.current;
    const index = Math.floor((clientY - (element?.getBoundingClientRect().top ?? 0) + (element?.scrollTop ?? 0)) / rowHeight);
    return index >= 0 ? dataSource.getRows({ start: index, count: 1 })[0] : undefined;
  };
  const cancel = () => {
    const current = drag.current;
    drag.current = null; set(null);
    if (current) session?.finish();
    if (current?.element.hasPointerCapture(current.pointer)) current.element.releasePointerCapture(current.pointer);
  };
  // A clip scrolled out of view loses the pointer without an event.
  useEffect(() => { if (drag.current?.mounted && !drag.current.element.isConnected) cancel(); });
  const selectedClip = () => dataSource.getItems({ rowIds: dataSource.getRows({ start: 0, count: dataSource.getRowCount() }).map(row => row.id), range: editing?.allowMoveBeforeRange ? { start: -Number.MAX_VALUE, end: range.end } : range })
    .find((item): item is TimelineClip => item.kind === "clip" && item.id === editing?.selectedClipId);
  const onKeyDown = (event: KeyboardEvent) => {
    if (!editing) return false;
    const modifier = event.ctrlKey || event.metaKey;
    let handled = true;
    if (event.key === "Escape") { cancel(); editing.onSelectClip(null); }
    else if (drag.current) return true;
    else if (modifier && event.key.toLowerCase() === "z") { if (event.shiftKey) editing.onRedo(); else editing.onUndo(); }
    else if (modifier && event.key.toLowerCase() === "y") editing.onRedo();
    else if (event.key === "Delete" || event.key === "Backspace") editing.onDelete();
    else if (modifier && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      const clip = selectedClip();
      if (clip && canMoveEditableClip(editing, clip)) {
        const start = moveStart(clip.range.start + (event.key === "ArrowLeft" ? -1 : 1) / fps);
        editing.onMoveClip(clip.id, clip.rowId, start);
        session?.nudge(moved(clip, clip.rowId, start));
      }
    } else handled = false;
    if (handled) { event.preventDefault(); event.stopPropagation(); }
    return handled;
  };
  const dropTarget = (event: DragEvent) => {
    const row = rowAt(event.clientY);
    return row && editing?.canDropFiles(row.id) ? { rowId: row.id, start: timeAt(event.clientX, event.altKey), label: `${row.label} · ${formatTime(timeAt(event.clientX, event.altKey))}` } : null;
  };
  const handlers = {
    onDragOver: (event: DragEvent<HTMLDivElement>) => {
      if (!editing || !event.dataTransfer.types.includes("Files")) return;
      event.preventDefault(); event.stopPropagation();
      const target = dropTarget(event); set(target); event.dataTransfer.dropEffect = target ? "copy" : "none";
    },
    onDragLeave: (event: DragEvent<HTMLDivElement>) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) set(null); },
    onDrop: (event: DragEvent<HTMLDivElement>) => {
      if (!editing) return;
      event.preventDefault(); event.stopPropagation();
      const target = dropTarget(event); set(null);
      if (target) { editing.onDropFiles(Array.from(event.dataTransfer.files), target.rowId, target.start); viewport.current?.focus(); }
    },
  };
  const renderClip = (clip: TimelineClip, rowIndex: number) => {
    if (!editing?.canEditClip(clip)) return null;
    const dragged = drag.current?.id === clip.id ? preview : null;
    const rolled = !dragged && preview?.roll?.id === clip.id ? preview.roll : null;
    const moving = dragged ?? (rolled && { ...rolled, rowId: clip.rowId });
    const selected = isSelected?.(clip, editing.selectedClipId === clip.id) ?? editing.selectedClipId === clip.id;
    const isFixed = editing.getClipOperations?.(clip).move === false;
    const hasHandle = (edge: "start" | "end") => canResize(clip, edge) && Boolean(editing.onResizeClip || rollPair(clip, edge));
    const start = moving?.start ?? clip.range.start;
    const duration = moving?.end !== undefined ? moving.end - start : clip.range.end - clip.range.start;
    const waveform = clip.waveform;
    const peaks = waveform && "peaks" in waveform ? waveform.peaks : waveform;
    const sourceDuration = waveform && "peaks" in waveform ? waveform.sampleDuration * waveform.peaks.length : clip.sourceDuration ?? (clip.range.end - clip.range.start);
    const sourceOffset = (clip.sourceOffset ?? 0) + (moving?.end !== undefined ? start - clip.range.start : 0);
    const rows = moving ? dataSource.getRows({ start: 0, count: dataSource.getRowCount() }) : [];
    const index = moving ? rows.findIndex(row => row.id === moving.rowId) : rowIndex;
    const band = timelineClipBand(clip, index * rowHeight + 2, rowHeight - 4);
    const x = (start - range.start) * scale;
    const left = Math.max(scrollLeft, x);
    const right = Math.min(scrollLeft + width, x + duration * scale);
    const visibleWidth = Math.max(1, right - left);
    const path: string[] = [];
    if (peaks?.length && sourceDuration > 0) {
      // Aggregate all bins represented by a pixel, so narrow transients survive zoom-out.
      for (let px = 0; px < visibleWidth; px += 2) {
        const a = Math.floor((sourceOffset + (left + px - x) / scale) / sourceDuration * peaks.length);
        const b = Math.max(a + 1, Math.ceil((sourceOffset + (left + px + 2 - x) / scale) / sourceDuration * peaks.length));
        let peak = 0;
        for (let bin = a; bin < Math.min(b, a + peaks.length); bin++) {
          const index = clip.loop ? ((bin % peaks.length) + peaks.length) % peaks.length : bin;
          if (index >= 0 && index < peaks.length) peak = Math.max(peak, peaks[index]);
        }
        const height = Math.max(0.5, peak * 14);
        path.push(`M${px},${24 - height}v${height * 2}`);
      }
    }
    const loopLines: number[] = [];
    if (clip.loop && sourceDuration > 0 && sourceDuration * scale >= 6) {
      const first = Math.max(1, Math.ceil((sourceOffset + (left - x) / scale) / sourceDuration));
      const last = Math.floor((sourceOffset + (right - x) / scale) / sourceDuration);
      for (let cycle = first; cycle <= last; cycle++) {
        const offset = cycle * sourceDuration - sourceOffset;
        if (offset > 0 && offset < duration) loopLines.push(x + offset * scale - left);
      }
    }
    return <TimelineTooltip key={clip.id}><div role="button" tabIndex={0} aria-label={labels.clip(clip.label)} aria-pressed={selected}
      data-clipped-start={left > x || undefined} data-clipped-end={right < x + duration * scale || undefined}
      data-clip-id={clip.id} data-start={start} data-end={start + duration} data-row-id={moving?.rowId ?? clip.rowId}
      className={`timeline-editor__editable-clip${clip.disabled ? " is-disabled" : ""}${selected ? " is-selected" : ""}${isFixed ? " is-fixed" : ""}`}
      title={`${clip.label}${clip.disabled ? ` (${labels.clipDisabled})` : ""} · ${formatTime(start)} — ${formatTime(start + duration)}`}
      style={{ left, top: band.top, width: visibleWidth, height: band.height, ...(neutral ? clip.color ? { "--timeline-clip-color": clip.color } : {} : { backgroundColor: clip.color }) } as CSSProperties}
      onDoubleClick={event => { event.stopPropagation(); editing.onSelectClip(clip.id); editing.onOpenClipProperties?.(clip.id); }}
      onKeyDown={(event) => { if (event.key === "Enter") { editing.onSelectClip(clip.id); event.preventDefault(); } }}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault(); event.stopPropagation(); viewport.current?.focus(); editing.onSelectClip(clip.id);
        const edge = (event.target as HTMLElement).closest<HTMLElement>("[data-trim-edge]")?.dataset.trimEdge;
        const mode = edge === "start" || edge === "end" ? edge : "move";
        if (mode === "move" && isFixed) return;
        drag.current = { mode, mounted: event.currentTarget.isConnected, roll: mode === "move" ? undefined : rollPair(clip, mode), id: clip.id, rowId: clip.rowId, start: clip.range.start, offset: (editing.allowMoveBeforeRange ? pointerTime(event.clientX) : timeAt(event.clientX, true)) - clip.range.start, pointer: event.pointerId, element: event.currentTarget };
        event.currentTarget.setPointerCapture(event.pointerId);
        session?.begin(event.currentTarget);
      }}
      onPointerMove={(event) => {
        const current = drag.current; if (!current || current.pointer !== event.pointerId) return;
        event.stopPropagation();
        if (current.mode !== "move") {
          const mode = current.mode === "start" ? "resize-start" : "resize-end";
          const edge = Math.min(range.end, Math.max(range.start, snapClipTime(pointerTime(event.clientX), clip, mode, event.altKey)));
          if (current.roll) {
            const { left, right } = current.roll;
            const cut = clip.range[current.mode];
            const earliest = Math.min(cut, Math.max(left.range.start + 1 / fps, minStart(right)));
            const latest = Math.max(cut, Math.min(right.range.end - 1 / fps, maxEnd(left)));
            const time = Math.max(earliest, Math.min(latest, edge));
            const ranges = { left: { start: left.range.start, end: time }, right: { start: time, end: right.range.end } };
            const own = left.id === clip.id ? ranges.left : ranges.right;
            const other = left.id === clip.id ? { id: right.id, ...ranges.right } : { id: left.id, ...ranges.left };
            set({ rowId: clip.rowId, ...own, label: formatTime(time), roll: other });
            const edits = [resized(left, "resize-end", ranges.left), resized(right, "resize-start", ranges.right)];
            session?.report(edits, edits[left.id === clip.id ? 0 : 1]);
            return;
          }
          const start = current.mode === "start" ? Math.max(minStart(clip), Math.min(clip.range.end - 1 / fps, edge)) : clip.range.start;
          const end = current.mode === "end" ? Math.max(start + 1 / fps, Math.min(maxEnd(clip), edge)) : clip.range.end;
          set({ rowId: clip.rowId, start, end, label: `${formatTime(start)} — ${formatTime(end)}` });
          session?.report([resized(clip, mode, { start, end })]);
          return;
        }
        const raw = (editing.allowMoveBeforeRange ? pointerTime(event.clientX) : timeAt(event.clientX, true)) - current.offset;
        const next = moveStart(snapClipTime(raw, clip, "move", event.altKey));
        const row = rowAt(event.clientY);
        const rowId = row && (editing.canMoveClip?.(clip, row.id) ?? row.id === clip.rowId) ? row.id : current.rowId;
        set({ rowId, start: next, label: `${formatTime(next)}` });
        session?.report([moved(clip, rowId, next)]);
      }}
      onPointerUp={(event) => {
        if (drag.current?.pointer !== event.pointerId) return;
        event.stopPropagation(); const next = previewRef.current;
        const { mode, roll } = drag.current;
        if (next) {
          if (roll && next.end !== undefined && mode !== "move") {
            const time = mode === "start" ? next.start : next.end;
            if (time !== clip.range[mode]) editing.onRollClips?.(roll.left.id, roll.right.id, time);
          } else if (next.end !== undefined && mode !== "move") editing.onResizeClip?.(clip.id, { start: next.start, end: next.end }, mode);
          else editing.onMoveClip(clip.id, next.rowId, next.start);
        }
        cancel();
      }} onPointerCancel={cancel} onLostPointerCapture={() => { if (drag.current) cancel(); }}>
      <span className="timeline-editor__clip-label" style={timelineClipLane(clip).count > 1 ? { fontSize: `min(var(--timeline-clip-font-size), ${timelineLaneFontSize(band.height)}px)` } : undefined}>{clip.label}{clip.loop ? " ↻" : ""}</span>
      {loopLines.map(left => <i key={left} aria-hidden="true" className="timeline-editor__clip-loop-boundary" style={{ left }} />)}
      {left === x && hasHandle("start") && <TimelineTooltip><i className="timeline-editor__trim timeline-editor__trim--start" data-trim-edge="start" title={labels.trimClipStart} /></TimelineTooltip>}
      {right === x + duration * scale && hasHandle("end") && <TimelineTooltip><i className="timeline-editor__trim timeline-editor__trim--end" data-trim-edge="end" title={labels.trimClipEnd} /></TimelineTooltip>}
      {peaks && <svg className="timeline-editor__waveform" aria-label={labels.audioWaveform} viewBox={`0 0 ${visibleWidth} 40`} preserveAspectRatio="none"><path d={path.join("")} /></svg>}
    </div></TimelineTooltip>;
  };
  const rowIndex = preview ? dataSource.getRows({ start: 0, count: dataSource.getRowCount() }).findIndex(row => row.id === preview.rowId) : -1;
  const indicator = preview && <div className="timeline-editor__drop-preview" style={{ left: Math.max(scrollLeft, (preview.start - range.start) * scale), top: rowIndex * rowHeight, height: rowHeight }}><span>{preview.label}</span></div>;
  return { handlers, renderClip, indicator, onKeyDown };
}
