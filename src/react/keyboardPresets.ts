/** Transport and navigation presets. The saved keyboardPreset field is retained for compatibility. */
export type TimelineKeyboardPreset = "default" | "ue" | "unity" | "maya";
type Action = "toggle" | "play" | "pause" | "start" | "end" | "previous" | "next" | "loop" | "fit" | "zoomIn" | "zoomOut" | "autoScroll";
export const keyboardPresets: Record<TimelineKeyboardPreset, { label: string; keys: Partial<Record<Action, string>> }> = {
  default: { label: "Default", keys: { toggle: "Space", play: "Down", pause: "K", start: "Up", end: "Ctrl+Up", previous: "Left", next: "Right", fit: "Home", autoScroll: "Shift+S" } },
  ue: { label: "UE", keys: { toggle: "Space", play: "Down", pause: "K", start: "Up", end: "Ctrl+Up", previous: "Left", next: "Right", fit: "Home", zoomIn: "-", zoomOut: "=", autoScroll: "Shift+S" } },
  unity: { label: "Unity", keys: { toggle: "Space", previous: ",", next: ".", fit: "A", zoomIn: "=", zoomOut: "-" } },
  maya: { label: "Maya", keys: { toggle: "Alt+V", start: "Alt+Shift+V", previous: "Alt+,", next: "Alt+.", fit: "Home" } },
};
export function normalizeKeyboardPreset(value: unknown): TimelineKeyboardPreset {
  return value === "ue" || value === "unity" || value === "maya" ? value : "default";
}
type KeyInput = { key: string; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean };
function keyboardChord(event: KeyInput): string {
  const key = event.key === " " ? "Space" : event.key.replace(/^Arrow/, "");
  return `${event.ctrlKey ? "Ctrl+" : ""}${event.altKey ? "Alt+" : ""}${event.shiftKey ? "Shift+" : ""}${key}`.toLowerCase();
}
/** Compare a host binding such as "Ctrl+S"; the order of its modifiers does not matter. */
export function matchesKeyboardBinding(binding: string, event: KeyInput): boolean {
  if (event.metaKey) return false;
  let key = binding.toLowerCase();
  const modifiers = new Set<string>();
  for (let match = /^(ctrl|alt|shift)\+(?=.)/.exec(key); match; match = /^(ctrl|alt|shift)\+(?=.)/.exec(key)) {
    modifiers.add(match[1]);
    key = key.slice(match[0].length);
  }
  return `${["ctrl", "alt", "shift"].filter(name => modifiers.has(name)).map(name => `${name}+`).join("")}${key}` === keyboardChord(event);
}
export function keyboardAction(preset: TimelineKeyboardPreset, event: KeyInput): Action | undefined {
  if (event.metaKey) return;
  const chord = keyboardChord(event);
  return (Object.entries(keyboardPresets[preset].keys) as [Action, string][]).find(([, binding]) => binding.toLowerCase() === chord)?.[0];
}

type Modifiers = { ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean };
export function wheelAction(preset: TimelineKeyboardPreset, event: Modifiers & { deltaX: number; deltaY: number }, mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)): "time-zoom" | "row-zoom" | "pan-x" | "pan-y" | undefined {
  const command = mac ? event.metaKey : event.ctrlKey;
  if (event.altKey) return;
  if (preset === "ue") {
    if (event.ctrlKey && !event.metaKey && !event.shiftKey) return "time-zoom";
    if (event.ctrlKey || event.metaKey) return;
    return event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY) ? "pan-x" : "pan-y";
  }
  if (preset === "default" && event.ctrlKey && !event.metaKey) return "row-zoom";
  if (preset === "unity" && command) return "row-zoom";
  if (event.ctrlKey || event.metaKey) return;
  // Horizontal trackpad / Shift scrolling are common library extensions.
  if (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return "pan-x";
  return "time-zoom";
}
export function pointerNavigation(preset: TimelineKeyboardPreset, event: Modifiers & { button: number }): "pan" | "zoom" | undefined {
  if (preset === "default") return event.button === 1 ? "pan" : undefined;
  if (event.ctrlKey || event.metaKey) return;
  if (preset === "ue") {
    if (event.button !== 2) return;
    if (event.altKey && event.shiftKey) return "zoom";
    if (!event.altKey && !event.shiftKey) return "pan";
    return;
  }
  if (event.shiftKey) return;
  if (preset === "maya") {
    if (event.altKey && event.button === 1) return "pan";
    if (event.altKey && event.button === 2) return "zoom";
  }
  if (preset === "unity" && (event.button === 1 || (event.button === 0 && event.altKey))) return "pan";
}
