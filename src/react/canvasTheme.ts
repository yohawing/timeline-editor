import { useLayoutEffect, useState, type RefObject } from "react";

const tokens = ["row-divider", "row-group", "row-even", "row-odd", "grid-major", "grid-frame", "grid-minor", "selection", "clip-bg", "clip-border", "clip-text", "clip-loop-line", "cue-label", "key", "key-selected", "key-border", "key-column", "waveform", "clip-text-dark", "marker"] as const;
/** `font` and `clipFontSize` (px) come from `--timeline-font` and `--timeline-clip-font-size`, shared with the DOM. */
export type CanvasColors = Record<typeof tokens[number], string> & { font: string; clipFontSize: number };
const DEFAULT_CANVAS_FONT = "Inter, Segoe UI, sans-serif";

/** CSS owns the palette. Observe theme inputs, not animated Canvas/clip descendants. */
export function useCanvasTheme(root: RefObject<HTMLElement | null>): CanvasColors | null {
  const [colors, setColors] = useState<CanvasColors | null>(null);
  useLayoutEffect(() => {
    const element = root.current;
    const view = element?.ownerDocument.defaultView;
    if (!element || !view) return;
    const read = () => {
      const style = view.getComputedStyle(element);
      const legacyNames: Partial<Record<typeof tokens[number], string>> = { "row-group": "group", "cue-label": "label", "key-column": "column" };
      const next = Object.fromEntries(tokens.map(token => [token,
        style.getPropertyValue(`--timeline-canvas-${legacyNames[token] ?? token}`).trim() ||
        style.getPropertyValue(`--timeline-${token}`).trim() || style.color])) as unknown as CanvasColors;
      next.font = style.getPropertyValue("--timeline-font").trim() || DEFAULT_CANVAS_FONT;
      // Registered as a <length>, so the computed value is already in px.
      const clipFontSize = parseFloat(style.getPropertyValue("--timeline-clip-font-size"));
      next.clipFontSize = clipFontSize > 0 ? clipFontSize : 10;
      setColors(previous => previous && previous.font === next.font && previous.clipFontSize === next.clipFontSize && tokens.every(token => previous[token] === next[token]) ? previous : next);
    };
    let frame: number | null = null;
    const schedule = () => { if (frame === null) frame = view.requestAnimationFrame(() => { frame = null; read(); }); };
    const observer = new view.MutationObserver(schedule);
    const ancestors = new Set<HTMLElement>();
    const onTransitionEnd = (event: Event) => { if (ancestors.has(event.target as HTMLElement)) schedule(); };
    for (let ancestor: HTMLElement | null = element; ancestor; ancestor = ancestor.parentElement) {
      ancestors.add(ancestor);
      observer.observe(ancestor, { attributes: true });
    }
    element.ownerDocument.addEventListener("transitionend", onTransitionEnd, true);
    observer.observe(element.ownerDocument.head, { childList: true, subtree: true, characterData: true, attributes: true });
    const media = ["(prefers-color-scheme: dark)", "(forced-colors: active)"].map(query => view.matchMedia?.(query)).filter((query): query is MediaQueryList => Boolean(query));
    media.forEach(query => query.addEventListener("change", schedule));
    element.ownerDocument.head.addEventListener("load", schedule, true);
    view.addEventListener("resize", schedule);
    read();
    return () => {
      observer.disconnect();
      if (frame !== null) view.cancelAnimationFrame(frame);
      media.forEach(query => query.removeEventListener("change", schedule));
      element.ownerDocument.head.removeEventListener("load", schedule, true);
      view.removeEventListener("resize", schedule);
      element.ownerDocument.removeEventListener("transitionend", onTransitionEnd, true);
    };
  }, [root]);
  return colors;
}
