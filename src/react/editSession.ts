import { useEffect, useRef, useState } from "react";
import type { TimelineItemEdit } from "../core/editing";
import type { TimelineScrubEvent } from "./TimelineEditor";

/** One pointer edit at a time, whichever editing path runs it. */
export interface EditSession {
  /** `element` holds the pointer; the edit ends if it leaves the document. */
  begin(element: Element): void;
  /** Report the current proposal; repeated and initial values are ignored. `lead` is the dragged item's edit. */
  report(edits: readonly TimelineItemEdit[], lead?: TimelineItemEdit): void;
  /** Report a keyboard edit, after its commit callback. */
  nudge(edit: TimelineItemEdit): void;
  /** End the edit, after its commit callback or on cancel. */
  finish(): void;
  isActive(): boolean;
}

type PreviewCallback = (edits: readonly TimelineItemEdit[] | null) => void;

const signature = (edits: readonly TimelineItemEdit[], key: "item" | "next") => JSON.stringify(edits.map(edit => {
  const item = edit[key];
  return [item.kind, item.id, item.rowId, ...(item.kind === "clip" ? [item.range.start, item.range.end] : [item.time])];
}));

/** The time an edit moves: the item's start, or its end while that edge is resized. */
const editedTime = (item: TimelineItemEdit["item"], mode: TimelineItemEdit["mode"]) =>
  item.kind !== "clip" ? item.time : mode === "resize-end" ? item.range.end : item.range.start;

export function useEditSession(onEditPreview: PreviewCallback | undefined, onScrub: (event: TimelineScrubEvent) => void): EditSession {
  const callback = useRef(onEditPreview);
  const scrub = useRef(onScrub);
  useEffect(() => { callback.current = onEditPreview; scrub.current = onScrub; });
  return useState<EditSession>(() => {
    let element: Element | null = null;
    let reported: string | null = null;
    let scrubbed: number | null = null;
    const nudge = ({ item, mode, next }: TimelineItemEdit) => {
      const time = editedTime(next, mode);
      if (time === (scrubbed ?? editedTime(item, mode))) return;
      scrub.current({ time, item, mode });
    };
    return {
      begin(next) { element = next; reported = null; scrubbed = null; },
      nudge,
      report(edits, lead = edits[0]) {
        const value = signature(edits, "next");
        if (value === (reported ?? signature(edits, "item"))) return;
        reported = value;
        callback.current?.(edits);
        if (!lead) return;
        nudge(lead);
        scrubbed = editedTime(lead.next, lead.mode);
      },
      finish() {
        const wasReported = reported !== null;
        element = null;
        reported = null;
        scrubbed = null;
        if (wasReported) callback.current?.(null);
      },
      isActive: () => element !== null && element.isConnected,
    };
  })[0];
}
