import { TimelineTooltip, TimelineTooltipContext, type TimelineTooltipRenderer } from "./TimelineTooltip";
import { EditableNumber } from "./EditableNumber";
import { wheelAction, keyboardAction, keyboardPresets, normalizeKeyboardPreset, type TimelineKeyboardPreset } from "./keyboardPresets";
export type { TimelineKeyboardPreset } from "./keyboardPresets";
import {
  useCallback,
  useId,
  useImperativeHandle,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
  type ReactNode,
  type Ref,
} from "react";
import {
  clampTimelineLoopRange,
  proposeTimelineItemEdit,
  type TimelineItemEdit,
  type TimelineEditMode,
  clampTimelineTime,
  createViewTransform,
  formatCompactTimelineReadout,
  formatTimelineReadout,
  formatTimelineTick,
  normalizeFrameRate,
  resolveTimelineSeekTime,
  visibleTimelineTicks,
  timelineRulerStep,
  type TimeRange,
  type TimelineDataSource,
  type TimelineItem,
  type TimelineKey,
  type TimelineKeyColumn,
  type TimelineRow,
} from "../core";
import {
  TIMELINE_ROW_HEIGHT,
  visibleTimelineRowQuery,
} from "../core/layout";
import {
  clampPixelsPerSecond,
  clampScrollLeft,
  clampRowZoom,
  fitPixelsPerSecond,
  panViewByFraction,
  scrollLeftToReveal,
  timelineGridSteps,
  viewRangeFromThumb,
  viewRangeThumb,
  wheelRowZoomFactor,
  wheelZoomFactor,
  zoomAroundAnchor,
  type ViewRange,
  type ViewRangeThumb,
} from "../core/viewRange";
import type {
  TimelinePlaybackCommand,
  TimelinePlaybackController,
  TimelinePlaybackSnapshot,
} from "../core/playback";
import {
  resolveTimelinePlaybackTarget,
  settleTimelinePlayheadTime,
  timelinePlaybackTargetEquals,
  type TimelinePlaybackTarget,
} from "../core/playback";
import "../styles/timeline.css";
import { PlaybackRangeHandles } from "./PlaybackRangeHandles";
import { usePlaybackJumps } from "./usePlaybackJumps";
import { usePointerNavigation } from "./usePointerNavigation";
import { RowLabel } from "./RowLabel";
import { TrackDivider } from "./TrackDivider";
import { useCanvasTheme, type CanvasColors } from "./canvasTheme";
import { EventCue, type TimelineEventEditing } from "./EventCue";
export type { TimelineEventEditing } from "./EventCue";
import { TIMELINE_GRID_CELL, visibleTimelineGridLines, type TimelineGridLine } from "../core/gridLines";
import { timelineClipBand, timelineClipLane, timelineLaneFontSize } from "../core/lanes";
import { canMoveEditableClip, useClipEditing, type TimelineEditing } from "./clipEditing";
export type { TimelineEditing } from "./clipEditing";
import { useEditSession } from "./editSession";
import { itemKey, useItemSelection, type TimelineItemSelection } from "./useItemSelection";
export type { TimelineItemRef, TimelineItemSelection } from "./useItemSelection";
import { useEditorShortcuts, type TimelineShortcut } from "./useEditorShortcuts";
export type { TimelineShortcut } from "./useEditorShortcuts";
export type { TimelineGridLine } from "../core/gridLines";
import {
  NavigateBeforeIcon,
  NavigateNextIcon,
  PauseIcon,
  PlayIcon,
  RepeatIcon,
  SettingsIcon,
  SnapIcon,
  SkipNextIcon,
  SkipPreviousIcon,
} from "./icons";

export interface TimelineDiagnostic {
  level: "info" | "warning" | "error";
  source: "timeline";
  message: string;
  error?: unknown;
}

export interface TimelinePerformanceSummary {
  source: "timeline-canvas";
  paintMs: number;
  rowsPainted: number;
  itemsPainted: number;
  keysPainted: number;
  devicePixelRatio: number;
}

export interface TimelineEditorSlots {
  /** Render host tooltips; the child has its native title removed. Preserve its props and ref. */
  tooltip?: TimelineTooltipRenderer;
  /** Optional host-owned properties panel, laid out inside the editor. */
  inspector?: ReactNode;
  tracksHeaderEnd?: ReactNode;
  /** Host-owned controls for each visible row. */
  rowActions?: (row: TimelineRow) => ReactNode;
  /** Optional host-owned track type icon before the row label. */
  rowIcon?: (row: TimelineRow) => ReactNode;
  toolbarStart?: ReactNode;
  toolbarEnd?: ReactNode;
  /** Host-owned settings (for example theme selection) inside the settings panel. */
  settings?: ReactNode;
  emptyState?: ReactNode;
  diagnosticAction?: ReactNode;
  /** Transport button contents. Each defaults to the built-in icon; buttons keep their `labels` names. */
  playIcon?: ReactNode;
  pauseIcon?: ReactNode;
  loopIcon?: ReactNode;
  /** Group disclosure contents. Each defaults to the built-in "▾" / "▸" glyph. */
  expandedIcon?: ReactNode;
  collapsedIcon?: ReactNode;
}

/**
 * Every user-visible string the editor renders: visible text, aria-labels and
 * tooltips. Pass a partial object through `labels`; missing keys use these
 * English defaults. Toolbar tooltips append the active preset's shortcut key.
 * Shortcut key names, time units (`f`, `s`, `x`) and host data (row, clip and
 * event labels, the sidebar title) are not labels.
 */
export interface TimelineEditorLabels {
  // Root, toolbar and transport
  editor: string;
  title: string;
  transport: string;
  skipToStart: string;
  previousFrame: string;
  play: string;
  pause: string;
  playPause: string;
  nextFrame: string;
  skipToEnd: string;
  loop: string;
  toggleLoop: string;
  snap: string;
  /** Snap tooltip: `${snap}: ${snapOn | snapOff} · ${bypass hint}`. */
  snapOn: string;
  snapOff: string;
  snapBypassHint: string;
  /** Unity preset variant, where Alt+drag pans. */
  snapBypassHintUnity: string;
  playbackRate: string;
  enterPlaybackRate: string;
  currentTime: string;
  currentFrame: string;
  currentSeconds: string;
  enterCurrentTime: string;
  settings: string;
  // Settings panel
  settingsControls: string;
  operationPreset: string;
  operationPresetName: (preset: TimelineKeyboardPreset) => string;
  autoScroll: string;
  settingsDisplay: string;
  timeDisplay: string;
  frames: string;
  seconds: string;
  frameRate: string;
  /** Read-only frame rate shown when the host offers no picker. */
  framesPerSecond: (fps: number) => string;
  settingsPlayback: string;
  /** Field labels; the time unit follows in parentheses. */
  rangeStart: string;
  rangeEnd: string;
  playbackStartTime: string;
  playbackEndTime: string;
  speed: string;
  playbackSpeed: string;
  // Tracks and rows
  tracks: string;
  empty: string;
  trackPanelWidth: string;
  /** Tree heading tooltip when `onMoveRow` is set. */
  ungroupDropHint: string;
  selectTarget: (rowLabel: string) => string;
  /** Row button name when `onSelectRow` makes a row without a playback target selectable. */
  selectRow: (rowLabel: string) => string;
  expandGroup: string;
  collapseGroup: string;
  expandRow: (rowLabel: string) => string;
  collapseRow: (rowLabel: string) => string;
  trackName: string;
  /** Row label tooltip when renaming is available: `${row label} · ${renameHint}`. */
  renameHint: string;
  muted: string;
  locked: string;
  // Ruler, viewport and view range
  seekTimeline: string;
  timelineScrubber: string;
  loopRange: string;
  loopRangeHint: string;
  clearLoopRange: string;
  playbackStart: string;
  playbackEnd: string;
  playbackRangeStart: string;
  playbackRangeEnd: string;
  /** Playback range handle tooltip: `${name}: ${time} · ${playbackRangeHint}`. */
  playbackRangeHint: string;
  viewRange: string;
  viewRangeHint: string;
  // Clip and event editing
  clip: (clipLabel: string) => string;
  /** Clip tooltip suffix in parentheses for disabled clips. */
  clipDisabled: string;
  trimClipStart: string;
  trimClipEnd: string;
  audioWaveform: string;
  event: (eventLabel: string) => string;
  /** Event cue tooltip suffix when `onOpenProperties` is set. */
  eventPropertiesHint: string;
  // Sidebar
  toggleSidebar: (sidebarTitle: string) => string;
  closeSidebar: (sidebarTitle: string) => string;
  resizeSidebar: (sidebarTitle: string) => string;
}

export const DEFAULT_TIMELINE_EDITOR_LABELS: Readonly<TimelineEditorLabels> = {
  editor: "Timeline editor",
  title: "Timeline",
  transport: "Playback controls",
  skipToStart: "Skip to start",
  previousFrame: "Previous frame",
  play: "Play",
  pause: "Pause",
  playPause: "Play / Pause",
  nextFrame: "Next frame",
  skipToEnd: "Skip to end",
  loop: "Loop",
  toggleLoop: "Toggle loop playback",
  snap: "Snap to frames",
  snapOn: "On",
  snapOff: "Off",
  snapBypassHint: "Alt-drag to bypass",
  snapBypassHintUnity: "Hold Alt after starting a drag to bypass; Alt+drag pans",
  playbackRate: "Playback rate",
  enterPlaybackRate: "Enter playback rate",
  currentTime: "Current time",
  currentFrame: "Current frame",
  currentSeconds: "Current seconds",
  enterCurrentTime: "Click to enter current time",
  settings: "Timeline settings",
  settingsControls: "Controls",
  operationPreset: "Operation preset",
  operationPresetName: preset => keyboardPresets[preset].label,
  autoScroll: "Auto scroll",
  settingsDisplay: "Display",
  timeDisplay: "Time display",
  frames: "Frames",
  seconds: "Seconds",
  frameRate: "Frame rate",
  framesPerSecond: fps => `${fps} fps`,
  settingsPlayback: "Playback",
  rangeStart: "Start",
  rangeEnd: "End",
  playbackStartTime: "Playback start time",
  playbackEndTime: "Playback end time",
  speed: "Speed",
  playbackSpeed: "Playback speed",
  tracks: "TRACKS",
  empty: "No timeline tracks",
  trackPanelWidth: "Track panel width",
  ungroupDropHint: "Drop a track here to remove it from its group",
  selectTarget: rowLabel => `Select playback target ${rowLabel}`,
  selectRow: rowLabel => `Select ${rowLabel}`,
  expandGroup: "Expand group",
  collapseGroup: "Collapse group",
  expandRow: rowLabel => `Expand ${rowLabel}`,
  collapseRow: rowLabel => `Collapse ${rowLabel}`,
  trackName: "Track name",
  renameHint: "Double-click to rename",
  muted: "M",
  locked: "L",
  seekTimeline: "Seek timeline",
  timelineScrubber: "Timeline scrubber",
  loopRange: "Loop range",
  loopRangeHint: "Drag to set a loop range. Double-click to clear.",
  clearLoopRange: "Clear loop range",
  playbackStart: "Playback start",
  playbackEnd: "Playback end",
  playbackRangeStart: "Playback range start",
  playbackRangeEnd: "Playback range end",
  playbackRangeHint: "Drag or Left/Right · Hold Alt during drag to bypass snapping",
  viewRange: "Timeline view range",
  viewRangeHint: "Drag to pan. Drag the ends to zoom. Double-click to fit the clip. Wheel: zoom, Shift+wheel: pan, Ctrl+wheel: row height.",
  clip: clipLabel => `Clip ${clipLabel}`,
  clipDisabled: "Disabled",
  trimClipStart: "Trim clip start",
  trimClipEnd: "Trim clip end",
  audioWaveform: "Audio waveform",
  event: eventLabel => `Event ${eventLabel}`,
  eventPropertiesHint: "Double-click for properties",
  toggleSidebar: sidebarTitle => `Toggle ${sidebarTitle}`,
  closeSidebar: sidebarTitle => `Close ${sidebarTitle}`,
  resizeSidebar: sidebarTitle => `Resize ${sidebarTitle}`,
};

export interface TimelineViewState {
  /** Follow the playhead during playback; defaults to false. */
  autoScroll?: boolean;
  /** Transport and navigation preset; omitted in older saved preferences. */
  keyboardPreset?: TimelineKeyboardPreset;
  /** Expanded browsing bounds, separate from project/playback data. */
  viewExtent?: TimeRange | null;
  treeWidth: number | null;
  pixelsPerSecond: number | null;
  rowZoom: number;
  snap: boolean;
  displayMode: "frames" | "seconds";
}

/** Modifier state reported with a host selection request. */
export interface TimelineSelectionEvent {
  /** Ctrl, Cmd or Shift was held: the host decides whether that toggles or extends. */
  additive: boolean;
}

export interface TimelineHostEditing {
  onSelect?: (item: TimelineItem) => void;
  onStart?: () => void;
  onCommit: (edit: TimelineItemEdit) => void;
}

/**
 * Custom snap target for an item's start (or a resized edge) at `time`.
 * Return `null` to snap to the nearest frame.
 */
export type TimelineSnapTime = (time: number, context: { item: TimelineItem; mode: TimelineEditMode }) => number | null;

/** A position the user moved to while the transport is stopped. */
export interface TimelineScrubEvent {
  /** The playhead, or the start of the edited item (its end while that edge is resized). */
  time: number;
  /** The edited item as it was before the edit; the last pressed one of a group. Absent for playhead moves. */
  item?: TimelineItem;
  mode?: TimelineEditMode;
}

/** Imperative view commands, reached through `handleRef`. */
export interface TimelineEditorHandle {
  /** Scroll horizontally to `time` if it is outside the view; zoom and vertical scroll are kept. */
  revealTime(time: number): void;
}

export interface TimelineEditorProps {
  handleRef?: Ref<TimelineEditorHandle>;
  /** Opt in to document-wide transport/view shortcuts. Editing shortcuts remain local.
   * Use document scope for a single-editor application; default is editor scope.
   */
  shortcutScope?: "editor" | "document";
  /** Compatible host-owned item editing and optional overlay inspector. */
  sidebar?: { title: string; content: ReactNode };
  selectedItem?: { id: string; kind: TimelineItem["kind"] };
  /**
   * Host-owned row selection. When provided it is the only source of the row
   * highlight; omit it to keep the built-in playback-target highlight.
   */
  selectedRowIds?: readonly string[];
  /** Row click or Enter/Space (`rowId`), or a click on empty track-list space (`null`). */
  onSelectRow?: (rowId: TimelineRow["id"] | null, event: TimelineSelectionEvent) => void;
  /** Host-owned key selection by `TimelineKey.id`; when provided it replaces `TimelineKey.selected`. */
  selectedKeyIds?: readonly string[];
  /** Key click (no seek), or `null` on Escape. */
  onSelectKey?: (key: TimelineKey | null, event: TimelineSelectionEvent) => void;
  renderRowActions?: (row: TimelineRow) => ReactNode;
  theme?: "dark" | "light";
  /**
   * How item colors are painted. `"colored"` (default) fills clips and draws
   * markers/cues with `item.color`. `"neutral"` paints clips with
   * `--timeline-clip-bg` / `--timeline-clip-border`, keeps `item.color` only as a
   * 2px strip along the clip's top edge, and draws markers, cues and event cues
   * with `--timeline-marker`. Selection rendering is the same in both.
   */
  itemAppearance?: "colored" | "neutral";
  /** Commit a playback-boundary gesture; the host owns transport, persistence and undo. */
  onChangePlaybackRange?: (range: TimeRange) => void;
  /** Initial view preferences; persistence remains owned by the host. */
  initialViewState?: Partial<TimelineViewState>;
  /** Allow zoom/pan beyond the data range. Defaults to true. */
  allowViewOutsideRange?: boolean;
  onViewStateChange?: (state: TimelineViewState) => void;
  dataSource: TimelineDataSource;
  editing?: TimelineEditing | TimelineHostEditing;
  eventEditing?: TimelineEventEditing;
  /** Host-owned multi-selection of items, with marquee selection and group editing. */
  itemSelection?: TimelineItemSelection;
  /** Used by item drags while Snap is on and Alt is not held. */
  snapTime?: TimelineSnapTime;
  /** Proposed values while an item drag changes them, then `null` once it commits or is cancelled. */
  onEditPreview?: (edits: readonly TimelineItemEdit[] | null) => void;
  /**
   * A new position worth previewing, for example with a short sound: playhead drags,
   * clicks and steps, item drags and keyboard moves. Not called during playback.
   * The editor itself never plays audio.
   */
  onScrub?: (event: TimelineScrubEvent) => void;
  /** Replace the vertical grid lines of the track area. The ruler keeps showing time. */
  getGridLines?: (range: TimeRange) => readonly TimelineGridLine[];
  /** Host key bindings. They take precedence over built-in keys and follow `shortcutScope`. */
  shortcuts?: readonly TimelineShortcut[];
  /** Request insertion beside a row; the host owns hierarchy, order and undo. */
  onReorderRow?: (rowId: TimelineRow["id"], targetRowId: TimelineRow["id"], position: "before" | "after") => void;
  onMoveRow?: (rowId: TimelineRow["id"], parentId: TimelineRow["id"] | null) => void;
  onToggleRow?: (rowId: TimelineRow["id"]) => void;
  onRenameRow?: (rowId: TimelineRow["id"], label: string) => void;
  playbackController?: TimelinePlaybackController;
  frameRate?: number;
  displayMode?: "frames" | "seconds";
  variant?: "compact" | "full";
  /**
   * Whether TimelineEditor renders its own "Timeline" title strip. Defaults to
   * true (current behavior). Set false when a host already provides an
   * equivalent tab/heading (e.g. a docking layout) to avoid a duplicate title.
   */
  showTitle?: boolean;
  /**
   * Frame-rate picker in timeline settings, replacing the read-only "N fps" label.
   * Fully controlled: the host lists the choices, names the current one
   * (`frameRateValue`) and receives the pick. Values are opaque strings so a
   * host can offer entries like "auto" next to numbers; `frameRate` itself
   * stays the number used for display/snapping. Omit `frameRateOptions` to
   * use numeric input when onFrameRateChange is provided, otherwise a read-only label.
   */
  frameRateOptions?: ReadonlyArray<{ value: string; label: string }>;
  frameRateValue?: string;
  onFrameRateChange?: (value: string) => void;
  className?: string;
  onDiagnostic?: (diagnostic: TimelineDiagnostic) => void;
  onPerformanceSummary?: (summary: TimelinePerformanceSummary) => void;
  slots?: TimelineEditorSlots;
  /** Replace user-visible strings (text, aria-labels, tooltips), for example to localize them. */
  labels?: Partial<TimelineEditorLabels>;
}

interface CanvasViewport {
  width: number;
  height: number;
}

const EMPTY_PLAYBACK: TimelinePlaybackSnapshot = {
  available: false,
  time: 0,
  duration: 0,
  playing: false,
  looping: false,
  loopRange: null,
};

function isShortcutInput(target: HTMLElement): boolean {
  return target.isContentEditable || Boolean(target.closest("input, textarea, select, [contenteditable]:not([contenteditable=false]), [role=textbox], [role=combobox], [role=slider], [role=spinbutton]"));
}

function formatTimelineRate(rate: number): string {
  return `${rate}x`;
}

function safeRange(dataSource: TimelineDataSource): { start: number; end: number } {
  const range = dataSource.getRange();
  const start = Number.isFinite(range.start) ? range.start : 0;
  const end = Number.isFinite(range.end) ? Math.max(start, range.end) : start;
  return { start, end };
}

function safeDevicePixelRatio(): number {
  if (typeof window === "undefined") return 1;
  const value = window.devicePixelRatio;
  return Number.isFinite(value) && value > 0 ? Math.max(1, value) : 1;
}

function isPlaybackTarget(value: unknown): value is TimelinePlaybackTarget {
  if (!value || typeof value !== "object") return false;
  const target = value as { instanceId?: unknown; clipIndex?: unknown };
  return typeof target.instanceId === "string" && target.instanceId.length > 0 &&
    Number.isSafeInteger(target.clipIndex) && (target.clipIndex as number) >= 0;
}

function isFiniteTimeRange(value: unknown): value is TimeRange {
  if (!value || typeof value !== "object") return false;
  const range = value as { start?: unknown; end?: unknown };
  return typeof range.start === "number" && Number.isFinite(range.start) &&
    typeof range.end === "number" && Number.isFinite(range.end);
}

/** Keep malformed host snapshots away from layout, Canvas, and transport controls. */
function normalizePlaybackSnapshot(value: unknown): TimelinePlaybackSnapshot {
  if (!value || typeof value !== "object") return EMPTY_PLAYBACK;
  const raw = value as Partial<Record<keyof TimelinePlaybackSnapshot, unknown>>;
  const durationIsValid = typeof raw.duration === "number" && Number.isFinite(raw.duration) && raw.duration >= 0;
  const timeIsValid = typeof raw.time === "number" && Number.isFinite(raw.time);
  const targetIsValid = raw.target === undefined || raw.target === null || isPlaybackTarget(raw.target);
  const available = raw.available === true && durationIsValid && timeIsValid && targetIsValid;
  const duration = durationIsValid ? raw.duration as number : 0;
  const range = isFiniteTimeRange(raw.range) && raw.range.start <= raw.range.end ? raw.range : { start: 0, end: duration };
  const time = available ? clampTimelineTime(raw.time as number, range) : 0;
  const sampledAtUnixMs = typeof raw.sampledAtUnixMs === "number" && Number.isFinite(raw.sampledAtUnixMs) && raw.sampledAtUnixMs >= 0
    ? raw.sampledAtUnixMs
    : undefined;
  const rate = available && typeof raw.rate === "number" && Number.isFinite(raw.rate) && raw.rate > 0
    ? raw.rate
    : undefined;
  const loopRange = available && isFiniteTimeRange(raw.loopRange) ? clampTimelineLoopRange(raw.loopRange, range) : null;
  return {
    available,
    time,
    duration: available ? range.end - range.start : 0,
    range,
    playing: available && raw.playing === true,
    looping: available && raw.looping === true,
    loopRange,
    target: available && isPlaybackTarget(raw.target) ? raw.target : null,
    ...(sampledAtUnixMs === undefined ? {} : { sampledAtUnixMs }),
    ...(rate === undefined ? {} : { rate }),
  };
}

function samePlaybackSnapshot(left: TimelinePlaybackSnapshot, right: TimelinePlaybackSnapshot): boolean {
  return left.available === right.available &&
    left.time === right.time &&
    left.duration === right.duration &&
    left.range?.start === right.range?.start && left.range?.end === right.range?.end &&
    left.playing === right.playing &&
    left.looping === right.looping &&
    (left.rate ?? 1) === (right.rate ?? 1) &&
    (left.loopRange?.start ?? null) === (right.loopRange?.start ?? null) &&
    (left.loopRange?.end ?? null) === (right.loopRange?.end ?? null) &&
    left.target?.instanceId === right.target?.instanceId &&
    left.target?.clipIndex === right.target?.clipIndex &&
    left.sampledAtUnixMs === right.sampledAtUnixMs;
}

/** Equal in everything but the sampled clock (`time`, `sampledAtUnixMs`). */
function sameUnlessClockAdvanced(left: TimelinePlaybackSnapshot, right: TimelinePlaybackSnapshot): boolean {
  return samePlaybackSnapshot(left, { ...right, time: left.time, sampledAtUnixMs: left.sampledAtUnixMs });
}

function roundedRect(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, Math.max(0, width / 2), Math.max(0, height / 2));
  context.beginPath();
  context.moveTo(x + r, y);
  context.arcTo(x + width, y, x + width, y + height, r);
  context.arcTo(x + width, y + height, x, y + height, r);
  context.arcTo(x, y + height, x, y, r);
  context.arcTo(x, y, x + width, y, r);
  context.closePath();
}

/** A Canvas-normalized fill (`rgba(r, g, b, 0)`, `transparent`) that paints nothing. */
function isTransparentFill(normalized: string | CanvasGradient | CanvasPattern): boolean {
  return typeof normalized === "string" && (normalized === "transparent" || /^rgba\([^)]*,\s*0(?:\.0*)?\)$/i.test(normalized));
}

// Use Canvas-normalized host colors; the text palette remains CSS-owned.
function lightClipText(normalized: string, colors: CanvasColors): string {
  const hex = /^#([0-9a-f]{6})$/i.exec(normalized);
  const rgb = hex ? [0, 2, 4].map(i => parseInt(hex[1].slice(i, i + 2), 16)) : normalized.match(/[\d.]+/g)?.slice(0, 3).map(Number);
  if (!rgb || rgb.length !== 3) return colors["clip-text-dark"];
  const linear = rgb.map(v => { const c = (v * .82 + 245 * .18) / 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; });
  return .2126 * linear[0] + .7152 * linear[1] + .0722 * linear[2] > .179 ? colors["clip-text-dark"] : colors["clip-text"];
}

/** Canvas counterpart of `text-overflow: ellipsis`. */
function ellipsizeCanvasText(context: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (maxWidth <= 0) return "";
  if (context.measureText(text).width <= maxWidth) return text;
  const characters = Array.from(text);
  let low = 0;
  let high = characters.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (context.measureText(`${characters.slice(0, middle).join("")}…`).width <= maxWidth) low = middle;
    else high = middle - 1;
  }
  return low > 0 ? `${characters.slice(0, low).join("")}…` : "";
}

function drawItem(
  context: CanvasRenderingContext2D,
  item: TimelineItem,
  rowIndex: number,
  timeToX: (time: number) => number,
  rowHeight: number,
  visibleRange: TimeRange,
  colors: CanvasColors,
  light = false,
  neutral = false,
  cueLabels = false,
): void {
  const rowY = rowIndex * rowHeight;
  // Every pixel constant below was drawn for the 26px design row; scale them
  // with the *rendered* row height (host UI scale, Ctrl+wheel row zoom) so
  // the clip band and the DOM row strip keep the same proportions.
  const s = rowHeight / TIMELINE_ROW_HEIGHT;
  if (item.kind === "clip") {
    context.save();
    const opacity = item.disabled ? 0.4 : 1;
    const x = timeToX(item.range.start);
    const width = Math.max(3, timeToX(item.range.end) - x);
    const { top, height } = timelineClipBand(item, rowY + 4 * s, 18 * s);
    const middle = top + height / 2;
    roundedRect(context, x + 1, top, width - 2, height, 3 * s);
    context.globalAlpha = (neutral ? 1 : 0.82) * opacity;
    context.fillStyle = neutral ? colors["clip-bg"] : item.color;
    const clipText = light ? lightClipText(context.fillStyle, colors) : colors["clip-text"];
    context.fill();
    context.globalAlpha = opacity;
    // Neutral items keep the host color only as a thin strip along the top edge.
    if (neutral && item.color) {
      context.fillStyle = item.color;
      if (!isTransparentFill(context.fillStyle)) {
        context.save();
        context.clip();
        context.fillRect(x + 1, top, width - 2, 2 * s);
        context.restore();
      }
    }
    context.strokeStyle = item.selected ? colors.selection : colors["clip-border"];
    context.lineWidth = item.selected ? 1.5 : 1;
    context.stroke();
    context.save();
    context.beginPath();
    context.rect(x + 7 * s, top, Math.max(0, width - 14 * s), height);
    context.clip();
    const waveform = item.waveform;
    const peaks = waveform && "peaks" in waveform ? waveform.peaks : waveform;
    const sourceDuration = waveform && "peaks" in waveform ? waveform.sampleDuration * waveform.peaks.length : item.sourceDuration ?? (item.range.end - item.range.start);
    if (peaks?.length && sourceDuration > 0) {
      const scale = timeToX(1) - timeToX(0);
      const left = Math.max(x, timeToX(visibleRange.start));
      const right = Math.min(x + width, timeToX(visibleRange.end));
      context.strokeStyle = colors.waveform;
      context.lineWidth = 1;
      context.beginPath();
      for (let px = left; px < right; px += 2) {
        const a = Math.floor(((item.sourceOffset ?? 0) + (px - x) / scale) / sourceDuration * peaks.length);
        const b = Math.max(a + 1, Math.ceil(((item.sourceOffset ?? 0) + (px + 2 - x) / scale) / sourceDuration * peaks.length));
        let peak = 0;
        for (let bin = a; bin < Math.min(b, a + peaks.length); bin++) {
          const index = item.loop ? ((bin % peaks.length) + peaks.length) % peaks.length : bin;
          if (index >= 0 && index < peaks.length) peak = Math.max(peak, peaks[index]);
        }
        const amplitude = Math.min(1, peak) * height * 8 / 18;
        context.moveTo(px, middle - amplitude);
        context.lineTo(px, middle + amplitude);
      }
      context.stroke();
    }
    context.fillStyle = clipText;
    const fontSize = Math.max(Math.min(10, colors.clipFontSize), colors.clipFontSize * s);
    context.font = `500 ${timelineClipLane(item).count > 1 ? Math.min(fontSize, timelineLaneFontSize(height)) : fontSize}px ${colors.font}`;
    context.textBaseline = "middle";
    context.fillText(ellipsizeCanvasText(context, item.label, width - 16 * s), x + 8 * s, middle);
    context.restore();
    const period = item.sourceDuration ?? (item.range.end - item.range.start);
    if (item.loop && period > 0 && timeToX(period) - timeToX(0) >= 6) {
      const offset = item.sourceOffset ?? 0;
      const first = Math.max(1, Math.ceil((offset + Math.max(0, visibleRange.start - item.range.start)) / period));
      const last = Math.floor((offset + Math.min(item.range.end, visibleRange.end) - item.range.start) / period);
      context.strokeStyle = colors["clip-loop-line"];
      for (let cycle = first; cycle <= last; cycle++) {
        const time = item.range.start + cycle * period - offset;
        if (time <= item.range.start || time >= item.range.end) continue;
        const boundary = timeToX(time);
        context.beginPath(); context.moveTo(boundary, top); context.lineTo(boundary, top + height); context.stroke();
      }
    }
    context.restore();
    return;
  }

  context.save();
  context.globalAlpha = item.disabled ? 0.4 : 1;
  const x = timeToX(item.time);
  context.fillStyle = neutral ? colors.marker : item.color;
  if (item.kind === "marker") {
    context.fillRect(x, rowY + 7 * s, 1, 15 * s);
    context.beginPath();
    context.moveTo(x - 5 * s, rowY + 5 * s);
    context.lineTo(x + 5 * s, rowY + 5 * s);
    context.lineTo(x, rowY + 11 * s);
    context.closePath();
    context.fill();
  } else if (item.kind === "event-cue") {
    const middle = rowY + 13 * s + (cueLabels ? EVENT_LABEL_OFFSET : 0);
    context.beginPath();
    context.moveTo(x, middle - 4);
    context.lineTo(x + 4, middle);
    context.lineTo(x, middle + 4);
    context.lineTo(x - 4, middle);
    context.closePath();
    context.fill();
  } else {
    context.beginPath();
    context.moveTo(x, rowY + 6 * s);
    context.lineTo(x + 6 * s, rowY + 13 * s);
    context.lineTo(x, rowY + 20 * s);
    context.lineTo(x - 6 * s, rowY + 13 * s);
    context.closePath();
    context.fill();
  }
  if (item.selected) { context.strokeStyle = colors.selection; context.stroke(); }
  context.fillStyle = colors["cue-label"];
  context.font = `500 ${Math.max(10, 9 * s)}px ${colors.font}`;
  context.textBaseline = "middle";
  if (item.kind !== "event-cue") context.fillText(item.label, x + 9 * s, rowY + 13 * s);
  else if (cueLabels) {
    context.textAlign = "center";
    context.fillText(item.label, x, rowY + 13 * s - 6);
  }
  context.restore();
}

/** Event cues with a label above them sit this much lower, as in CSS. */
const EVENT_LABEL_OFFSET = 6;
const KEY_CENTER_Y = 19;
/** Extra pointer reach around a key glyph, in CSS pixels. */
const KEY_HIT_SLOP = 4;
const keyGlyphRadius = (selected: boolean) => selected ? 4.5 : 3.5;
const selectionEvent = (event: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }): TimelineSelectionEvent => ({ additive: Boolean(event.ctrlKey || event.metaKey || event.shiftKey) });

function drawKey(
  context: CanvasRenderingContext2D,
  key: TimelineKey,
  rowIndex: number,
  timeToX: (time: number) => number,
  rowHeight: number,
  colors: CanvasColors,
  selected = Boolean(key.selected),
): void {
  const s = rowHeight / TIMELINE_ROW_HEIGHT;
  const x = timeToX(key.time);
  const y = rowIndex * rowHeight + KEY_CENTER_Y * s;
  const radius = keyGlyphRadius(selected) * s;
  context.beginPath();
  context.moveTo(x, y - radius);
  context.lineTo(x + radius, y);
  context.lineTo(x, y + radius);
  context.lineTo(x - radius, y);
  context.closePath();
  context.fillStyle = selected ? colors["key-selected"] : colors.key;
  context.fill();
  context.strokeStyle = colors["key-border"];
  context.lineWidth = 1;
  context.stroke();
}

function drawKeyColumn(
  context: CanvasRenderingContext2D,
  column: TimelineKeyColumn,
  rowIndex: number,
  timeToX: (time: number) => number,
  rowHeight: number,
  colors: CanvasColors,
): void {
  if (column.count <= 1) {
    drawKey(context, {
      kind: "key",
      id: `aggregate:${column.channelId}:${column.time}` as TimelineKey["id"],
      rowId: column.rowId,
      channelId: column.channelId,
      time: column.time,
    }, rowIndex, timeToX, rowHeight, colors);
    return;
  }
  const x = Math.round(timeToX(column.time)) + 0.5;
  const y = rowIndex * rowHeight + 13;
  context.save();
  context.globalAlpha *= Math.min(1, .3 + Math.log2(column.count) / 8);
  context.strokeStyle = colors["key-column"];
  context.lineWidth = Math.min(4, 1 + Math.log2(column.count) / 3);
  context.beginPath();
  context.moveTo(x, y - 9);
  context.lineTo(x, y + 9);
  context.stroke();
  context.restore();
}

function dispatchSafely(
  controller: TimelinePlaybackController | undefined,
  command: TimelinePlaybackCommand,
  onDiagnostic: TimelineEditorProps["onDiagnostic"],
): void {
  if (!controller) return;
  try {
    const result = controller.dispatch(command);
    if (result && typeof (result as PromiseLike<void>).then === "function") {
      void (result as PromiseLike<void>).then(undefined, (error) => {
        onDiagnostic?.({ level: "error", source: "timeline", message: "Playback command failed", error });
      });
    }
  } catch (error) {
    onDiagnostic?.({ level: "error", source: "timeline", message: "Playback command failed", error });
  }
}

export function TimelineEditor({
  handleRef,
  dataSource,
  shortcutScope = "editor",
  editing: editingOptions,
  sidebar,
  selectedItem,
  selectedRowIds,
  onSelectRow,
  selectedKeyIds,
  onSelectKey,
  renderRowActions,
  theme = "dark",
  itemAppearance = "colored",
  eventEditing,
  itemSelection,
  snapTime,
  onEditPreview,
  onScrub,
  getGridLines,
  shortcuts,
  onRenameRow,
  onChangePlaybackRange,
  onMoveRow,
  onReorderRow,
  onToggleRow,
  initialViewState,
  allowViewOutsideRange = true,
  onViewStateChange,
  playbackController,
  frameRate = 24,
  displayMode: initialDisplayMode = "frames",
  variant = "full",
  frameRateOptions,
  frameRateValue,
  onFrameRateChange,
  showTitle = true,
  className,
  onDiagnostic,
  onPerformanceSummary,
  slots,
  labels: labelOverrides,
}: TimelineEditorProps): ReactElement {
  const labels = useMemo(() => ({ ...DEFAULT_TIMELINE_EDITOR_LABELS, ...labelOverrides }), [labelOverrides]);
  const itemEditing = editingOptions && "onCommit" in editingOptions ? editingOptions : undefined;
  const editing = editingOptions && "canEditClip" in editingOptions ? editingOptions : undefined;
  const selectedRowSet = selectedRowIds ? new Set<string>(selectedRowIds) : null;
  // Canvas repaints follow the selected ids, not the identity of the host's array.
  const selectedKeyIdsKey = selectedKeyIds?.join("\u0000");
  const selectedKeySet = useMemo(() => selectedKeyIds ? new Set<string>(selectedKeyIds) : null, [selectedKeyIdsKey]);
  const isKeySelected = (key: TimelineKey) => selectedKeySet ? selectedKeySet.has(key.id) : Boolean(key.selected);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const sidebarId = useId();
  const [sidebarWidth, setSidebarWidth] = useState<number>();
  const sidebarResize = useRef<{ pointer: number; x: number; width: number } | null>(null);
  const resizeSidebar = (element: HTMLElement, width: number) => {
    const available = element.closest(".timeline-editor")!.getBoundingClientRect().width;
    setSidebarWidth(Math.max(Math.min(180, available), Math.min(available, width)));
  };
  const editDrag = useRef<{ pointer: number; x: number; item: TimelineItem; mode: TimelineEditMode; revision: number; source: TimelineDataSource; preview?: TimelineItemEdit } | null>(null);
  const [editPreview, setEditPreview] = useState<TimelineItemEdit | null>(null);
  const fps = normalizeFrameRate(frameRate);
  const revision = useSyncExternalStore(
    useCallback((listener) => dataSource.subscribe(listener), [dataSource]),
    useCallback(() => dataSource.getRevision(), [dataSource]),
    useCallback(() => dataSource.getRevision(), [dataSource]),
  );
  const playbackSnapshotCacheRef = useRef<{
    source: unknown;
    snapshot: TimelinePlaybackSnapshot;
  }>({ source: EMPTY_PLAYBACK, snapshot: EMPTY_PLAYBACK });
  const readPlaybackSnapshot = useCallback(() => {
    let source: unknown = EMPTY_PLAYBACK;
    try {
      source = playbackController?.getSnapshot() ?? EMPTY_PLAYBACK;
    } catch {
      source = EMPTY_PLAYBACK;
    }
    if (source === playbackSnapshotCacheRef.current.source) return playbackSnapshotCacheRef.current.snapshot;
    let snapshot: TimelinePlaybackSnapshot;
    try {
      snapshot = normalizePlaybackSnapshot(source);
    } catch {
      snapshot = EMPTY_PLAYBACK;
    }
    if (samePlaybackSnapshot(playbackSnapshotCacheRef.current.snapshot, snapshot)) {
      playbackSnapshotCacheRef.current = { source, snapshot: playbackSnapshotCacheRef.current.snapshot };
      return playbackSnapshotCacheRef.current.snapshot;
    }
    playbackSnapshotCacheRef.current = { source, snapshot };
    return snapshot;
  }, [playbackController]);
  /**
   * While playing, a host typically re-samples its clock several times a
   * second (the local controller every 100 ms). Those samples only move the
   * playhead and the time readout, which the rAF loop below already projects
   * and writes through refs, so they do not re-render the editor: the
   * rendered snapshot keeps the previous object until something other than
   * `time` / `sampledAtUnixMs` changes. Callers that need the newest sample
   * read `latestPlaybackSnapshot()`.
   */
  const renderedPlaybackRef = useRef<{ controller: TimelinePlaybackController | undefined; snapshot: TimelinePlaybackSnapshot }>({ controller: undefined, snapshot: EMPTY_PLAYBACK });
  const readRenderedPlaybackSnapshot = useCallback(() => {
    const latest = readPlaybackSnapshot();
    const rendered = renderedPlaybackRef.current;
    if (rendered.controller === playbackController && rendered.snapshot !== latest &&
        rendered.snapshot.playing && latest.playing && sameUnlessClockAdvanced(rendered.snapshot, latest)) {
      return rendered.snapshot;
    }
    renderedPlaybackRef.current = { controller: playbackController, snapshot: latest };
    return latest;
  }, [playbackController, readPlaybackSnapshot]);
  const playbackSnapshot = useSyncExternalStore(
    useCallback((listener) => playbackController?.subscribe(listener) ?? (() => undefined), [playbackController]),
    readRenderedPlaybackSnapshot,
    readRenderedPlaybackSnapshot,
  );
  const latestPlaybackSnapshot = readPlaybackSnapshot;
  const onScrubRef = useRef(onScrub);
  useEffect(() => { onScrubRef.current = onScrub; });
  const reportScrub = useCallback((event: TimelineScrubEvent) => {
    if (!latestPlaybackSnapshot().playing) onScrubRef.current?.(event);
  }, [latestPlaybackSnapshot]);
  const editSession = useEditSession(onEditPreview, reportScrub);
  const dataRange = useMemo(() => safeRange(dataSource), [dataSource, revision]);
  const [viewExtent, setViewExtent] = useState<TimeRange | null>(() => isFiniteTimeRange(initialViewState?.viewExtent) && initialViewState!.viewExtent!.end > initialViewState!.viewExtent!.start ? initialViewState!.viewExtent! : null);
  const range = useMemo(() => allowViewOutsideRange ? ({ start: Math.min(dataRange.start, viewExtent?.start ?? dataRange.start), end: Math.max(dataRange.end, viewExtent?.end ?? dataRange.end) }) : dataRange, [dataRange, viewExtent, allowViewOutsideRange]);
  const rangeRef = useRef(range);
  rangeRef.current = range;
  const duration = Math.max(0, range.end - range.start);
  const [playbackRangePreview, setPlaybackRangePreview] = useState<TimeRange | null>(null);
  const playbackRange = playbackSnapshot.available ? (playbackSnapshot.range ?? dataRange) : dataRange;
  const [keyboardPreset, setKeyboardPreset] = useState(() => normalizeKeyboardPreset(initialViewState?.keyboardPreset));
  const shortcutTitle = (label: string, action: keyof typeof keyboardPresets.ue.keys) => {
    const key = keyboardPresets[keyboardPreset].keys[action];
    return key ? `${label} (${key})` : label;
  };
  const [displayMode, setDisplayMode] = useState<"frames" | "seconds">(initialViewState?.displayMode === "seconds" || initialViewState?.displayMode === "frames" ? initialViewState.displayMode : initialDisplayMode);
  const [scroll, setScroll] = useState({ left: 0, top: 0 });
  const [viewport, setViewport] = useState<CanvasViewport>({ width: 0, height: 0 });
  /**
   * Horizontal zoom. `null` = "fit the whole clip to the viewport" — the
   * default, re-applied whenever the clip's range changes (a new clip shows
   * in full, like UE's Sequencer). A number is a user zoom (wheel / range
   * bar). User gestures may expand browsing bounds beyond the data without
   * editing playback bounds. See core/viewRange.ts.
   */
  const [zoomPixelsPerSecond, setZoomPixelsPerSecond] = useState<number | null>(() => Number.isFinite(initialViewState?.pixelsPerSecond) && initialViewState!.pixelsPerSecond! > 0 ? initialViewState!.pixelsPerSecond! : null);
  const pixelsPerSecond = zoomPixelsPerSecond === null
    ? fitPixelsPerSecond(duration, viewport.width)
    : clampPixelsPerSecond(zoomPixelsPerSecond, duration, viewport.width, allowViewOutsideRange);
  /**
   * Vertical zoom (Ctrl+wheel): a multiplier on `--timeline-row-height`,
   * applied as `--timeline-row-zoom` on the root element. The row-height
   * probe below measures the scaled result, so the canvas and the DOM row
   * strip follow it with no further plumbing.
   */
  const [treeWidth, setTreeWidth] = useState<number | null>(() => Number.isFinite(initialViewState?.treeWidth) && initialViewState!.treeWidth! >= 120 ? initialViewState!.treeWidth! : null);
  const [autoScroll, setAutoScroll] = useState(initialViewState?.autoScroll === true);
  const [snap, setSnap] = useState(initialViewState?.snap !== false);
  const [rowZoom, setRowZoom] = useState(() => clampRowZoom(initialViewState?.rowZoom ?? 1));
  const viewStateCallback = useRef(onViewStateChange);
  useEffect(() => { viewStateCallback.current = onViewStateChange; }, [onViewStateChange]);
  useEffect(() => { viewStateCallback.current?.({ treeWidth, pixelsPerSecond: zoomPixelsPerSecond, rowZoom, snap, displayMode, viewExtent, keyboardPreset, autoScroll }); }, [treeWidth, zoomPixelsPerSecond, rowZoom, snap, displayMode, viewExtent, keyboardPreset, autoScroll]);
  // A scrollLeft to apply after the next commit — set together with a zoom
  // change so the browser clamps it against the NEW content width, not the
  // one still in the DOM at event time.
  const pendingScrollLeftRef = useRef<number | null>(null);
  // The view most recently handed to `applyView` and not yet rendered —
  // several wheel events in one frame must each build on the previous one,
  // not on the state the last render saw.
  const pendingViewRef = useRef<ViewRange | null>(null);
  const rangeBarRef = useRef<HTMLDivElement>(null);
  const rulerRef = useRef<HTMLDivElement>(null);
  const rangeDragRef = useRef<{ pointerId: number; mode: "pan" | "start" | "end"; originX: number; view: ViewRange; thumb: ViewRangeThumb; range: TimeRange } | null>(null);
  const [devicePixelRatio, setDevicePixelRatio] = useState(safeDevicePixelRatio);
  const [localTime, setLocalTime] = useState(range.start);
  const [scrubbing, setScrubbing] = useState(false);
  const [localLoopRange, setLocalLoopRange] = useState<TimeRange | null>(null);
  const [loopDragPreview, setLoopDragPreview] = useState<TimeRange | null>(null);
  const scrubOriginRef = useRef(range.start);
  const scrubPreviewRef = useRef(range.start);
  // Live scrubbing: the controller was playing when the scrub started, so it
  // is paused for the drag and resumed when the pointer is released.
  const scrubWasPlayingRef = useRef(false);
  const pointerIdRef = useRef<number | null>(null);
  const loopPointerIdRef = useRef<number | null>(null);
  const loopDragOriginRef = useRef(range.start);
  const timelineViewportRef = useRef<HTMLDivElement>(null);
  const treeViewportRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rootRef = useRef<HTMLElement>(null);
  const colors = useCanvasTheme(rootRef);
  const playheadRef = useRef<HTMLDivElement>(null);
  const readoutRef = useRef<HTMLButtonElement>(null);
  const settingsRef = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const closeOutside = (event: Event) => {
      const settings = settingsRef.current;
      if (settings?.open && event.target instanceof Node && !settings.contains(event.target)) settings.open = false;
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
    };
  }, []);
  const rowHeightProbeRef = useRef<HTMLDivElement>(null);
  const tickWidthProbeRef = useRef<HTMLSpanElement>(null);
  const [selectedTarget, setSelectedTarget] = useState<TimelinePlaybackTarget | null>(null);
  const [measuredRowHeight, setMeasuredRowHeight] = useState(0);
  const [tickCharacterWidth, setTickCharacterWidth] = useState(6);
  /**
   * `--timeline-row-height` is a rem value, so it tracks a host's root
   * font-size (UI scale). Canvas drawing and the virtualized row transform
   * below work in raw pixels, so they must follow the same *rendered* pixel
   * height rather than the `TIMELINE_ROW_HEIGHT` constant, or rows painted on
   * the canvas would drift out of alignment with the DOM row strip whenever
   * the host scales its UI. `measuredRowHeight` reads that rendered height
   * from an always-mounted, invisible probe box; it falls back to the
   * constant (and stays 0 -> constant in jsdom, where ResizeObserver is
   * stubbed and ResizeObserver never fires) so this has no effect outside a
   * real browser layout.
   */
  const rowHeight = measuredRowHeight > 0 ? measuredRowHeight : TIMELINE_ROW_HEIGHT;

  useEffect(() => {
    setLocalTime((time) => clampTimelineTime(time, playbackRange));
    setLocalLoopRange((loop) => clampTimelineLoopRange(loop, playbackRange));
  }, [playbackRange.start, playbackRange.end]);

  const previousRange = useRef(dataRange);
  const previousDisplayMode = useRef(initialDisplayMode);
  // A different clip (range) -> back to "fit the whole clip".
  useEffect(() => {
    if (previousRange.current.start !== dataRange.start || previousRange.current.end !== dataRange.end) { setZoomPixelsPerSecond(null); setViewExtent(null); }
    previousRange.current = dataRange;
  }, [dataRange.start, dataRange.end]);

  useLayoutEffect(() => {
    pendingViewRef.current = null;
    const pending = pendingScrollLeftRef.current;
    const element = timelineViewportRef.current;
    if (!element) return;
    pendingScrollLeftRef.current = null;
    const left = allowViewOutsideRange ? pending : clampScrollLeft(pending ?? element.scrollLeft, duration, pixelsPerSecond, viewport.width);
    if (left === null) return;
    element.scrollLeft = left;
    if (!allowViewOutsideRange) setScroll((current) => current.left === left ? current : { ...current, left });
  });

  useEffect(() => {
    if (previousDisplayMode.current !== initialDisplayMode) setDisplayMode(initialDisplayMode);
    previousDisplayMode.current = initialDisplayMode;
  }, [initialDisplayMode]);

  useEffect(() => {
    const element = rowHeightProbeRef.current;
    const tickProbe = tickWidthProbeRef.current;
    if (!element || !tickProbe) return;
    const update = () => {
      setMeasuredRowHeight(element.getBoundingClientRect().height);
      const width = tickProbe.getBoundingClientRect().width;
      if (width > 0) setTickCharacterWidth(width / 8);
    };
    update();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", update);
      return () => window.removeEventListener("resize", update);
    }
    const observer = new ResizeObserver(update);
    observer.observe(element);
    observer.observe(tickProbe);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = timelineViewportRef.current;
    if (!element) return;
    const update = () => setViewport({ width: element.clientWidth, height: element.clientHeight });
    update();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", update);
      return () => window.removeEventListener("resize", update);
    }
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const update = () => setDevicePixelRatio(safeDevicePixelRatio());
    window.addEventListener("resize", update);
    const media = typeof window.matchMedia === "function"
      ? window.matchMedia(`(resolution: ${safeDevicePixelRatio()}dppx)`)
      : undefined;
    media?.addEventListener?.("change", update);
    return () => {
      window.removeEventListener("resize", update);
      media?.removeEventListener?.("change", update);
    };
  }, []);

  // The rendered snapshot may hold an older clock sample while playing; render
  // and act on the newest sample, as when every sample re-rendered.
  const readTime = useCallback(
    () => playbackController && playbackSnapshot.available ? latestPlaybackSnapshot().time : localTime,
    [latestPlaybackSnapshot, localTime, playbackController, playbackSnapshot.available],
  );
  // Last drawn playhead, so a re-render or a late clock sample does not pull it back.
  const drawnPlayheadRef = useRef<{ controller: TimelinePlaybackController | undefined; time: number } | null>(null);
  const readPlayheadTime = useCallback(() => {
    if (!playbackController || !playbackSnapshot.available) return localTime;
    const drawn = drawnPlayheadRef.current;
    return settleTimelinePlayheadTime(drawn?.controller === playbackController ? drawn.time : null, latestPlaybackSnapshot());
  }, [latestPlaybackSnapshot, localTime, playbackController, playbackSnapshot.available]);
  const time = readPlayheadTime();
  const canTransport = Boolean(playbackController && playbackSnapshot.available);
  const rowCountValue = dataSource.getRowCount();
  const rowCount = Number.isFinite(rowCountValue) ? Math.max(0, Math.floor(rowCountValue)) : 0;
  const rowQuery = visibleTimelineRowQuery(rowCount, scroll.top, viewport.height, rowHeight);
  const rows = useMemo(
    () => dataSource.getRows(rowQuery),
    [dataSource, revision, rowQuery.start, rowQuery.count],
  );
  const totalHeight = rowCount * rowHeight;
  const totalWidth = Math.max(viewport.width, duration * pixelsPerSecond);
  const visibleTimeRange = {
    start: Math.max(range.start, range.start + scroll.left / pixelsPerSecond),
    end: Math.min(range.end, range.start + (scroll.left + viewport.width) / pixelsPerSecond),
  };
  const rowIds = useMemo(() => rows.map((row) => row.id), [rows]);
  const visibleQuery = useMemo(() => ({ rowIds, range: visibleTimeRange }), [rowIds, visibleTimeRange.start, visibleTimeRange.end]);
  const rowTargets = useMemo(() => {
    const targets = new Map<string, TimelinePlaybackTarget>();
    for (const row of rows) {
      const target = dataSource.getPlaybackTarget?.(row.id);
      if (target) targets.set(row.id, target);
    }
    return targets;
  }, [dataSource, revision, rows]);
  const clipEditing = useClipEditing({ editing, neutral: itemAppearance === "neutral", labels, dataSource, viewport: timelineViewportRef, scale: pixelsPerSecond, rowHeight, range, fps, displayMode, snap, scrollLeft: scroll.left, width: viewport.width,
    snapTime, session: editSession, isSelected: (clip, fallback) => selection.isSelected(clip, fallback) });
  const visibleItems = useMemo(() => dataSource.getItems(visibleQuery), [dataSource, revision, visibleQuery]);
  const commandTarget = resolveTimelinePlaybackTarget(selectedTarget, playbackSnapshot);
  useEffect(() => {
    if (!canTransport || !playbackSnapshot.looping) { loopPointerIdRef.current = null; setLoopDragPreview(null); }
  }, [canTransport, playbackSnapshot.looping]);
  const loopRange = canTransport ? (playbackSnapshot.loopRange ?? null) : localLoopRange;

  const updateReadout = useCallback((nextTime: number) => {
    if (readoutRef.current) {
      readoutRef.current.textContent = variant === "compact"
        ? formatCompactTimelineReadout(nextTime, playbackRange, displayMode, fps)
        : formatTimelineReadout(nextTime, playbackRange, displayMode, fps);
    }
  }, [displayMode, fps, playbackRange.start, playbackRange.end, variant]);

  const updatePlayhead = useCallback((nextTime: number) => {
    const x = (nextTime - range.start) * pixelsPerSecond - scroll.left;
    if (playheadRef.current) playheadRef.current.style.transform = `translate3d(${x}px,0,0)`;
    drawnPlayheadRef.current = { controller: playbackController, time: nextTime };
    updateReadout(nextTime);
  }, [pixelsPerSecond, playbackController, range.start, scroll.left, updateReadout]);

  useEffect(() => updatePlayhead(readPlayheadTime()), [time, readPlayheadTime, updatePlayhead]);

  const seekFromClientX = useCallback((clientX: number, bypass = false, isPress = false) => {
    const element = timelineViewportRef.current;
    if (!element) return;
    const next = resolveTimelineSeekTime(
      range.start + (clientX - element.getBoundingClientRect().left + element.scrollLeft) / pixelsPerSecond,
      playbackRange,
      snap && !bypass ? "frame-snap" : "unsnapped",
      fps,
    );
    const isNew = isPress || next !== scrubPreviewRef.current;
    scrubPreviewRef.current = next;
    updatePlayhead(next);
    // Live scrub: every pointer sample seeks the controller so the host
    // (a 3D viewport, an audio engine) follows the drag, not just the
    // playhead line. Without a controller the local time is only committed
    // on release (a state update per move would re-render the whole editor).
    if (playbackController && playbackSnapshot.available) {
      dispatchSafely(playbackController, { type: "seek", time: next, target: commandTarget }, onDiagnostic);
    }
    // The drag itself paused the transport, even if the host has not reported that yet.
    if (isNew && (!playbackController || playbackSnapshot.available)) onScrubRef.current?.({ time: next });
  }, [commandTarget, snap, fps, onDiagnostic, pixelsPerSecond, playbackController, playbackSnapshot.available, range.start, playbackRange, updatePlayhead]);

  const hitItem = useCallback((clientX: number, clientY: number) => {
    const element = timelineViewportRef.current;
    if (!element) return;
    const box = element.getBoundingClientRect();
    const x = clientX - box.left + element.scrollLeft;
    const y = (clientY - box.top + element.scrollTop) / rowHeight;
    const rowIndex = Math.floor(y);
    const row = dataSource.getRows({ start: rowIndex, count: 1 })[0];
    const hitTime = range.start + x / pixelsPerSecond;
    const items = row && !row.locked ? dataSource.getItems({ rowIds: [row.id], range: { start: hitTime - 8 / pixelsPerSecond, end: hitTime + 8 / pixelsPerSecond } }) : [];
    return [...items].reverse().find(item => item.kind === "clip"
      ? hitTime >= item.range.start && hitTime <= item.range.end &&
        Math.floor((y - rowIndex) * timelineClipLane(item).count) === timelineClipLane(item).index
      : Math.abs(item.time - hitTime) * pixelsPerSecond <= 8);
  }, [dataSource, range.start, pixelsPerSecond, rowHeight]);

  const snapFor = (item: TimelineItem, mode: TimelineEditMode, bypass: boolean) =>
    snap && !bypass && (snapTime ? (value: number) => snapTime(value, { item, mode }) : true);
  const canMoveItem = (item: TimelineItem) => item.kind === "clip" ? !editing || canMoveEditableClip(editing, item)
    : item.kind === "event-cue" ? !eventEditing || eventEditing.canEdit(item) : true;
  const isCanvasClipEdge = (item: TimelineItem | undefined, clientX: number) => {
    const element = timelineViewportRef.current;
    if (!itemEditing || item?.kind !== "clip" || !element) return false;
    const x = clientX - element.getBoundingClientRect().left + element.scrollLeft;
    return [item.range.start, item.range.end].some(time => Math.abs((time - range.start) * pixelsPerSecond - x) < 6);
  };
  const selection = useItemSelection({
    selection: itemSelection, dataSource, revision, viewport: timelineViewportRef, range, scale: pixelsPerSecond, rowHeight,
    scrollLeft: scroll.left, scrollTop: scroll.top, fps, session: editSession, canMove: canMoveItem,
    snap: (item, bypass) => snapFor(item, "move", bypass),
    hitTest: event => {
      const target = event.target as HTMLElement;
      const { clipId, cueId } = target.closest<HTMLElement>("[data-clip-id], [data-cue-id]")?.dataset ?? {};
      if (clipId === undefined && cueId === undefined) {
        const item = hitItem(event.clientX, event.clientY);
        return { item, edge: isCanvasClipEdge(item, event.clientX) };
      }
      return {
        item: visibleItems.find(item => clipId !== undefined ? item.kind === "clip" && item.id === clipId : item.kind === "event-cue" && item.id === cueId),
        edge: Boolean(target.closest("[data-trim-edge]")),
      };
    },
    clickAt: event => {
      if (!onSelectKey || (event.target as HTMLElement).closest("[data-clip-id], [data-cue-id]")) return undefined;
      const key = hitKey(event.clientX, event.clientY);
      return key && (() => onSelectKey(key, { additive: true }));
    },
    moveBounds: items => editing?.allowMoveBeforeRange && items.every(item => item.kind === "clip") ? { start: -Infinity, end: range.end } : range,
    selectItem: item => {
      if (item.kind === "clip" && editing?.canEditClip(item)) editing.onSelectClip(item.id);
      else if (item.kind === "event-cue" && eventEditing?.canEdit(item)) eventEditing.onSelect(item.id);
      else itemEditing?.onSelect?.(item);
    },
    hasOwnCommands: (item, target) => item.kind === "clip" ? Boolean(editing) && editing!.selectedClipId === item.id
      : target.closest<HTMLElement>("[data-cue-id]")?.dataset.cueId === item.id,
  });
  // Items at their proposed position while a group moves.
  const displayItems = useMemo(() => {
    if (!selection.moving) return visibleItems;
    const moving = new Set(selection.moving.map(edit => itemKey(edit.item)));
    const shown = new Set<string>(rowIds);
    return [...visibleItems.filter(item => !moving.has(itemKey(item))), ...selection.moving.map(edit => edit.next).filter(item => shown.has(item.rowId))];
  }, [visibleItems, selection.moving, rowIds]);
  const editableClips = editing ? displayItems.filter(item => item.kind === "clip" && editing.canEditClip(item)) : [];

  /** Nearest key whose glyph, plus `KEY_HIT_SLOP`, contains the pointer. */
  const hitKey = (clientX: number, clientY: number): TimelineKey | undefined => {
    const element = timelineViewportRef.current;
    if (!element) return undefined;
    const box = element.getBoundingClientRect();
    const x = clientX - box.left + element.scrollLeft;
    const y = clientY - box.top + element.scrollTop;
    const rowIndex = Math.floor(y / rowHeight);
    const row = rowIndex >= 0 ? dataSource.getRows({ start: rowIndex, count: 1 })[0] : undefined;
    if (!row) return undefined;
    const s = rowHeight / TIMELINE_ROW_HEIGHT;
    const dy = Math.abs(y - (rowIndex * rowHeight + KEY_CENTER_Y * s));
    const reach = keyGlyphRadius(true) * s + KEY_HIT_SLOP;
    if (dy > reach) return undefined;
    const hitTime = range.start + x / pixelsPerSecond;
    const query = { rowIds: [row.id], range: { start: hitTime - reach / pixelsPerSecond, end: hitTime + reach / pixelsPerSecond } };
    // Aggregated columns hide individual keys, so there is nothing to pick.
    if ((dataSource.getKeyColumns?.(query, pixelsPerSecond) ?? []).length > 0) return undefined;
    let best: TimelineKey | undefined;
    let bestDistance = Infinity;
    for (const key of dataSource.getKeys(query)) {
      const dx = Math.abs(key.time - hitTime) * pixelsPerSecond;
      const limit = keyGlyphRadius(isKeySelected(key)) * s + KEY_HIT_SLOP;
      if (dx <= limit && dy <= limit && dx < bestDistance) { best = key; bestDistance = dx; }
    }
    return best;
  };

  const onPointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    if (onSelectKey && event.currentTarget === timelineViewportRef.current) {
      const key = hitKey(event.clientX, event.clientY);
      if (key) {
        event.currentTarget.focus();
        onSelectKey(key, selectionEvent(event));
        return;
      }
    }
    if (itemEditing && event.currentTarget === timelineViewportRef.current) {
      const element = event.currentTarget;
      const item = hitItem(event.clientX, event.clientY);
      const box = element.getBoundingClientRect();
      const hitTime = range.start + (event.clientX - box.left + element.scrollLeft) / pixelsPerSecond;
      if (item) {
        const mode: TimelineEditMode = item.kind !== "clip" ? "move"
          : Math.abs(hitTime - item.range.start) * pixelsPerSecond < 6 ? "resize-start"
          : Math.abs(hitTime - item.range.end) * pixelsPerSecond < 6 ? "resize-end" : "move";
        setEditPreview(null);
        editDrag.current = { pointer: event.pointerId, x: event.clientX, item, mode, revision, source: dataSource };
        element.setPointerCapture(event.pointerId);
        editSession.begin(element);
        element.focus();
        itemEditing.onSelect?.(item);
        itemEditing.onStart?.();
        return;
      }
    }
    timelineViewportRef.current?.focus();
    pointerIdRef.current = event.pointerId;
    const startTime = readTime();
    scrubOriginRef.current = startTime;
    scrubPreviewRef.current = startTime;
    event.currentTarget.setPointerCapture(event.pointerId);
    setScrubbing(true);
    scrubWasPlayingRef.current = Boolean(playbackController && playbackSnapshot.available && playbackSnapshot.playing);
    if (scrubWasPlayingRef.current && playbackController) {
      dispatchSafely(playbackController, { type: "pause", target: commandTarget }, onDiagnostic);
    }
    seekFromClientX(event.clientX, event.altKey, true);
  }, [commandTarget, onDiagnostic, playbackController, playbackSnapshot.available, playbackSnapshot.playing, seekFromClientX, readTime, itemEditing, hitItem, dataSource, pixelsPerSecond, range.start, revision, onSelectKey, hitKey]);

  const onPointerMove = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = editDrag.current;
    if (drag && drag.pointer === event.pointerId) {
      try {
        drag.preview = proposeTimelineItemEdit(drag.item, drag.mode, (event.clientX - drag.x) / pixelsPerSecond, range, fps, snapFor(drag.item, drag.mode, event.altKey));
        setEditPreview(drag.preview);
        if (dataSource === drag.source && revision === drag.revision) editSession.report([drag.preview]);
      }
      catch (error) { onDiagnostic?.({ level: "error", source: "timeline", message: "Cannot edit item", error }); }
      return;
    }

    if (pointerIdRef.current !== event.pointerId) return;
    seekFromClientX(event.clientX, event.altKey);
  }, [seekFromClientX, pixelsPerSecond, range, fps, snap, snapTime, dataSource, revision, editSession, onDiagnostic]);

  const finishScrub = useCallback((event: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const drag = editDrag.current;
    if (drag && drag.pointer === event.pointerId) {
      editDrag.current = null;
      setEditPreview(null);
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
      if (!cancelled && itemEditing && dataSource === drag.source && revision === drag.revision && Math.abs(event.clientX - drag.x) > 2) {
        // Commit what the user last saw, even if Alt changes before pointerup.
        try { itemEditing.onCommit(drag.preview ?? proposeTimelineItemEdit(drag.item, drag.mode, (event.clientX - drag.x) / pixelsPerSecond, range, fps, snapFor(drag.item, drag.mode, event.altKey))); }
        catch (error) { onDiagnostic?.({ level: "error", source: "timeline", message: "Item edit rejected", error }); }
      }
      editSession.finish();
      return;
    }

    if (pointerIdRef.current !== event.pointerId) return;
    if (cancelled) {
      const origin = scrubOriginRef.current;
      scrubPreviewRef.current = origin;
      updatePlayhead(origin);
      if (playbackController && playbackSnapshot.available) dispatchSafely(playbackController, { type: "seek", time: origin, target: commandTarget }, onDiagnostic);
      else setLocalTime(origin);
    } else if (playbackController && playbackSnapshot.available) {
      dispatchSafely(playbackController, { type: "seek", time: scrubPreviewRef.current, target: commandTarget }, onDiagnostic);
    } else if (!playbackController) {
      setLocalTime(scrubPreviewRef.current);
    }
    if (scrubWasPlayingRef.current && playbackController && playbackSnapshot.available) {
      dispatchSafely(playbackController, { type: "play", target: commandTarget }, onDiagnostic);
    }
    scrubWasPlayingRef.current = false;
    pointerIdRef.current = null;
    setScrubbing(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }, [commandTarget, onDiagnostic, playbackController, playbackSnapshot.available, updatePlayhead, itemEditing, dataSource, revision, pixelsPerSecond, range, fps, snap, snapTime, editSession]);

  /** Seek transport (skip-to-start/end, frame step) shares scrub's dispatch-or-local-set split. */
  const seekTo = useCallback((nextTime: number) => {
    const clamped = resolveTimelineSeekTime(nextTime, playbackRange, "frame-snap", fps);
    drawnPlayheadRef.current = null;
    if (playbackController && playbackSnapshot.available) {
      dispatchSafely(playbackController, { type: "seek", time: clamped, target: commandTarget }, onDiagnostic);
      // Also find a playhead that was already there but scrolled out of view.
      const latest = latestPlaybackSnapshot();
      if (!latest.playing && latest.time === clamped) revealPlayheadRef.current(clamped);
      reportScrub({ time: clamped });
    } else if (!playbackController) {
      setLocalTime(clamped);
      revealPlayheadRef.current(clamped);
      reportScrub({ time: clamped });
    }
  }, [commandTarget, fps, latestPlaybackSnapshot, onDiagnostic, playbackController, playbackSnapshot.available, playbackRange, reportScrub]);

  const stepFrame = useCallback((direction: -1 | 1) => {
    const stepped = resolveTimelineSeekTime(readTime() + direction / fps, playbackRange, "frame-snap", fps);
    seekTo(stepped);
  }, [fps, playbackRange, seekTo, readTime]);

  /** Editing shortcuts stay local; transport/view shortcuts can be shared with the host. */
  const onViewportKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key === "Escape" && editDrag.current) {
      const pointer = editDrag.current.pointer;
      editDrag.current = null;
      setEditPreview(null);
      editSession.finish();
      if (timelineViewportRef.current?.hasPointerCapture(pointer)) timelineViewportRef.current?.releasePointerCapture(pointer);
      event.preventDefault();
      return;
    }
    if (event.defaultPrevented || event.nativeEvent.isComposing) return;
    const target = event.target as HTMLElement;
    if (target.closest(".timeline-editor__event-cue") && (event.ctrlKey || event.metaKey) && ["z", "y"].includes(event.key.toLowerCase())) {
      clipEditing.onKeyDown(event);
      return;
    }
    if (target.closest(".timeline-editor__inspector, .timeline-editor__sidebar") || isShortcutInput(target)) return;
    const button = target.closest("button, [role=button], summary");
    if (button && !target.closest(".timeline-editor__transport")) return;
    // The viewport already offered its own keys to the selection.
    if (!button && !timelineViewportRef.current?.contains(target) && selection.onKeyDown(event)) return;
    if (!button && event.key === "Escape" && onSelectKey) {
      onSelectKey(null, { additive: false });
    }
    if (!button && clipEditing.onKeyDown(event)) return;
    onTransportKeyDown(event);
  };

  const onTransportKeyDown = (event: Pick<KeyboardEvent, "key" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey" | "repeat" | "preventDefault">) => {
    if (duration <= 0) return;
    const action = keyboardAction(keyboardPreset, event);
    const transport = (type: "play" | "pause") => dispatchSafely(playbackController, { type, target: commandTarget }, onDiagnostic);
    if (action === "toggle") { if (!event.repeat) transport(playbackSnapshot.playing ? "pause" : "play"); }
    else if (action === "play") transport("play");
    else if (action === "pause") transport("pause");
    else if (action === "start") seekTo(playbackRange.start);
    else if (action === "end") seekTo(playbackRange.end);
    else if (action === "previous") stepFrame(-1);
    else if (action === "next") stepFrame(1);
    else if (action === "loop") { if (!event.repeat) dispatchTransport({ type: "setLooping", looping: !playbackSnapshot.looping }); }
    else if (action === "autoScroll") { if (!event.repeat) setAutoScroll(value => !value); }
    else if (action === "zoomIn" || action === "zoomOut") {
      const element = timelineViewportRef.current;
      if (element) applyView(zoomAroundAnchor({ pixelsPerSecond, scrollLeft: element.scrollLeft }, action === "zoomIn" ? 1.1 : 1 / 1.1, element.clientWidth / 2, duration, element.clientWidth, allowViewOutsideRange));
    }
    else if (action === "fit") { setViewExtent(null); setZoomPixelsPerSecond(null); if (timelineViewportRef.current) timelineViewportRef.current.scrollLeft = 0; }
    else return;
    event.preventDefault();
  };

  const onShortcutKeyDown = useEditorShortcuts({
    shortcuts, scope: shortcutScope, root: rootRef, isEditing: editSession.isActive,
    togglePlayback: event => { if (keyboardAction(keyboardPreset, event) === "toggle") onTransportKeyDown(event); },
  });
  const transportKeyDownRef = useRef(onTransportKeyDown);
  useEffect(() => { transportKeyDownRef.current = onTransportKeyDown; });
  useEffect(() => {
    if (shortcutScope !== "document") return;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      if (event.defaultPrevented || event.isComposing || !(target instanceof HTMLElement) || rootRef.current?.closest("[inert]")) return;
      // Local editors handle their own keys, including settings, inspectors and other instances.
      if (target.closest(".timeline-editor") || isShortcutInput(target) || target.closest("button, [role=button], summary, a[href], [role=menu], [role=dialog], [role=checkbox], [role=radio], [role=tab], [role=tablist], [role=menuitem], [role=menuitemcheckbox], [role=menuitemradio], [role=switch], [role=application], [role=listbox], [role=option], [role=tree], [role=treeitem], [role=grid], [role=gridcell], [role=separator], [role=scrollbar], dialog, [inert]")) return;
      transportKeyDownRef.current(event);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [shortcutScope]);

  const dispatchLoopRange = useCallback((next: TimeRange | null) => {
    if (playbackController && playbackSnapshot.available) {
      dispatchSafely(playbackController, { type: "setLoopRange", range: next, target: commandTarget }, onDiagnostic);
    } else if (!playbackController) {
      setLocalLoopRange(clampTimelineLoopRange(next, playbackRange));
    }
  }, [commandTarget, playbackRange, onDiagnostic, playbackController, playbackSnapshot.available]);

  const loopTimeFromClientX = useCallback((clientX: number, bypass = false) => {
    const element = timelineViewportRef.current;
    if (!element) return playbackRange.start;
    return resolveTimelineSeekTime(
      range.start + (clientX - element.getBoundingClientRect().left + element.scrollLeft) / pixelsPerSecond,
      playbackRange,
      snap && !bypass ? "frame-snap" : "unsnapped",
      fps,
    );
  }, [snap, fps, pixelsPerSecond, range.start, playbackRange]);

  const onLoopLanePointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    loopPointerIdRef.current = event.pointerId;
    const origin = loopTimeFromClientX(event.clientX, event.altKey);
    loopDragOriginRef.current = origin;
    event.currentTarget.setPointerCapture(event.pointerId);
    setLoopDragPreview({ start: origin, end: origin });
  }, [loopTimeFromClientX]);

  const onLoopLanePointerMove = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (loopPointerIdRef.current !== event.pointerId) return;
    const current = loopTimeFromClientX(event.clientX, event.altKey);
    const origin = loopDragOriginRef.current;
    setLoopDragPreview({ start: Math.min(origin, current), end: Math.max(origin, current) });
  }, [loopTimeFromClientX]);

  const finishLoopDrag = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (loopPointerIdRef.current !== event.pointerId) return;
    loopPointerIdRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    setLoopDragPreview((preview) => {
      if (preview) dispatchLoopRange(clampTimelineLoopRange(preview, playbackRange));
      return null;
    });
  }, [dispatchLoopRange, playbackRange]);

  const clearLoopRange = useCallback((event: { stopPropagation(): void }) => {
    event.stopPropagation();
    dispatchLoopRange(null);
  }, [dispatchLoopRange]);

  /**
   * Sets zoom and horizontal scroll together. `scroll.left` is updated in the
   * same render (so the canvas, ticks and playhead already agree with the
   * new zoom), and the DOM scrollLeft is applied after commit (see
   * `pendingScrollLeftRef`); the resulting scroll event then re-reads the
   * same value.
   */
  const applyView = useCallback((desired: ViewRange) => {
    const current = rangeRef.current;
    const width = timelineViewportRef.current?.clientWidth ?? 0;
    if (!allowViewOutsideRange) {
      const pps = clampPixelsPerSecond(desired.pixelsPerSecond, current.end - current.start, width);
      desired = { pixelsPerSecond: pps, scrollLeft: clampScrollLeft(desired.scrollLeft, current.end - current.start, pps, width) };
    }
    const start = allowViewOutsideRange ? Math.min(current.start, current.start + desired.scrollLeft / desired.pixelsPerSecond) : current.start;
    const end = allowViewOutsideRange ? Math.max(current.end, current.start + (desired.scrollLeft + width) / desired.pixelsPerSecond) : current.end;
    const next = { ...desired, scrollLeft: desired.scrollLeft + (current.start - start) * desired.pixelsPerSecond };
    rangeRef.current = { start, end };
    setViewExtent(allowViewOutsideRange ? { start, end } : null);
    pendingViewRef.current = next;
    setZoomPixelsPerSecond(next.pixelsPerSecond);
    pendingScrollLeftRef.current = next.scrollLeft;
    setScroll((current) => (current.left === next.scrollLeft ? current : { ...current, left: next.scrollLeft }));
  }, [allowViewOutsideRange]);

  const panHandlers = usePointerNavigation(timelineViewportRef, keyboardPreset, (clientX) => {
    const element = timelineViewportRef.current!;
    const startRange = { ...rangeRef.current };
    const base = pendingViewRef.current ?? { pixelsPerSecond, scrollLeft: element.scrollLeft };
    const anchor = clientX - element.getBoundingClientRect().left;
    return (dx: number | null) => {
      if (dx === null) {
        rangeRef.current = startRange;
        applyView(base);
        rangeRef.current = startRange;
        setViewExtent(viewExtent);
        setZoomPixelsPerSecond(zoomPixelsPerSecond);
        return;
      }
      const next = zoomAroundAnchor(base, Math.exp(dx * 0.005), anchor, startRange.end - startRange.start, element.clientWidth, allowViewOutsideRange);
      applyView({ ...next, scrollLeft: next.scrollLeft + (startRange.start - rangeRef.current.start) * next.pixelsPerSecond });
    };
  });

  const revealTime = (nextTime: number) => {
    const element = timelineViewportRef.current;
    if (!element) return;
    const currentRange = rangeRef.current;
    const width = element.clientWidth;
    const view = pendingViewRef.current ?? { pixelsPerSecond, scrollLeft: element.scrollLeft };
    const desired = scrollLeftToReveal((nextTime - currentRange.start) * view.pixelsPerSecond, view.scrollLeft, width);
    if (desired === null) return;
    const maxLeft = Math.max(0, (Math.max(currentRange.end, playbackRange.end, nextTime) - currentRange.start) * view.pixelsPerSecond - width);
    const bounded = Math.min(maxLeft, Math.max(nextTime < currentRange.start ? -Infinity : 0, desired));
    const nextLeft = allowViewOutsideRange ? bounded : clampScrollLeft(bounded, currentRange.end - currentRange.start, view.pixelsPerSecond, width);
    if (Math.abs(nextLeft - view.scrollLeft) > 0.5) applyView({ pixelsPerSecond: view.pixelsPerSecond, scrollLeft: nextLeft });
  };
  /** Follow the playhead unless a pointer gesture is using the current view. */
  const revealPlayhead = (nextTime: number) => {
    if (pointerIdRef.current !== null || editDrag.current || editSession.isActive() || loopPointerIdRef.current !== null || rangeDragRef.current || playbackRangePreview ||
        clipEditing.indicator || timelineViewportRef.current?.parentElement?.classList.contains("is-panning")) return;
    revealTime(nextTime);
  };
  const revealTimeRef = useRef(revealTime);
  revealTimeRef.current = revealTime;
  const revealPlayheadRef = useRef(revealPlayhead);
  revealPlayheadRef.current = revealPlayhead;
  useImperativeHandle(handleRef, () => ({ revealTime: nextTime => revealTimeRef.current(nextTime) }), []);
  usePlaybackJumps(playbackController, latestPlaybackSnapshot, nextTime => {
    // A jump is never smoothed, even when a loop seam hides it.
    drawnPlayheadRef.current = null;
    revealPlayheadRef.current(nextTime);
  });

  useEffect(() => {
    if (!playbackController || !playbackSnapshot.available || !playbackSnapshot.playing || typeof requestAnimationFrame === "undefined") return;
    let frame = 0;
    const tick = () => {
      const nextTime = readPlayheadTime();
      updatePlayhead(nextTime);
      // Page only when the head leaves the visible area. Keep zoom and vertical scroll.
      if (autoScroll) revealPlayheadRef.current(nextTime);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playbackController, playbackSnapshot, readPlayheadTime, updatePlayhead, autoScroll]);

  const viewRef = useRef<{ pixelsPerSecond: number; duration: number; width: number }>({ pixelsPerSecond, duration, width: viewport.width });
  viewRef.current = { pixelsPerSecond, duration, width: viewport.width };

  /** Non-passive wheel navigation follows the selected operation preset. */
  useEffect(() => {
    const viewportElement = timelineViewportRef.current;
    if (!viewportElement) return;
    const onWheel = (event: WheelEvent) => {
      if (editDrag.current) { event.preventDefault(); return; }
      const action = wheelAction(keyboardPreset, event);
      if (!action) return;
      const { duration: clipDuration, width } = viewRef.current;
      const base: ViewRange = pendingViewRef.current ?? { pixelsPerSecond: viewRef.current.pixelsPerSecond, scrollLeft: viewportElement.scrollLeft };
      const pps = base.pixelsPerSecond;
      if (action === "row-zoom") {
        event.preventDefault();
        setRowZoom((zoom) => clampRowZoom(zoom * wheelRowZoomFactor(event.deltaY, event.deltaMode)));
        return;
      }
      if (action === "pan-y") {
        event.preventDefault();
        const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaMode === 2 ? event.deltaY * viewportElement.clientHeight : event.deltaY;
        viewportElement.scrollTop += delta;
        return;
      }
      if (action === "pan-x") {
        event.preventDefault();
        const raw = event.shiftKey || event.ctrlKey || event.metaKey ? (event.deltaY || event.deltaX) : event.deltaX;
        const delta = event.deltaMode === 1 ? raw * 16 : event.deltaMode === 2 ? raw * width : raw;
        applyView({ pixelsPerSecond: pps, scrollLeft: base.scrollLeft + delta });
        return;
      }
      if (event.deltaY === 0) return;
      event.preventDefault();
      const anchorX = event.clientX - viewportElement.getBoundingClientRect().left;
      applyView(zoomAroundAnchor(
        base,
        wheelZoomFactor(event.deltaY, event.deltaMode),
        anchorX,
        clipDuration,
        width,
        allowViewOutsideRange,
      ));
    };
    const rulerElement = rulerRef.current;
    viewportElement.addEventListener("wheel", onWheel, { passive: false });
    rulerElement?.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      viewportElement.removeEventListener("wheel", onWheel);
      rulerElement?.removeEventListener("wheel", onWheel);
    };
  }, [applyView, allowViewOutsideRange, keyboardPreset]);

  const thumb = viewRangeThumb({ pixelsPerSecond, scrollLeft: scroll.left }, duration, viewport.width);

  const rangeBarFraction = useCallback((clientX: number) => {
    const bar = rangeBarRef.current;
    if (!bar) return 0;
    const rect = bar.getBoundingClientRect();
    return rect.width > 0 ? (clientX - rect.left) / rect.width : 0;
  }, []);

  // Range bar: drag the thumb to pan, drag either handle to zoom that side,
  // click the empty bar to centre the view there, double-click to fit.
  const onRangeBarPointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const bar = event.currentTarget;
    const { pixelsPerSecond: pps, duration: clipDuration, width } = viewRef.current;
    const view: ViewRange = { pixelsPerSecond: pps, scrollLeft: timelineViewportRef.current?.scrollLeft ?? scroll.left };
    const current = viewRangeThumb(view, clipDuration, width);
    const target = event.target as HTMLElement;
    const mode: "pan" | "start" | "end" = target.classList.contains("timeline-editor__range-handle--start")
      ? "start"
      : target.classList.contains("timeline-editor__range-handle--end")
        ? "end"
        : "pan";
    let startView = view;
    if (mode === "pan" && !target.closest(".timeline-editor__range-thumb")) {
      // Clicked the empty bar: centre the visible window on the click.
      const centre = rangeBarFraction(event.clientX);
      const half = (current.end - current.start) / 2;
      startView = panViewByFraction(view, centre - half - current.start, clipDuration, width);
      applyView(startView);
    }
    rangeDragRef.current = { pointerId: event.pointerId, mode, originX: event.clientX, view: startView, thumb: viewRangeThumb(startView, clipDuration, width), range: { ...rangeRef.current } };
    bar.setPointerCapture(event.pointerId);
    event.preventDefault();
  }, [applyView, rangeBarFraction, scroll.left]);

  const onRangeBarPointerMove = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = rangeDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const bar = event.currentTarget.getBoundingClientRect();
    if (bar.width <= 0) return;
    const { width } = viewRef.current;
    const dx = (event.clientX - drag.originX) / bar.width;
    const dragDuration = drag.range.end - drag.range.start;
    const applyDrag = (view: ViewRange) => applyView({ ...view, scrollLeft: view.scrollLeft + (drag.range.start - rangeRef.current.start) * view.pixelsPerSecond });
    if (drag.mode === "pan") {
      const full = drag.thumb.end - drag.thumb.start >= 1 - 1e-6;
      applyDrag({ ...drag.view, scrollLeft: drag.view.scrollLeft + dx * dragDuration * drag.view.pixelsPerSecond * (full ? -1 : 1) });
      return;
    }
    const next: ViewRangeThumb = drag.mode === "start"
      ? { start: drag.thumb.start + dx, end: drag.thumb.end }
      : { start: drag.thumb.start, end: drag.thumb.end + dx };
    applyDrag(viewRangeFromThumb(next, dragDuration, width, drag.mode === "start" ? "end" : "start", true));
  }, [applyView, allowViewOutsideRange, keyboardPreset]);

  const onRangeBarPointerUp = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = rangeDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    rangeDragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }, []);

  const onRangeThumbKeyDown = useCallback((event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    event.stopPropagation();
    const { pixelsPerSecond: pps, duration: clipDuration, width } = viewRef.current;
    const view: ViewRange = { pixelsPerSecond: pps, scrollLeft: timelineViewportRef.current?.scrollLeft ?? scroll.left };
    const current = viewRangeThumb(view, clipDuration, width);
    const step = (current.end - current.start) * 0.1 * (event.key === "ArrowLeft" ? -1 : 1);
    applyView(panViewByFraction(view, step, clipDuration, width));
  }, [applyView, scroll.left]);

  const fitView = useCallback(() => {
    setViewExtent(null);
    pendingViewRef.current = null;
    setZoomPixelsPerSecond(null);
    pendingScrollLeftRef.current = 0;
    setScroll((current) => (current.left === 0 ? current : { ...current, left: 0 }));
  }, []);

  const onScroll = useCallback((event: React.UIEvent<HTMLDivElement>) => {
    const element = event.currentTarget;
    setScroll({ left: element.scrollLeft, top: element.scrollTop });
    if (treeViewportRef.current && Math.abs(treeViewportRef.current.scrollTop - element.scrollTop) > 1) {
      treeViewportRef.current.scrollTop = element.scrollTop;
    }
  }, []);

  const onTreeScroll = useCallback((event: React.UIEvent<HTMLDivElement>) => {
    const element = event.currentTarget;
    if (timelineViewportRef.current && Math.abs(timelineViewportRef.current.scrollTop - element.scrollTop) > 1) {
      timelineViewportRef.current.scrollTop = element.scrollTop;
    }
    setScroll((current) => ({ ...current, top: element.scrollTop }));
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !colors || viewport.width <= 0 || viewport.height <= 0) return;
    const startedAt = performance.now();
    const dpr = devicePixelRatio;
    canvas.width = Math.max(1, Math.round(viewport.width * dpr));
    canvas.height = Math.max(1, Math.round(viewport.height * dpr));
    canvas.style.width = `${viewport.width}px`;
    canvas.style.height = `${viewport.height}px`;
    // The canvas is absolutely positioned inside the scroll container, so it
    // would scroll away with the content; everything below is drawn in
    // viewport space (translate(-scroll)), so pin it back onto the visible
    // area. Without this, any horizontal scroll (zoom in, pan) left the
    // right part of the viewport blank (2026-09-03 FB: "clip cut off").
    canvas.style.transform = `translate(${scroll.left}px, ${scroll.top}px)`;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.clearRect(0, 0, viewport.width, viewport.height);
    context.save();
    context.translate(-scroll.left, -scroll.top);
    const firstRow = rowQuery.start;
    const lastRow = rowQuery.start + rows.length;
    const rowIndexById = new Map(rows.map((row, index) => [row.id, rowQuery.start + index]));
    for (let index = firstRow; index < lastRow; index += 1) {
      const row = rows[index - rowQuery.start];
      if (!row) continue;
      const y = index * rowHeight;
      context.fillStyle = row.kind === "group" ? colors["row-group"] : index % 2 === 0 ? colors["row-even"] : colors["row-odd"];
      context.fillRect(scroll.left, y, viewport.width, rowHeight);
      context.strokeStyle = colors["row-divider"];
      context.beginPath();
      context.moveTo(scroll.left, y + rowHeight - .5);
      context.lineTo(scroll.left + viewport.width, y + rowHeight - .5);
      context.stroke();
    }
    // Grid: coarse second lines when zoomed out, a line per frame ("1F
    // grid") once a frame is at least 6px wide — with second boundaries kept
    // brighter so the rhythm stays readable. Iterated by index (not by
    // accumulating a float step) so frame lines land exactly on frames.
    const transform = createViewTransform(range.start, pixelsPerSecond);
    const drawGridLine = (gridTime: number, color: string) => {
      const x = Math.round(transform.timeToX(gridTime)) + .5;
      context.strokeStyle = color;
      context.beginPath();
      context.moveTo(x, scroll.top);
      context.lineTo(x, scroll.top + viewport.height);
      context.stroke();
    };
    if (getGridLines) {
      // Start on a thinning cell so that dense lines do not flicker while scrolling.
      const cell = TIMELINE_GRID_CELL / pixelsPerSecond;
      const start = Math.max(range.start, range.start + Math.floor((visibleTimeRange.start - range.start) / cell) * cell);
      const lines = getGridLines({ start, end: visibleTimeRange.end }).filter(line => line.time >= start && line.time <= visibleTimeRange.end);
      for (const line of visibleTimelineGridLines(lines, range.start, pixelsPerSecond)) drawGridLine(line.time, line.major ? colors["grid-major"] : colors["grid-minor"]);
    } else {
      const { gridStep, frameGrid } = timelineGridSteps(pixelsPerSecond, fps);
      const firstIndex = Math.ceil(visibleTimeRange.start / gridStep);
      const lastIndex = Math.floor(Math.min(range.end, visibleTimeRange.end) / gridStep);
      for (let index = firstIndex; index <= lastIndex; index += 1) {
        const gridTime = index * gridStep;
        const onSecond = Math.abs(gridTime - Math.round(gridTime)) < gridStep * .01;
        drawGridLine(gridTime, onSecond ? colors["grid-major"] : frameGrid ? colors["grid-frame"] : colors["grid-minor"]);
      }
    }
    const sourceItems = displayItems;
    const preview = editPreview && editDrag.current?.source === dataSource && editDrag.current.revision === revision ? editPreview.next : null;
    const items = preview
      ? [...sourceItems.filter(item => item.id !== preview.id || item.kind !== preview.kind), { ...preview, selected: true }]
      : sourceItems;
    const keys = dataSource.getKeys(visibleQuery);
    const columns = dataSource.getKeyColumns?.(visibleQuery, pixelsPerSecond) ?? [];
    const clippedRows = new Set(rowIds);
    for (const item of items) {
      const rowIndex = rowIndexById.get(item.rowId);
      if (item.kind === "clip" && editing?.canEditClip(item)) continue;
      if (item.kind === "event-cue" && eventEditing?.canEdit(item)) continue;
      if (rowIndex != null && clippedRows.has(item.rowId)) drawItem(context, { ...item, selected: selection.isSelected(item, selectedItem ? item.id === selectedItem.id && item.kind === selectedItem.kind : Boolean(item.selected)) }, rowIndex, transform.timeToX, rowHeight, visibleTimeRange, colors, theme === "light", itemAppearance === "neutral", eventEditing?.showLabels);
    }
    if (columns.length > 0) {
      for (const column of columns) {
        const rowIndex = rowIndexById.get(column.rowId);
        if (rowIndex != null) drawKeyColumn(context, column, rowIndex, transform.timeToX, rowHeight, colors);
      }
    } else {
      for (const key of keys) {
        const rowIndex = rowIndexById.get(key.rowId);
        if (rowIndex != null) drawKey(context, key, rowIndex, transform.timeToX, rowHeight, colors, isKeySelected(key));
      }
    }
    context.restore();
    onPerformanceSummary?.({
      source: "timeline-canvas",
      paintMs: performance.now() - startedAt,
      rowsPainted: rows.length,
      itemsPainted: items.length,
      keysPainted: columns.length > 0 ? columns.length : keys.length,
      devicePixelRatio: dpr,
    });
  }, [colors, theme, itemAppearance, selectedItem?.id, selectedItem?.kind, selectedKeySet, editPreview, editing, eventEditing, itemSelection?.canSelect, Boolean(itemSelection), selection.highlighted, displayItems, getGridLines, dataSource, devicePixelRatio, pixelsPerSecond, range.end, range.start, revision, rowHeight, rowIds, rowQuery.start, rows, scroll.left, scroll.top, visibleQuery, viewport.height, viewport.width, onPerformanceSummary, visibleTimeRange.start, visibleTimeRange.end]);

  // Tick labels use a monospace font. Measuring a fixed sample tracks host font
  // size changes without coupling label layout to whichever ticks were rendered.
  const tickLabelWidth = Math.max(
    formatTimelineTick(visibleTimeRange.start, displayMode, fps).length,
    formatTimelineTick(visibleTimeRange.end, displayMode, fps).length,
  ) * tickCharacterWidth;
  const ticks = visibleTimelineTicks(
    range,
    scroll.left,
    viewport.width,
    pixelsPerSecond,
    timelineRulerStep(timelineGridSteps(pixelsPerSecond, fps).labelStep, pixelsPerSecond, tickLabelWidth),
  ).filter((tick) => (tick - range.start) * pixelsPerSecond >= scroll.left && (tick - range.start) * pixelsPerSecond <= scroll.left + viewport.width);
  const playbackReadout = variant === "compact"
    ? formatCompactTimelineReadout(time, playbackRange, displayMode, fps)
    : formatTimelineReadout(time, playbackRange, displayMode, fps);
  const rootClassName = ["timeline-editor", `timeline-editor--${variant}`, itemAppearance === "neutral" ? "timeline-editor--neutral-items" : "", scrubbing ? "is-scrubbing" : "", slots?.inspector ? "has-inspector" : "", className ?? ""].filter(Boolean).join(" ");

  type UntargetedPlaybackCommand =
    | { type: "play" }
    | { type: "pause" }
    | { type: "seek"; time: number }
    | { type: "setLooping"; looping: boolean }
    | { type: "setRate"; rate: number };
  const dispatchTransport = (command: UntargetedPlaybackCommand) => {
    dispatchSafely(playbackController, { ...command, target: commandTarget } as TimelinePlaybackCommand, onDiagnostic);
  };
  const playbackRate = playbackSnapshot.rate ?? 1;
  const displayLoopRange = loopDragPreview ?? loopRange;
  const loopRangeStyle = displayLoopRange ? {
    left: `${(displayLoopRange.start - range.start) * pixelsPerSecond - scroll.left}px`,
    width: `${Math.max(1, (displayLoopRange.end - displayLoopRange.start) * pixelsPerSecond)}px`,
  } : undefined;

  return (
    <TimelineTooltipContext.Provider value={slots?.tooltip}><section ref={rootRef} data-view-start={range.start} data-view-end={range.end} onKeyDownCapture={onShortcutKeyDown} onKeyDown={onViewportKeyDown} className={`${rootClassName}${sidebar ? " timeline-editor--with-sidebar" : ""}`} data-theme={theme} aria-label={labels.editor} style={{ "--timeline-row-zoom": rowZoom, ...(treeWidth === null ? {} : { "--timeline-tree-width": `min(${treeWidth}px, max(120px, calc(100% - 160px)))` }) } as CSSProperties}>
      <div ref={rowHeightProbeRef} className="timeline-editor__row-height-probe" aria-hidden="true" />
      <header className="timeline-editor__header">
        <div className="timeline-editor__toolbar">
          {showTitle && (
            <div className="timeline-editor__tabs">
              <span className="timeline-editor__tab timeline-editor__tab--active">{labels.title}</span>
            </div>
          )}
          <div className="timeline-editor__slot">{slots?.toolbarStart}</div>
          <div className="timeline-editor__transport" role="group" aria-label={labels.transport}>
            <TimelineTooltip><button type="button" className="timeline-editor__button" disabled={duration <= 0} title={shortcutTitle(labels.skipToStart, "start")} aria-label={labels.skipToStart} onClick={() => seekTo(playbackRange.start)}><SkipPreviousIcon /></button></TimelineTooltip>
            <TimelineTooltip><button type="button" className="timeline-editor__button" disabled={duration <= 0} title={shortcutTitle(labels.previousFrame, "previous")} aria-label={labels.previousFrame} onClick={() => stepFrame(-1)}><NavigateBeforeIcon /></button></TimelineTooltip>
            <TimelineTooltip><button
              type="button"
              className={`timeline-editor__button timeline-editor__button--play-toggle${playbackSnapshot.playing ? " is-playing" : ""}`}
              disabled={!canTransport}
              title={shortcutTitle(labels.playPause, "toggle")}
              aria-label={playbackSnapshot.playing ? labels.pause : labels.play}
              onClick={() => dispatchTransport(playbackSnapshot.playing ? { type: "pause" } : { type: "play" })}
            >
              {playbackSnapshot.playing ? slots?.pauseIcon ?? <PauseIcon /> : slots?.playIcon ?? <PlayIcon />}
            </button></TimelineTooltip>
            <TimelineTooltip><button type="button" className="timeline-editor__button" disabled={duration <= 0} title={shortcutTitle(labels.nextFrame, "next")} aria-label={labels.nextFrame} onClick={() => stepFrame(1)}><NavigateNextIcon /></button></TimelineTooltip>
            <TimelineTooltip><button type="button" className="timeline-editor__button" disabled={duration <= 0} title={shortcutTitle(labels.skipToEnd, "end")} aria-label={labels.skipToEnd} onClick={() => seekTo(playbackRange.end)}><SkipNextIcon /></button></TimelineTooltip>
            <TimelineTooltip><button type="button" className={`timeline-editor__button${playbackSnapshot.looping ? " is-active" : ""}`} disabled={!canTransport} title={shortcutTitle(labels.toggleLoop, "loop")} aria-label={labels.loop} onClick={() => dispatchTransport({ type: "setLooping", looping: !playbackSnapshot.looping })}>{slots?.loopIcon ?? <RepeatIcon />}</button></TimelineTooltip>
            <TimelineTooltip><button type="button" className={`timeline-editor__button${snap ? " is-active" : ""}`} aria-label={labels.snap} aria-pressed={snap} title={`${labels.snap}: ${snap ? labels.snapOn : labels.snapOff} · ${keyboardPreset === "unity" ? labels.snapBypassHintUnity : labels.snapBypassHint}`} onClick={() => setSnap(!snap)}><SnapIcon /></button></TimelineTooltip>
            <EditableNumber value={playbackRate} display={formatTimelineRate(playbackRate)}
              label={labels.playbackRate} title={labels.enterPlaybackRate} disabled={!canTransport}
              className={`timeline-editor__button timeline-editor__button--rate${playbackRate !== 1 ? " is-active" : ""}`}
              inputClassName="timeline-editor__rate-input" isValid={rate => rate > 0}
              onCommit={rate => dispatchTransport({ type: "setRate", rate })} />
          </div>
          <EditableNumber buttonRef={readoutRef} value={displayMode === "frames" ? Math.round(time * fps) : time}
            getValue={() => displayMode === "frames" ? Math.round(readPlayheadTime() * fps) : readPlayheadTime()}
            display={playbackReadout} label={labels.currentTime} inputLabel={displayMode === "frames" ? labels.currentFrame : labels.currentSeconds}
            title={labels.enterCurrentTime} className="timeline-editor__readout"
            inputClassName="timeline-editor__readout timeline-editor__time-input"
            disabled={Boolean(playbackController && !playbackSnapshot.available)}
            step={displayMode === "frames" ? 1 : 1 / fps} commitOnBlur={false}
            onCommit={value => seekTo(displayMode === "frames" ? value / fps : value)} />
          <div className="timeline-editor__slot timeline-editor__slot--end">
          <details ref={settingsRef} className="timeline-editor__settings" onKeyDown={event => {
            event.stopPropagation();
            if (event.key === "Escape") { event.currentTarget.open = false; event.currentTarget.querySelector("summary")?.focus(); }
          }}>
            <TimelineTooltip><summary className="timeline-editor__button" aria-label={labels.settings} title={labels.settings}><SettingsIcon /></summary></TimelineTooltip>
            <div className="timeline-editor__settings-panel" style={{ maxHeight: viewport.height }}>
              <span className="timeline-editor__settings-heading">{labels.settingsControls}</span>
              <label className="timeline-editor__settings-field">{labels.operationPreset}
                <select className="timeline-editor__settings-control" aria-label={labels.operationPreset} value={keyboardPreset} onChange={event => setKeyboardPreset(normalizeKeyboardPreset(event.target.value))}>
                  {(Object.keys(keyboardPresets) as TimelineKeyboardPreset[]).map(preset => <option key={preset} value={preset}>{labels.operationPresetName(preset)}</option>)}
                </select>
              </label>
              <label className="timeline-editor__settings-field">{labels.autoScroll}
                <input className="timeline-editor__settings-control" type="checkbox" aria-label={labels.autoScroll} checked={autoScroll} onChange={event => setAutoScroll(event.target.checked)} />
              </label>
              <span className="timeline-editor__settings-heading">{labels.settingsDisplay}</span>
              <label className="timeline-editor__settings-field">{labels.timeDisplay}
                <select className="timeline-editor__settings-control" aria-label={labels.timeDisplay} value={displayMode} onChange={event => setDisplayMode(event.target.value as "frames" | "seconds")}>
                  <option value="frames">{labels.frames}</option><option value="seconds">{labels.seconds}</option>
                </select>
              </label>
              <label className="timeline-editor__settings-field">{labels.frameRate}
                {frameRateOptions ? (
                  <select
                    className="timeline-editor__fps timeline-editor__fps-select"
                    aria-label={labels.frameRate}
                    value={frameRateValue ?? String(fps)}
                    onChange={(event) => onFrameRateChange?.(event.target.value)}
                  >
                    {frameRateOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                ) : onFrameRateChange ? (
                  <input className="timeline-editor__settings-control" key={fps} type="number" aria-label={labels.frameRate} defaultValue={fps} step="any"
                    onBlur={event => {
                      const value = Number(event.currentTarget.value);
                      if (event.currentTarget.value.trim() && Number.isFinite(value) && value > 0 && value !== fps) onFrameRateChange(String(value));
                      event.currentTarget.value = String(fps);
                    }}
                    onKeyDown={event => {
                      event.stopPropagation();
                      if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); }
                      if (event.key === "Escape") { event.preventDefault(); event.currentTarget.value = String(fps); event.currentTarget.blur(); }
                    }} />
                ) : (
                  <span className="timeline-editor__fps">{labels.framesPerSecond(fps)}</span>
                )}
              </label>
              <span className="timeline-editor__settings-heading">{labels.settingsPlayback}</span>
              {(["start", "end"] as const).map(edge => {
                const displayed = displayMode === "frames" ? Math.round(playbackRange[edge] * fps) : playbackRange[edge];
                return <label className="timeline-editor__settings-field" key={edge}> {edge === "start" ? labels.rangeStart : labels.rangeEnd} ({displayMode === "frames" ? "f" : "s"})
                  <input className="timeline-editor__settings-control" key={`${displayed}:${displayMode}:${fps}`} type="number" aria-label={edge === "start" ? labels.playbackStartTime : labels.playbackEndTime}
                    defaultValue={displayed} step={displayMode === "frames" ? 1 : 1 / fps}
                    disabled={!canTransport || !onChangePlaybackRange}
                    onBlur={event => { event.currentTarget.value = String(displayed); }}
                    onKeyDown={event => {
                      event.stopPropagation();
                      if (event.key === "Escape") { event.preventDefault(); event.currentTarget.value = String(displayed); event.currentTarget.blur(); }
                      if (event.key === "Enter") {
                        event.preventDefault();
                        const raw = event.currentTarget.value;
                        const value = Number(raw);
                        const seconds = displayMode === "frames" ? Math.round(value) / fps : Math.round(value * fps) / fps;
                        if (raw.trim() && Number.isFinite(seconds)) {
                          const next = edge === "start"
                            ? { start: Math.min(seconds, playbackRange.end - 1 / fps), end: playbackRange.end }
                            : { start: playbackRange.start, end: Math.max(seconds, playbackRange.start + 1 / fps) };
                          if (next[edge] !== playbackRange[edge]) onChangePlaybackRange?.(next);
                          event.currentTarget.blur();
                        }
                      }
                    }} />
                </label>;
              })}
              <label className="timeline-editor__settings-field">{labels.speed}
                <EditableNumber value={playbackRate} label={labels.playbackSpeed} inputClassName="timeline-editor__rate-input" disabled={!canTransport} isValid={rate => rate > 0} onCommit={rate => dispatchTransport({ type: "setRate", rate })} />
              </label>
              {slots?.settings}
            </div>
          </details>
            {slots?.toolbarEnd}
            {sidebar && <TimelineTooltip><button type="button" className="timeline-editor__button timeline-editor__sidebar-toggle" aria-label={labels.toggleSidebar(sidebar.title)} title={labels.toggleSidebar(sidebar.title)} aria-controls={sidebarId} aria-expanded={sidebarOpen} onClick={() => setSidebarOpen(open => !open)}>{sidebar.title}</button></TimelineTooltip>}
          </div>
        </div>
      </header>
      <div className="timeline-editor__body">
        <TrackDivider label={labels.trackPanelWidth} onResize={setTreeWidth} />
        <TimelineTooltip><div className="timeline-editor__tree-heading" title={onMoveRow ? labels.ungroupDropHint : undefined}
          onDragOver={event => { if (onMoveRow && event.dataTransfer.types.includes("application/x-timeline-row")) event.preventDefault(); }}
          onDrop={event => { const id = event.dataTransfer.getData("application/x-timeline-row"); if (onMoveRow && id) { event.preventDefault(); onMoveRow(id as TimelineRow["id"], null); } }}><span>{labels.tracks}</span><div className="timeline-editor__slot">{slots?.tracksHeaderEnd}</div></div></TimelineTooltip>
        <div className="timeline-editor__tree-viewport" ref={treeViewportRef} onScroll={onTreeScroll}
          onClick={onSelectRow && (event => { if (!(event.target as Element).closest(".timeline-editor__row")) onSelectRow(null, { additive: false }); })}>
          <div className="timeline-editor__tree-content" style={{ height: totalHeight }}>
            {rows.map((row, index) => {
              const target = rowTargets.get(row.id);
              const selected = selectedRowSet ? selectedRowSet.has(row.id) : Boolean(target && timelinePlaybackTargetEquals(target, selectedTarget));
              // A playback target still routes transport commands when the host owns the highlight.
              const onSelect = target || onSelectRow ? (event: TimelineSelectionEvent) => { if (target) setSelectedTarget(target); onSelectRow?.(row.id, event); } : undefined;
              return <TimelineRowView key={row.id} row={row} index={rowQuery.start + index} target={target} selected={selected} hostSelection={Boolean(selectedRowSet)} onSelect={onSelect} labels={labels} rowHeight={rowHeight} icon={slots?.rowIcon?.(row)} expandedIcon={slots?.expandedIcon} collapsedIcon={slots?.collapsedIcon} actions={slots?.rowActions?.(row) ?? (renderRowActions && <span className="timeline-editor__track-actions">{renderRowActions(row)}</span>)} onRename={onRenameRow} onMove={onMoveRow} onReorder={onReorderRow} onToggle={onToggleRow} />;
            })}
            {rowCount === 0 && <div className="timeline-editor__empty">{slots?.emptyState ?? labels.empty}</div>}
          </div>
        </div>
        {/*
          Ruler and track viewport share one positioning context so the
          playhead and loop-range band can be drawn as single elements that
          span both — the playhead extends up through the ruler, and the
          loop band highlights the same horizontal span in both rows.
        */}
        <div className="timeline-editor__ruler-and-tracks" {...panHandlers}>
          <div
            className="timeline-editor__ruler"
            ref={rulerRef}
            aria-label={labels.seekTimeline}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={(event) => finishScrub(event, false)}
            onPointerCancel={(event) => finishScrub(event, true)}
          >
            {canTransport && onChangePlaybackRange && <PlaybackRangeHandles labels={labels} snap={snap} range={playbackRangePreview ?? playbackRange} viewStart={range.start} scale={pixelsPerSecond} scrollLeft={scroll.left} width={viewport.width} fps={fps} displayMode={displayMode} onPreview={setPlaybackRangePreview} onChange={onChangePlaybackRange} />}
            <span ref={tickWidthProbeRef} className="timeline-editor__tick timeline-editor__tick--measure" aria-hidden="true">00000000</span>
            {ticks.map((tick) => <span className="timeline-editor__tick" key={tick} style={{ left: `${Math.max(tickLabelWidth / 2, Math.min(viewport.width - tickLabelWidth / 2, ((tick - range.start) * pixelsPerSecond) - scroll.left))}px` }}>{formatTimelineTick(tick, displayMode, fps)}</span>)}
            {canTransport && playbackSnapshot.looping && <TimelineTooltip><div
              className="timeline-editor__loop-lane"
              aria-label={labels.loopRange}
              title={labels.loopRangeHint}
              onPointerDown={onLoopLanePointerDown}
              onPointerMove={onLoopLanePointerMove}
              onPointerUp={finishLoopDrag}
              onPointerCancel={finishLoopDrag}
              onDoubleClick={clearLoopRange}
            /></TimelineTooltip>}
          </div>
          <div
            className="timeline-editor__viewport"
            ref={timelineViewportRef}
            tabIndex={0}
            role="application"
            aria-label={labels.timelineScrubber}
            onDoubleClick={event => { const item = hitItem(event.clientX, event.clientY); if (item && sidebar) { itemEditing?.onSelect?.(item); setSidebarOpen(true); } }}
            onLostPointerCapture={event => { if (editDrag.current) finishScrub(event, true); }}
            onScroll={onScroll}
            {...clipEditing.handlers}
            {...selection.handlers}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={(event) => finishScrub(event, false)}
            onPointerCancel={(event) => finishScrub(event, true)}
            onPointerLeave={(event) => { if (pointerIdRef.current === event.pointerId && !event.currentTarget.hasPointerCapture(event.pointerId)) finishScrub(event, true); }}
          >
            <div className="timeline-editor__content" style={{ width: totalWidth, height: totalHeight }} />
            <canvas className="timeline-editor__canvas" ref={canvasRef} />
            {editableClips.map(clip => clip.kind === "clip" ? clipEditing.renderClip(clip, rowQuery.start + rows.findIndex(row => row.id === clip.rowId)) : null)}
            {eventEditing && displayItems.map(item => item.kind === "event-cue" && eventEditing.canEdit(item) ? <EventCue key={item.id} neutral={itemAppearance === "neutral"} labels={labels} cue={item} editing={eventEditing} rowIndex={rowQuery.start + rows.findIndex(row => row.id === item.rowId)} rowHeight={rowHeight} scale={pixelsPerSecond} range={range} fps={fps} snap={snap} displayMode={displayMode}
              selected={selection.isSelected(item, eventEditing.selectedId === item.id)} snapTime={snapTime} session={editSession} /> : null)}
            {clipEditing.indicator}
            {selection.marquee}
            {canTransport && [(playbackRangePreview ?? playbackRange).start, (playbackRangePreview ?? playbackRange).end].map((boundary, index) => <TimelineTooltip key={index}><div className={`timeline-editor__playback-boundary timeline-editor__playback-boundary--${index === 0 ? "start" : "end"}`} title={index === 0 ? labels.playbackStart : labels.playbackEnd} style={{ left: (boundary - range.start) * pixelsPerSecond, height: Math.max(totalHeight, viewport.height) }} /></TimelineTooltip>)}
            <div className="timeline-editor__range-action">{slots?.diagnosticAction}</div>
          </div>
          {canTransport && playbackSnapshot.looping && loopRangeStyle && (
            <div className="timeline-editor__loop-region" style={loopRangeStyle}>
              {!loopDragPreview && (
                <TimelineTooltip><button type="button" className="timeline-editor__loop-clear" title={labels.clearLoopRange} aria-label={labels.clearLoopRange} onClick={clearLoopRange}>×</button></TimelineTooltip>
              )}
            </div>
          )}
          <div className="timeline-editor__playhead" ref={playheadRef} />
        </div>
        {/*
          View range bar (UE Sequencer style): the whole clip is the bar,
          the thumb is what the track viewport currently shows. Replaces
          both the zoom slider and the viewport's native horizontal
          scrollbar — drag the thumb to pan, drag a handle to zoom that
          side, click the bar to centre the view, double-click to fit.
        */}
        <div className="timeline-editor__range-corner" aria-hidden="true" />
        <TimelineTooltip><div
          className="timeline-editor__range-bar"
          ref={rangeBarRef}
          title={labels.viewRangeHint}
          onPointerDown={onRangeBarPointerDown}
          onPointerMove={onRangeBarPointerMove}
          onPointerUp={onRangeBarPointerUp}
          onPointerCancel={onRangeBarPointerUp}
          onDoubleClick={fitView}
        >
          <div
            className="timeline-editor__range-thumb"
            role="scrollbar"
            aria-label={labels.viewRange}
            aria-orientation="horizontal"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(thumb.start * 100)}
            tabIndex={0}
            style={{ left: `${thumb.start * 100}%`, width: `${Math.max(0, thumb.end - thumb.start) * 100}%` }}
            onKeyDown={onRangeThumbKeyDown}
          >
            <span className="timeline-editor__range-handle timeline-editor__range-handle--start" />
            <span className="timeline-editor__range-handle timeline-editor__range-handle--end" />
          </div>
        </div></TimelineTooltip>
      </div>
      {slots?.inspector && <div className="timeline-editor__inspector">{slots.inspector}</div>}
      {sidebar && <aside id={sidebarId} hidden={!sidebarOpen} className="timeline-editor__sidebar" aria-label={sidebar.title} style={sidebarWidth === undefined ? undefined : { width: `min(${sidebarWidth}px, 100%)` }}>
        <div className="timeline-editor__sidebar-resizer" role="separator" aria-label={labels.resizeSidebar(sidebar.title)} aria-orientation="vertical" tabIndex={0}
          onPointerDown={event => {
            if (event.button !== 0) return;
            event.preventDefault();
            sidebarResize.current = { pointer: event.pointerId, x: event.clientX, width: event.currentTarget.parentElement!.getBoundingClientRect().width };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={event => {
            const drag = sidebarResize.current;
            if (drag?.pointer === event.pointerId) resizeSidebar(event.currentTarget, drag.width + drag.x - event.clientX);
          }}
          onPointerUp={event => {
            sidebarResize.current = null;
            if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
          }}
          onPointerCancel={() => { const drag = sidebarResize.current; if (drag) setSidebarWidth(drag.width); sidebarResize.current = null; }}
          onLostPointerCapture={() => { sidebarResize.current = null; }}
          onKeyDown={event => {
            if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
            event.preventDefault();
            resizeSidebar(event.currentTarget, event.currentTarget.parentElement!.getBoundingClientRect().width + (event.key === "ArrowLeft" ? 16 : -16));
          }} />
        <div className="timeline-editor__sidebar-heading"><h2 className="timeline-editor__sidebar-title">{sidebar.title}</h2><TimelineTooltip><button type="button" className="timeline-editor__button" aria-label={labels.closeSidebar(sidebar.title)} title={labels.closeSidebar(sidebar.title)} onClick={() => setSidebarOpen(false)}>×</button></TimelineTooltip></div>
        <div className="timeline-editor__sidebar-content">{sidebar.content}</div>
      </aside>}
    </section></TimelineTooltipContext.Provider>
  );
}

function TimelineRowView({
  row,
  index,
  target,
  selected,
  hostSelection,
  onSelect,
  labels,
  rowHeight,
  actions,
  icon,
  expandedIcon,
  collapsedIcon,
  onMove,
  onReorder,
  onToggle,
  onRename,
}: {
  row: TimelineRow;
  index: number;
  target?: TimelinePlaybackTarget;
  selected: boolean;
  /** The highlight comes from `selectedRowIds` rather than the playback target. */
  hostSelection: boolean;
  onSelect?: (event: TimelineSelectionEvent) => void;
  labels: TimelineEditorLabels;
  rowHeight: number;
  actions?: ReactNode;
  icon?: ReactNode;
  expandedIcon?: ReactNode;
  collapsedIcon?: ReactNode;
  onReorder?: TimelineEditorProps["onReorderRow"];
  onMove?: (rowId: TimelineRow["id"], parentId: TimelineRow["id"] | null) => void;
  onToggle?: (rowId: TimelineRow["id"]) => void;
  onRename?: (rowId: TimelineRow["id"], label: string) => void;
}): ReactElement {
  const [dropPosition, setDropPosition] = useState<"before" | "after" | "inside" | null>(null);
  const placement = (event: React.DragEvent<HTMLDivElement>) => {
    if (!event.dataTransfer.types.includes("application/x-timeline-row") || row.locked) return null;
    const rect = event.currentTarget.getBoundingClientRect();
    const fraction = (event.clientY - rect.top) / rect.height;
    if (row.kind === "group" && onMove && (!onReorder || (fraction > 0.25 && fraction < 0.75))) return "inside";
    return onReorder ? (fraction < 0.5 ? "before" : "after") : null;
  };
  const name = target ? labels.selectTarget(row.label) : labels.selectRow(row.label);
  const targetProps = onSelect ? {
    role: "button" as const,
    tabIndex: 0,
    "aria-pressed": selected,
    "aria-label": name,
    title: name,
    onClick: (event: React.MouseEvent<HTMLElement>) => onSelect(selectionEvent(event)),
    onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        onSelect(selectionEvent(event));
      }
    },
  } : {};
  return (
    <TimelineTooltip><div className={`timeline-editor__row timeline-editor__row--${row.kind}${target ? " timeline-editor__row--target" : ""}${onSelect && !target ? " timeline-editor__row--selectable" : ""}${selected ? hostSelection ? " is-selected" : " is-target-selected" : ""}${row.muted ? " is-muted" : ""}${dropPosition === "inside" ? " is-drop-target" : ""}`}
      data-row-id={row.id} data-depth={row.depth} data-drop-position={dropPosition ?? undefined} draggable={Boolean((onMove || onReorder) && !row.locked)}
      onDragStart={event => { if ((event.target as HTMLElement).closest("input, button, .timeline-editor__row-actions")) { event.preventDefault(); return; } event.dataTransfer.setData("application/x-timeline-row", row.id); event.dataTransfer.effectAllowed = "move"; }}
      onDragOver={event => { const position = placement(event); setDropPosition(position); if (position) { event.preventDefault(); event.dataTransfer.dropEffect = "move"; } }}
      onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropPosition(null); }}
      onDragEnd={() => setDropPosition(null)}
      onDrop={event => {
        setDropPosition(null);
        const id = event.dataTransfer.getData("application/x-timeline-row") as TimelineRow["id"];
        const position = placement(event);
        if (!id || id === row.id || !position) return;
        event.preventDefault(); event.stopPropagation();
        if (position === "inside") onMove?.(id, row.id);
        else onReorder?.(id, row.id, position);
      }}
      style={{ transform: `translateY(${index * rowHeight}px)`, ...(row.color ? { "--timeline-track-color": row.color } : {}) } as CSSProperties} {...(actions || onRename ? {} : targetProps)}>
      <span className="timeline-editor__row-color" />
      <span aria-hidden="true" style={{ flex: `0 0 calc(var(--timeline-row-indent, 16px) * ${Math.max(0, row.depth)})` }} />
      {row.kind === "group" && (onToggle ? <TimelineTooltip><button type="button" className="timeline-editor__row-disclosure" title={row.expanded === false ? labels.expandGroup : labels.collapseGroup} aria-label={row.expanded === false ? labels.expandRow(row.label) : labels.collapseRow(row.label)} aria-expanded={row.expanded !== false} onClick={event => { event.stopPropagation(); onToggle(row.id); }}>{row.expanded === false ? collapsedIcon ?? "▸" : expandedIcon ?? "▾"}</button></TimelineTooltip> : <span className="timeline-editor__row-disclosure">{expandedIcon ?? "▾"}</span>)}
      {icon && <span className="timeline-editor__row-icon">{icon}</span>}
      <RowLabel row={row} labels={labels} targetProps={actions || onRename ? targetProps : {}} onRename={onRename} style={{ paddingLeft: 0 }} />
      {actions && <span className="timeline-editor__row-actions" onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>{actions}</span>}
      {row.bindingId && <span className="timeline-editor__row-binding">{String(row.bindingId).replace(/^binding-/, "")}</span>}
      {row.muted && <span className="timeline-editor__row-state">{labels.muted}</span>}
      {row.locked && <span className="timeline-editor__row-state">{labels.locked}</span>}
    </div></TimelineTooltip>
  );
}

export type { TimelineDataSource, TimelinePlaybackController, TimelinePlaybackSnapshot };
