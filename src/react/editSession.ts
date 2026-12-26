import { useEffect, useRef, useState } from "react";
import type { TimelineItemEdit } from "../core/editing";

/** One pointer edit at a time, whichever editing path runs it. */
export interface EditSession {
  /** `element` holds the pointer; the edit ends if it leaves the document. */
  begin(element: Element): void;
  /** Report the current proposal; repeated and initial values are ignored. */
  report(edits: readonly TimelineItemEdit[]): void;
  /** End the edit, after its commit callback or on cancel. */
  finish(): void;
  isActive(): boolean;
}

type PreviewCallback = (edits: readonly TimelineItemEdit[] | null) => void;

const signature = (edits: readonly TimelineItemEdit[], key: "item" | "next") => JSON.stringify(edits.map(edit => {
  const item = edit[key];
  return [item.kind, item.id, item.rowId, ...(item.kind === "clip" ? [item.range.start, item.range.end] : [item.time])];
}));

export function useEditSession(onEditPreview: PreviewCallback | undefined): EditSession {
  const callback = useRef(onEditPreview);
  useEffect(() => { callback.current = onEditPreview; });
  return useState<EditSession>(() => {
    let element: Element | null = null;
    let reported: string | null = null;
    return {
      begin(next) { element = next; reported = null; },
      report(edits) {
        const value = signature(edits, "next");
        if (value === (reported ?? signature(edits, "item"))) return;
        reported = value;
        callback.current?.(edits);
      },
      finish() {
        const wasReported = reported !== null;
        element = null;
        reported = null;
        if (wasReported) callback.current?.(null);
      },
      isActive: () => element !== null && element.isConnected,
    };
  })[0];
}
