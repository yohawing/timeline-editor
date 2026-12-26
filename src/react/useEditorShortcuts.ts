import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from "react";
import { matchesKeyboardBinding } from "./keyboardPresets";

/** A host key binding. `key` uses the preset format, for example `"Ctrl+S"` or `"["`. */
export interface TimelineShortcut {
  key: string;
  run(event: KeyboardEvent): void;
}

const NAVIGATION_KEYS = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"]);
const TEXT_INPUT = "input:not([type=button]):not([type=checkbox]):not([type=color]):not([type=file]):not([type=image]):not([type=radio]):not([type=range]):not([type=reset]):not([type=submit]), textarea, select, [contenteditable]:not([contenteditable=false]), [role=textbox], [role=searchbox], [role=combobox], [role=spinbutton]";
const PRESSABLE = "button, [role=button], summary, a[href], input, [role=checkbox], [role=radio], [role=switch], [role=tab], [role=menuitem], [role=option]";

/** Whether the focused control leaves this key to host shortcuts. */
function acceptsShortcut(target: HTMLElement, root: HTMLElement | null, key: string): boolean {
  if (target.isContentEditable || target.closest(TEXT_INPUT)) return false;
  // Popups own the keyboard, unless the whole editor lives in one.
  const popup = target.closest("dialog, [role=dialog], [role=alertdialog], [role=menu], [role=listbox], [inert]");
  if (popup && !(root && popup.contains(root))) return false;
  if ((key === " " || key === "Enter") && target.closest(PRESSABLE)) return false;
  return !(NAVIGATION_KEYS.has(key) && target.closest("input[type=range], input[type=radio], [role=slider]"));
}

/** Host shortcuts run before built-in keys and follow `shortcutScope`. */
export function useEditorShortcuts({ shortcuts, scope, root, isEditing, togglePlayback }: {
  shortcuts: readonly TimelineShortcut[] | undefined;
  scope: "editor" | "document";
  root: RefObject<HTMLElement | null>;
  isEditing(): boolean;
  /** Runs the preset's Space binding, if it has one. */
  togglePlayback(event: KeyboardEvent): void;
}) {
  const handle = (event: KeyboardEvent): boolean => {
    const target = event.target;
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || !(target instanceof HTMLElement)) return false;
    // Escape belongs to the gesture in progress.
    if (event.key === "Escape" && isEditing()) return false;
    if (acceptsShortcut(target, root.current, event.key)) {
      const shortcut = shortcuts?.find(item => matchesKeyboardBinding(item.key, event));
      if (shortcut) {
        event.preventDefault();
        shortcut.run(event);
        return true;
      }
    }
    // A native range input has no use for Space, so it keeps controlling playback.
    if (event.key === " " && target.closest("input[type=range]")) {
      togglePlayback(event);
      return event.defaultPrevented;
    }
    return false;
  };
  const latest = useRef(handle);
  useEffect(() => { latest.current = handle; });
  useEffect(() => {
    if (scope !== "document") return;
    const onKeyDown = (event: KeyboardEvent) => {
      // Each editor handles its own keys.
      if (!(event.target instanceof HTMLElement) || event.target.closest(".timeline-editor") || root.current?.closest("[inert]")) return;
      latest.current(event);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [scope, root]);
  return (event: ReactKeyboardEvent<HTMLElement>) => { if (handle(event.nativeEvent)) event.stopPropagation(); };
}
