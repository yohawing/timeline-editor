/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Profiler } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { timelineId, type TimelineDataSource } from "../core/contracts";
import type { TimelinePlaybackController, TimelinePlaybackSnapshot } from "../core/playback";
import { DEFAULT_TIMELINE_EDITOR_LABELS, TimelineEditor, type TimelineEditorLabels } from "./TimelineEditor";

const target = { instanceId: "test-instance", clipIndex: 1 };
const rowId = timelineId<"row">("target-row");

function source(): TimelineDataSource {
  const row = { id: rowId, label: "Target Track", kind: "track" as const, depth: 0, color: "#678" };
  return {
    subscribe: () => () => undefined,
    getRevision: () => 1,
    getDomain: () => ({ kind: "seconds" }),
    getRange: () => ({ start: 0, end: 10 }),
    getGroups: () => [],
    getBindings: () => [],
    getRowCount: () => 1,
    getRows: () => [row],
    getPlaybackTarget: (id) => id === rowId ? target : null,
    getItems: () => [],
    getKeys: () => [],
  };
}

function controller(overrides: Partial<TimelinePlaybackSnapshot> = {}): TimelinePlaybackController & { dispatch: ReturnType<typeof vi.fn> } {
  const snapshot: TimelinePlaybackSnapshot = {
    available: true,
    time: 1,
    duration: 10,
    playing: false,
    looping: false,
    target,
    sampledAtUnixMs: Date.now(),
    ...overrides,
  };
  return {
    getSnapshot: () => snapshot,
    subscribe: () => () => undefined,
    dispatch: vi.fn(),
  };
}

beforeEach(() => {
  const context = {
    setTransform: vi.fn(), clearRect: vi.fn(), save: vi.fn(), restore: vi.fn(), translate: vi.fn(),
    beginPath: vi.fn(), closePath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), arcTo: vi.fn(), arc: vi.fn(),
    fill: vi.fn(), stroke: vi.fn(), fillRect: vi.fn(), rect: vi.fn(), clip: vi.fn(), fillText: vi.fn(), measureText: vi.fn(() => ({ width: 0 })),
  } as unknown as CanvasRenderingContext2D;
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context);
  class TestResizeObserver {
    observe = vi.fn();
    disconnect = vi.fn();
  }
  vi.stubGlobal("ResizeObserver", TestResizeObserver);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => window.setTimeout(() => callback(Date.now()), 0));
  vi.stubGlobal("cancelAnimationFrame", (id: number) => window.clearTimeout(id));
  if (!HTMLElement.prototype.setPointerCapture) Object.defineProperty(HTMLElement.prototype, "setPointerCapture", { value: () => undefined, configurable: true, writable: true });
  if (!HTMLElement.prototype.releasePointerCapture) Object.defineProperty(HTMLElement.prototype, "releasePointerCapture", { value: () => undefined, configurable: true, writable: true });
  if (!HTMLElement.prototype.hasPointerCapture) Object.defineProperty(HTMLElement.prototype, "hasPointerCapture", { value: () => true, configurable: true, writable: true });
  vi.spyOn(HTMLElement.prototype, "setPointerCapture").mockImplementation(() => undefined);
  vi.spyOn(HTMLElement.prototype, "releasePointerCapture").mockImplementation(() => undefined);
  vi.spyOn(HTMLElement.prototype, "hasPointerCapture").mockReturnValue(true);
});
afterEach(() => cleanup());

describe("TimelineEditor transport and interaction boundary", () => {
  it("keeps shortcuts local by default and opts into document transport without duplicate dispatch", () => {
    const playback = controller();
    const { rerender, unmount } = render(<TimelineEditor dataSource={source()} playbackController={playback} />);
    fireEvent.keyDown(document.body, { key: " " });
    expect(playback.dispatch).not.toHaveBeenCalled();
    rerender(<TimelineEditor dataSource={source()} playbackController={playback} shortcutScope="document" />);
    fireEvent.keyDown(document.body, { key: " " });
    expect(playback.dispatch).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(screen.getByRole("application", { name: "Timeline scrubber" }), { key: " " });
    expect(playback.dispatch).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(screen.getByRole("button", { name: "Loop", exact: true }), { key: " " });
    expect(playback.dispatch).toHaveBeenCalledTimes(3);
    expect(playback.dispatch).toHaveBeenLastCalledWith({ type: "play", target });
    unmount();
    fireEvent.keyDown(document.body, { key: " " });
    expect(playback.dispatch).toHaveBeenCalledTimes(3);
  });

  it("document transport preserves host controls, prevented keys, composition and other editors", () => {
    const playback = controller();
    render(<><TimelineEditor dataSource={source()} playbackController={playback} shortcutScope="document" />
      <input aria-label="Host input" /><div contentEditable suppressContentEditableWarning><span>Editable text</span></div>
      <button>Host action</button><div onKeyDown={event => event.preventDefault()}>Handled keys</div>
      {["checkbox", "radio", "tab", "menuitem", "switch", "application", "listbox", "tree", "grid", "separator"].map(role => <div key={role} role={role} tabIndex={0}><span>{`Host ${role}`}</span></div>)}
      <TimelineEditor dataSource={source()} />
    </>);
    for (const element of [screen.getByLabelText("Host input"), screen.getByText("Editable text"), screen.getByText("Host action"), screen.getByText("Handled keys"), screen.getAllByRole("application", { name: "Timeline scrubber" })[1]]) {
      fireEvent.keyDown(element, { key: " " });
    }
    for (const role of ["checkbox", "radio", "tab", "menuitem", "switch", "application", "listbox", "tree", "grid", "separator"]) {
      fireEvent.keyDown(screen.getByText(`Host ${role}`), { key: " " });
      fireEvent.keyDown(screen.getByText(`Host ${role}`), { key: "ArrowRight" });
    }
    fireEvent.keyDown(document.body, { key: " ", isComposing: true });
    expect(playback.dispatch).not.toHaveBeenCalled();
  });

  it("queries negative key times without changing row indexing", () => {
    const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(300);
    const height = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(200);
    const data = source();
    const getRows=vi.fn(data.getRows);
    const getKeys=vi.fn(data.getKeys);
    const getItems=vi.fn(data.getItems);
    render(<TimelineEditor dataSource={{...data,getRange:()=>({start:-2,end:3}),getRows,getKeys,getItems}} />);
    expect(getRows.mock.calls[0][0].start).toBe(0);
    expect(getKeys.mock.calls.at(-1)?.[0].range.start).toBe(-2);
    expect(getItems.mock.calls.at(-1)?.[0].range.start).toBe(-2);
    expect(getKeys.mock.calls.at(-1)?.[0].rowIds).toEqual([rowId]);
    width.mockRestore();
    height.mockRestore();
  });
  it("keeps transport disabled without a controller", () => {
    render(<TimelineEditor dataSource={source()} />);
    expect((screen.getByRole("button", { name: "Play" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Loop" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Pause" })).toBeNull();
  });

  it("toggles a single play/pause button based on the controller's playing state", () => {
    const playback = controller({ playing: true });
    render(<TimelineEditor dataSource={source()} playbackController={playback} />);
    expect(screen.queryByRole("button", { name: "Play" })).toBeNull();
    const pauseButton = screen.getByRole("button", { name: "Pause" });
    fireEvent.click(pauseButton);
    expect(playback.dispatch).toHaveBeenCalledWith({ type: "pause", target });
  });

  it("steps one frame forward and backward honoring the frame rate", () => {
    const playback = controller();
    render(<TimelineEditor dataSource={source()} playbackController={playback} frameRate={24} />);
    fireEvent.click(screen.getByRole("button", { name: "Next frame" }));
    expect(playback.dispatch).toHaveBeenLastCalledWith({ type: "seek", time: 25 / 24, target });
    fireEvent.click(screen.getByRole("button", { name: "Previous frame" }));
    expect(playback.dispatch).toHaveBeenLastCalledWith({ type: "seek", time: 23 / 24, target });
  });

  it("skips to the start and end of the timeline range", () => {
    const playback = controller();
    render(<TimelineEditor dataSource={source()} playbackController={playback} />);
    fireEvent.click(screen.getByRole("button", { name: "Skip to start" }));
    expect(playback.dispatch).toHaveBeenLastCalledWith({ type: "seek", time: 0, target });
    fireEvent.click(screen.getByRole("button", { name: "Skip to end" }));
    expect(playback.dispatch).toHaveBeenLastCalledWith({ type: "seek", time: 10, target });
  });

  it("hides the built-in title strip when showTitle is false", () => {
    render(<TimelineEditor dataSource={source()} showTitle={false} />);
    expect(screen.queryByText("Timeline")).toBeNull();
  });

  it("keeps the English chrome by default and replaces strings from labels", () => {
    const { unmount } = render(<TimelineEditor dataSource={source()} playbackController={controller()} />);
    expect(screen.getByRole("region", { name: "Timeline editor" })).toBeTruthy();
    expect(screen.getByText("TRACKS")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Play" }).getAttribute("title")).toBe("Play / Pause (Space)");
    unmount();
    const labels = {
      editor: "タイムライン編集", title: "タイムライン", transport: "再生操作", play: "再生", playPause: "再生 / 一時停止",
      skipToStart: "先頭へ", loop: "ループ", tracks: "Tracks", settings: "設定", currentTime: "現在時刻",
      selectTarget: (label: string) => `${label} を選択`,
    };
    render(<TimelineEditor dataSource={source()} playbackController={controller()} labels={labels} />);
    expect(screen.getByRole("region", { name: "タイムライン編集" })).toBeTruthy();
    expect(screen.getByText("タイムライン")).toBeTruthy();
    expect(screen.getByRole("group", { name: "再生操作" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "再生" }).getAttribute("title")).toBe("再生 / 一時停止 (Space)");
    expect(screen.getByRole("button", { name: "先頭へ" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "ループ" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "現在時刻" })).toBeTruthy();
    expect(screen.getByLabelText("設定")).toBeTruthy();
    expect(screen.getByText("Tracks")).toBeTruthy();
    expect(screen.queryByText("TRACKS")).toBeNull();
    expect(screen.getByRole("button", { name: "Target Track を選択" })).toBeTruthy();
    // Keys the host leaves out keep their defaults.
    expect(screen.getByRole("button", { name: "Next frame" })).toBeTruthy();
  });

  it("renders host transport icons and marks the play toggle while playing", () => {
    const icons = { playIcon: <i data-testid="play-icon" />, pauseIcon: <i data-testid="pause-icon" />, loopIcon: <i data-testid="loop-icon" /> };
    const { unmount } = render(<TimelineEditor dataSource={source()} playbackController={controller()} slots={icons} />);
    const play = screen.getByRole("button", { name: "Play" });
    expect(play.classList.contains("timeline-editor__button--play-toggle")).toBe(true);
    expect(play.classList.contains("is-playing")).toBe(false);
    expect(play.querySelector("[data-testid=play-icon]")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Loop" }).querySelector("[data-testid=loop-icon]")).toBeTruthy();
    unmount();
    render(<TimelineEditor dataSource={source()} playbackController={controller({ playing: true })} slots={icons} />);
    const pause = screen.getByRole("button", { name: "Pause" });
    expect(pause.classList.contains("is-playing")).toBe(true);
    expect(pause.querySelector("[data-testid=pause-icon]")).toBeTruthy();
  });

  it("paints Canvas labels with --timeline-font and falls back to the previous family", async () => {
    const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(300);
    const height = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(200);
    const context = HTMLCanvasElement.prototype.getContext.call(document.createElement("canvas"), "2d") as CanvasRenderingContext2D;
    const fonts: string[] = [];
    Object.defineProperty(context, "font", { configurable: true, get: () => fonts[fonts.length - 1] ?? "", set: (value: string) => { fonts.push(value); } });
    const clipSource = source();
    clipSource.getItems = () => [{ kind: "clip", id: timelineId<"clip">("clip"), rowId, label: "Clip", range: { start: 0, end: 2 }, color: "#456" }];
    const style = document.createElement("style");
    try {
      const { unmount } = render(<TimelineEditor dataSource={clipSource} />);
      expect(fonts).toContain("500 10px Inter, Segoe UI, sans-serif");
      unmount();
      fonts.length = 0;
      style.textContent = ".timeline-editor { --timeline-font: Host Sans, sans-serif; }";
      document.head.append(style);
      render(<TimelineEditor dataSource={clipSource} />);
      expect(fonts).toContain("500 10px Host Sans, sans-serif");
    } finally {
      style.remove();
      width.mockRestore();
      height.mockRestore();
    }
  });

  it("disables transport and sanitizes malformed host playback state", () => {
    const malformed = {
      available: true,
      time: Number.NaN,
      duration: -4,
      playing: true,
      looping: true,
      target: { instanceId: "", clipIndex: -1 },
      sampledAtUnixMs: Number.NaN,
    } as unknown as TimelinePlaybackSnapshot;
    const playback: TimelinePlaybackController = {
      getSnapshot: () => ({ ...malformed, target: malformed.target }),
      subscribe: () => () => undefined,
      dispatch: vi.fn(),
    };
    render(<TimelineEditor dataSource={source()} playbackController={playback} />);
    expect((screen.getByRole("button", { name: "Play" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Pause" })).toBeNull();
    expect(document.body.innerHTML).not.toContain("NaN");
    expect(document.body.innerHTML).not.toContain("Infinity");
  });

  it("selects a row target by mouse and keyboard and sends target commands", () => {
    const playback = controller();
    render(<TimelineEditor dataSource={source()} playbackController={playback} />);
    const row = screen.getByRole("button", { name: /Select playback target Target Track/ });
    fireEvent.click(row);
    expect(row.getAttribute("aria-pressed")).toBe("true");
    fireEvent.keyDown(row, { key: "Enter" });
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    expect(playback.dispatch).toHaveBeenCalledWith({ type: "play", target });
  });

  it("edits the playback rate and shows 1x when the controller omits rate", () => {
    const playback = controller();
    render(<TimelineEditor dataSource={source()} playbackController={playback} />);
    const rateButton = screen.getByRole("button", { name: "Playback rate" });
    expect(rateButton.textContent).toBe("1x");
    fireEvent.click(rateButton);
    fireEvent.change(screen.getByRole("spinbutton", { name: "Playback rate" }), { target: { value: "2" } });
    fireEvent.blur(screen.getByRole("spinbutton", { name: "Playback rate" }));
    expect(playback.dispatch).toHaveBeenCalledWith({ type: "setRate", rate: 2, target });
  });

  it("edits the controller-reported rate", () => {
    const playback = controller({ rate: 2 });
    render(<TimelineEditor dataSource={source()} playbackController={playback} />);
    const rateButton = screen.getByRole("button", { name: "Playback rate" });
    expect(rateButton.textContent).toBe("2x");
    fireEvent.click(rateButton);
    fireEvent.change(screen.getByRole("spinbutton", { name: "Playback rate" }), { target: { value: "0.25" } });
    fireEvent.blur(screen.getByRole("spinbutton", { name: "Playback rate" }));
    expect(playback.dispatch).toHaveBeenCalledWith({ type: "setRate", rate: 0.25, target });
  });

  it("restores scrub origin on pointercancel and dispatches the origin seek", () => {
    const playback = controller();
    render(<TimelineEditor dataSource={source()} playbackController={playback} />);
    const viewport = document.querySelector(".timeline-editor__viewport") as HTMLDivElement;
    Object.defineProperty(viewport, "getBoundingClientRect", { value: () => ({ left: 0, top: 0, width: 300, height: 100 }) });
    const pointerDown = new Event("pointerdown", { bubbles: true });
    Object.assign(pointerDown, { button: 0, pointerId: 1, clientX: 10 });
    fireEvent(viewport, pointerDown);
    // Live scrub: the press already seeks to the pointer.
    expect(playback.dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "seek" }));
    const pointerMove = new Event("pointermove", { bubbles: true });
    Object.assign(pointerMove, { pointerId: 1, clientX: 100 });
    fireEvent(viewport, pointerMove);
    const pointerCancel = new Event("pointercancel", { bubbles: true });
    Object.assign(pointerCancel, { pointerId: 1, clientX: 100 });
    fireEvent(viewport, pointerCancel);
    expect(playback.dispatch).toHaveBeenLastCalledWith({ type: "seek", time: 1, target });
  });

  it("does not re-render while pointermove previews the scrub imperatively", () => {
    const playback = controller();
    const renders: string[] = [];
    render(
      <Profiler id="timeline" onRender={() => renders.push("render")}>
        <TimelineEditor dataSource={source()} playbackController={playback} />
      </Profiler>,
    );
    const viewport = document.querySelector(".timeline-editor__viewport") as HTMLDivElement;
    Object.defineProperty(viewport, "getBoundingClientRect", { value: () => ({ left: 0, top: 0, width: 300, height: 100 }) });
    act(() => {
      const pointerDown = new Event("pointerdown", { bubbles: true });
      Object.assign(pointerDown, { button: 0, pointerId: 1, clientX: 10 });
      fireEvent(viewport, pointerDown);
    });
    const afterDown = renders.length;
    act(() => {
      for (const clientX of [30, 60, 100, 140]) {
        const pointerMove = new Event("pointermove", { bubbles: true });
        Object.assign(pointerMove, { pointerId: 1, clientX });
        fireEvent(viewport, pointerMove);
      }
    });
    expect(renders.length).toBe(afterDown);
    // ...but each move seeks the controller (live scrub) — that is a
    // dispatch, not a React state change.
    const seeks = playback.dispatch.mock.calls.filter(([command]) => command.type === "seek");
    expect(seeks.length).toBeGreaterThanOrEqual(4);
  });

  it("does not re-render for clock-only samples while playing, but acts on the newest sample", () => {
    let snapshot: TimelinePlaybackSnapshot = { available: true, time: 1, duration: 10, playing: true, looping: false, target, sampledAtUnixMs: Date.now() };
    const listeners = new Set<() => void>();
    const emit = (next: TimelinePlaybackSnapshot) => { snapshot = next; listeners.forEach((listener) => listener()); };
    const playback = {
      getSnapshot: () => snapshot,
      subscribe: (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); },
      dispatch: vi.fn(),
    };
    const renders: string[] = [];
    render(
      <Profiler id="timeline" onRender={() => renders.push("render")}>
        <TimelineEditor dataSource={source()} playbackController={playback} frameRate={24} />
      </Profiler>,
    );
    const settled = renders.length;
    act(() => {
      for (const time of [1.1, 1.2, 1.3, 2]) emit({ ...snapshot, time, sampledAtUnixMs: Date.now() });
    });
    expect(renders.length).toBe(settled);
    // Frame stepping starts from the newest sample, not the one last rendered.
    fireEvent.keyDown(document.querySelector(".timeline-editor__viewport")!, { key: "ArrowRight" });
    expect(playback.dispatch).toHaveBeenLastCalledWith({ type: "seek", time: 49 / 24, target });
    // Any other change (here: pause) re-renders with the newest time.
    act(() => emit({ ...snapshot, time: 3, playing: false }));
    expect(renders.length).toBeGreaterThan(settled);
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Current time" }).textContent).toContain("72");
  });

  it("pauses a playing controller for the scrub and resumes it on release", () => {
    const playback = controller({ playing: true });
    render(<TimelineEditor dataSource={source()} playbackController={playback} frameRate={24} />);
    const viewport = document.querySelector(".timeline-editor__viewport") as HTMLDivElement;
    Object.defineProperty(viewport, "getBoundingClientRect", { value: () => ({ left: 0, top: 0, width: 300, height: 100 }) });
    const pointerDown = new Event("pointerdown", { bubbles: true });
    Object.assign(pointerDown, { button: 0, pointerId: 3, clientX: 40 });
    fireEvent(viewport, pointerDown);
    const types = () => playback.dispatch.mock.calls.map(([command]) => command.type);
    expect(types()[0]).toBe("pause");
    const pointerUp = new Event("pointerup", { bubbles: true });
    Object.assign(pointerUp, { pointerId: 3, clientX: 80 });
    fireEvent(viewport, pointerUp);
    expect(types().at(-1)).toBe("play");
    expect(types().filter((type) => type === "seek").length).toBeGreaterThanOrEqual(2);
  });

  it("steps the playhead with ArrowLeft/ArrowRight when the track viewport has focus", () => {
    const playback = controller();
    render(<TimelineEditor dataSource={source()} playbackController={playback} frameRate={24} />);
    const viewport = document.querySelector(".timeline-editor__viewport") as HTMLDivElement;
    fireEvent.keyDown(viewport, { key: "ArrowRight" });
    expect(playback.dispatch).toHaveBeenLastCalledWith({ type: "seek", time: 25 / 24, target });
    fireEvent.keyDown(viewport, { key: "ArrowLeft" });
    expect(playback.dispatch).toHaveBeenLastCalledWith({ type: "seek", time: 23 / 24, target });
  });

  it("does not steal ArrowLeft/ArrowRight from an unrelated input", () => {
    const playback = controller();
    render(<TimelineEditor dataSource={source()} playbackController={playback} frameRate={24} />);
    const rangeThumb = screen.getByRole("scrollbar", { name: "Timeline view range" });
    fireEvent.keyDown(rangeThumb, { key: "ArrowRight" });
    expect(playback.dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: "seek" }));
  });

  it("renders a frame-rate picker when the host supplies options and reports the pick", () => {
    const onFrameRateChange = vi.fn();
    render(
      <TimelineEditor
        dataSource={source()}
        frameRate={30}
        frameRateOptions={[{ value: "auto", label: "Auto (30 fps)" }, { value: "60", label: "60 fps" }]}
        frameRateValue="auto"
        onFrameRateChange={onFrameRateChange}
      />,
    );
    fireEvent.click(screen.getByLabelText("Timeline settings"));
    const picker = screen.getByRole("combobox", { name: "Frame rate" }) as HTMLSelectElement;
    expect(picker.value).toBe("auto");
    expect(screen.queryByText("30 fps")).toBeNull();
    fireEvent.change(picker, { target: { value: "60" } });
    expect(onFrameRateChange).toHaveBeenCalledWith("60");
  });

  it.each([0, -2])("bounds zoom and pan to the data range starting at %s", (start) => {
    const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(300);
    const data = { ...source(), getRange: () => ({ start, end: start + 10 }) };
    const state = vi.fn();
    const view = render(<TimelineEditor dataSource={data} allowViewOutsideRange={false} onViewStateChange={state} initialViewState={{ viewExtent: { start: -100, end: 100 }, pixelsPerSecond: 1 }} />);
    const viewport = view.container.querySelector(".timeline-editor__viewport") as HTMLDivElement;
    const content = view.container.querySelector(".timeline-editor__content") as HTMLDivElement;
    const wheel = (deltaY: number, shiftKey = false) => fireEvent.wheel(viewport, { deltaY, shiftKey, clientX: 150 });
    expect(parseFloat(content.style.width)).toBe(300);
    act(() => { for (let i = 0; i < 20; i++) wheel(100); });
    expect(parseFloat(content.style.width)).toBe(300);
    expect(viewport.scrollLeft).toBe(0);
    expect(state.mock.lastCall?.[0].viewExtent).toBeNull();
    wheel(-500);
    expect(parseFloat(content.style.width)).toBeGreaterThan(300);
    wheel(100000, true);
    expect(viewport.scrollLeft).toBeCloseTo(parseFloat(content.style.width) - 300);
    wheel(-100000, true);
    expect(viewport.scrollLeft).toBe(0);
    wheel(100000);
    expect(parseFloat(content.style.width)).toBe(300);
    expect(viewport.scrollLeft).toBe(0);
    view.rerender(<TimelineEditor dataSource={{ ...data, getRange: () => ({ start: 0, end: 5 }) }} allowViewOutsideRange={false} />);
    expect(parseFloat(content.style.width)).toBe(300);
    expect(viewport.scrollLeft).toBe(0);
    width.mockRestore();
  });

  it("Unity zooms row height with Ctrl+wheel and leaves the time axis alone", () => {
    render(<TimelineEditor dataSource={source()} frameRate={24} initialViewState={{ keyboardPreset: "unity" }} />);
    const root = document.querySelector(".timeline-editor") as HTMLElement;
    const viewport = document.querySelector(".timeline-editor__viewport") as HTMLDivElement;
    expect(root.style.getPropertyValue("--timeline-row-zoom")).toBe("1");
    fireEvent(viewport, new WheelEvent("wheel", { deltaY: -100, ctrlKey: true, bubbles: true, cancelable: true }));
    const zoomed = Number(root.style.getPropertyValue("--timeline-row-zoom"));
    expect(zoomed).toBeGreaterThan(1);
    fireEvent(viewport, new WheelEvent("wheel", { deltaY: 100, ctrlKey: true, bubbles: true, cancelable: true }));
    expect(Number(root.style.getPropertyValue("--timeline-row-zoom"))).toBeCloseTo(1, 6);
  });

  it("accumulates several wheel notches delivered before a re-render", () => {
    render(<TimelineEditor dataSource={source()} frameRate={24} />);
    const viewport = document.querySelector(".timeline-editor__viewport") as HTMLDivElement;
    const content = document.querySelector(".timeline-editor__content") as HTMLDivElement;
    const startWidth = parseFloat(content.style.width);
    act(() => {
      for (let i = 0; i < 3; i++) fireEvent(viewport, new WheelEvent("wheel", { deltaY: -100, bubbles: true, cancelable: true }));
    });
    // Three notches of -100px (wheel up = zoom in): exp(0.0015 * 300) ~= 1.568x, not a single notch's 1.16x.
    expect(parseFloat(content.style.width) / startWidth).toBeCloseTo(Math.exp(0.45), 3);
  });

  it("does not throw on plain / Shift wheel and exposes the view range thumb", () => {
    render(<TimelineEditor dataSource={source()} frameRate={24} />);
    const viewport = document.querySelector(".timeline-editor__viewport") as HTMLDivElement;
    const wheel = new WheelEvent("wheel", { deltaY: 100, bubbles: true, cancelable: true });
    fireEvent(viewport, wheel);
    expect(wheel.defaultPrevented).toBe(true);
    const thumb = screen.getByRole("scrollbar", { name: "Timeline view range" });
    expect(thumb.getAttribute("aria-valuenow")).toBe("0");
    // Shift+wheel pans: the thumb moves right (jsdom has no layout, so the
    // fallback zoom of 76px/s over the fixture's range is what it pans within).
    fireEvent(viewport, new WheelEvent("wheel", { deltaY: 40, shiftKey: true, bubbles: true, cancelable: true }));
    expect(Number(thumb.getAttribute("aria-valuenow"))).toBeGreaterThan(0);
    // Double-click the bar: back to the fit (start of the clip).
    fireEvent.doubleClick(document.querySelector(".timeline-editor__range-bar") as HTMLDivElement);
    expect(thumb.getAttribute("aria-valuenow")).toBe("0");
    expect(screen.queryByRole("slider", { name: "Timeline zoom" })).toBeNull();
  });

  it("scrubs by dragging on the frame-number ruler and snaps to an integer frame", () => {
    const playback = controller();
    render(<TimelineEditor dataSource={source()} playbackController={playback} frameRate={24} />);
    const ruler = document.querySelector(".timeline-editor__ruler") as HTMLDivElement;
    const viewport = document.querySelector(".timeline-editor__viewport") as HTMLDivElement;
    Object.defineProperty(viewport, "getBoundingClientRect", { value: () => ({ left: 0, top: 0, width: 300, height: 100 }) });
    const pointerDown = new Event("pointerdown", { bubbles: true });
    Object.assign(pointerDown, { button: 0, pointerId: 5, clientX: 40 });
    fireEvent(ruler, pointerDown);
    const pointerUp = new Event("pointerup", { bubbles: true });
    Object.assign(pointerUp, { pointerId: 5, clientX: 40 });
    fireEvent(ruler, pointerUp);
    expect(playback.dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "seek", target }));
    const call = playback.dispatch.mock.calls.find(([command]) => command.type === "seek");
    const seekedTime = call?.[0].time as number;
    // Snapped to an exact integer frame at 24fps.
    expect(Number.isInteger(seekedTime * 24)).toBe(true);
  });

  it("sets a loop range by dragging the loop lane", () => {
    const playback = controller({ looping: true });
    render(<TimelineEditor dataSource={source()} playbackController={playback} />);
    const lane = document.querySelector(".timeline-editor__loop-lane") as HTMLDivElement;
    const viewport = document.querySelector(".timeline-editor__viewport") as HTMLDivElement;
    Object.defineProperty(viewport, "getBoundingClientRect", { value: () => ({ left: 0, top: 0, width: 300, height: 100 }) });
    const pointerDown = new Event("pointerdown", { bubbles: true });
    Object.assign(pointerDown, { button: 0, pointerId: 7, clientX: 40 });
    fireEvent(lane, pointerDown);
    const pointerMove = new Event("pointermove", { bubbles: true });
    Object.assign(pointerMove, { pointerId: 7, clientX: 120 });
    fireEvent(lane, pointerMove);
    const pointerUp = new Event("pointerup", { bubbles: true });
    Object.assign(pointerUp, { pointerId: 7, clientX: 120 });
    fireEvent(lane, pointerUp);
    expect(playback.dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "setLoopRange", target }));
    const setCall = playback.dispatch.mock.calls.find(([command]) => command.type === "setLoopRange");
    const range = setCall?.[0].range as { start: number; end: number } | null;
    expect(range).not.toBeNull();
    expect(range!.end).toBeGreaterThan(range!.start);
  });

  it("renders the loop range clear control when the controller reports one, and clears it", () => {
    const playback = controller({ looping: true, loopRange: { start: 2, end: 6 } });
    render(<TimelineEditor dataSource={source()} playbackController={playback} />);
    const clearButton = screen.getByRole("button", { name: "Clear loop range" });
    fireEvent.click(clearButton);
    expect(playback.dispatch).toHaveBeenLastCalledWith({ type: "setLoopRange", range: null, target });
  });

  it("hides loop editing without an active loop and preserves the host range", () => {
    const range = { start: 2, end: 6 };
    const view = render(<TimelineEditor dataSource={source()} playbackController={controller({ loopRange: range })} />);
    expect(screen.queryByLabelText("Loop range")).toBeNull();
    expect(document.querySelector(".timeline-editor__loop-region")).toBeNull();
    const playback = controller({ looping: true, loopRange: range });
    view.rerender(<TimelineEditor dataSource={source()} playbackController={playback} />);
    expect(screen.getByLabelText("Loop range")).toBeTruthy();
    expect(document.querySelector(".timeline-editor__loop-region")).toBeTruthy();
    expect(playback.dispatch).not.toHaveBeenCalled();
  });

  it("reports rejected async commands and follows display props", async () => {
    const playback = controller();
    playback.dispatch.mockRejectedValue(new Error("transport down"));
    const onDiagnostic = vi.fn();
    const view = render(<TimelineEditor dataSource={source()} playbackController={playback} frameRate={30} onDiagnostic={onDiagnostic} displayMode="frames" variant="compact" />);
    expect(document.querySelector(".timeline-editor--compact")).toBeTruthy();
    expect(screen.getByText("30 fps")).toBeTruthy();
    view.rerender(<TimelineEditor dataSource={source()} playbackController={playback} frameRate={30} onDiagnostic={onDiagnostic} displayMode="seconds" variant="full" />);
    expect(document.querySelector(".timeline-editor--full")).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Play" })); await Promise.resolve(); });
    expect(onDiagnostic).toHaveBeenCalledWith(expect.objectContaining({ level: "error", source: "timeline" }));
  });
});

it("restores view preferences and does not emit again when only callback identity changes", () => {
  const changed = vi.fn();
  const dataSource = source();
  const { rerender } = render(<TimelineEditor dataSource={dataSource} initialViewState={{ treeWidth: 280, pixelsPerSecond: 200, rowZoom: 2, snap: false, displayMode: "seconds" }} onViewStateChange={state => changed(state)} />);
  expect(changed).toHaveBeenLastCalledWith({ treeWidth: 280, pixelsPerSecond: 200, rowZoom: 2, snap: false, displayMode: "seconds", viewExtent: null, keyboardPreset: "default", autoScroll: false });
  changed.mockClear();
  rerender(<TimelineEditor dataSource={dataSource} onViewStateChange={state => changed(state)} />);
  expect(changed).not.toHaveBeenCalled();
});

it("group disclosure does not submit its host form", () => {
  const submit = vi.fn(event => event.preventDefault());
  const toggle = vi.fn();
  const data = source();
  render(<form onSubmit={submit}><TimelineEditor dataSource={{ ...data, getRows: () => [{ id: rowId, label: "Group", kind: "group", depth: 0, expanded: true }] }} onToggleRow={toggle} /></form>);
  fireEvent.click(screen.getByRole("button", { name: "Collapse Group" }));
  expect(toggle).toHaveBeenCalledWith(rowId);
  expect(submit).not.toHaveBeenCalled();
});

it("leaves custom inspector keyboard controls to the host", () => {
  const transport = controller();
  const onDelete = vi.fn(), onKeyDown = vi.fn();
  render(<TimelineEditor dataSource={source()} playbackController={transport}
    editing={{ selectedClipId: null, canEditClip: () => true, canDropFiles: () => true, onSelectClip: vi.fn(), onMoveClip: vi.fn(), onDropFiles: vi.fn(), onDelete, onUndo: vi.fn(), onRedo: vi.fn() }}
    slots={{ inspector: <div role="slider" tabIndex={0} aria-label="Host slider" onKeyDown={onKeyDown} /> }} />);
  const slider = screen.getByRole("slider", { name: "Host slider" });
  for (const key of [" ", "ArrowRight", "Delete"]) fireEvent.keyDown(slider, { key });
  expect(onKeyDown).toHaveBeenCalledTimes(3);
  expect(transport.dispatch).not.toHaveBeenCalled();
  expect(onDelete).not.toHaveBeenCalled();
});

it("keeps external transport inside playback bounds while browsing outside the data", () => {
  const playback = controller({ looping: true, time: 2, range: { start: 2, end: 8 } });
  render(<TimelineEditor dataSource={source()} playbackController={playback}
    initialViewState={{ viewExtent: { start: -10, end: 20 }, pixelsPerSecond: 20 }} />);
  const viewport = screen.getByRole("application", { name: "Timeline scrubber" });
  const pointer = (element: Element, type: string, clientX: number) => {
    const event = new Event(type, { bubbles: true });
    Object.assign(event, { button: 0, pointerId: 1, clientX });
    fireEvent(element, event);
  };
  pointer(viewport, "pointerdown", 0);
  pointer(viewport, "pointerup", 0);
  expect(playback.dispatch).toHaveBeenLastCalledWith({ type: "seek", time: 2, target });
  pointer(viewport, "pointerdown", 800);
  pointer(viewport, "pointerup", 800);
  expect(playback.dispatch).toHaveBeenLastCalledWith({ type: "seek", time: 8, target });
  const lane = document.querySelector(".timeline-editor__loop-lane")!;
  pointer(lane, "pointerdown", 0);
  pointer(lane, "pointermove", 800);
  pointer(lane, "pointerup", 800);
  expect(playback.dispatch).toHaveBeenLastCalledWith({ type: "setLoopRange", range: { start: 2, end: 8 }, target });
  playback.dispatch.mockClear();
  fireEvent.click(screen.getByRole("button", { name: "Previous frame" }));
  const seeks = playback.dispatch.mock.calls.map(([command]) => command).filter(command => command.type === "seek");
  expect(seeks.length).toBeGreaterThan(0);
  for (const seek of seeks) expect(seek.time).toBe(2);
});

it('opts into item commits and cancels an edit on Escape', () => {
  const data = source();
  const item = { kind: 'clip' as const, id: timelineId<'clip'>('edit-clip'), rowId, label: 'Edit me', color: '#fff', range: { start: 0, end: 10 } };
  data.getItems = () => [item];
  const onCommit = vi.fn(); const onSelect = vi.fn();
  render(<TimelineEditor dataSource={data} editing={{onCommit, onSelect}} />);
  const viewport = screen.getByRole('application', {name:'Timeline scrubber'});
  const pointer = (type: string, x: number) => { const event=new Event(type,{bubbles:true});Object.assign(event,{button:0,pointerId:1,clientX:x,clientY:10});fireEvent(viewport,event); };
  pointer('pointerdown',20); pointer('pointermove',40); pointer('pointerup',40);
  expect(onSelect).toHaveBeenCalledWith(item); expect(onCommit).toHaveBeenCalledOnce();
  pointer('pointerdown',20);pointer('pointermove',40);fireEvent.keyDown(viewport,{key:'Escape'});pointer('pointerup',40);
  expect(onCommit).toHaveBeenCalledOnce();
});

it("commits the last item preview when Alt is released before the pointer", () => {
  const data = source();
  const item = { kind: "clip" as const, id: timelineId<"clip">("snap-clip"), rowId, label: "Edit", color: "#fff", range: { start: 1, end: 3 } };
  data.getItems = () => [item];
  const onCommit = vi.fn();
  render(<TimelineEditor dataSource={data} editing={{ onCommit }} frameRate={30} initialViewState={{ pixelsPerSecond: 100 }} />);
  const viewport = screen.getByRole("application", { name: "Timeline scrubber" });
  for (const [type, clientX, altKey] of [["pointerdown", 150, false], ["pointermove", 154.3, true], ["pointerup", 154.3, false]] as const) {
    const event = new Event(type, { bubbles: true });
    Object.assign(event, { button: 0, pointerId: 1, clientX, clientY: 10, altKey });
    fireEvent(viewport, event);
  }
  expect(onCommit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ next: expect.objectContaining({ range: { start: expect.closeTo(1.043, 8), end: expect.closeTo(3.043, 8) } }) }));
});


it('owns optional sidebar content and restores the layout when omitted', () => {
  const data = source();
  const view = render(<TimelineEditor dataSource={data} sidebar={{title: 'Properties', content: <input aria-label="Clip label" defaultValue="hello" />}} />);
  expect(screen.queryByRole('complementary', {name:'Properties'})).toBeNull();
  fireEvent.click(screen.getByRole('button', {name:'Toggle Properties'}));
  const sidebar = screen.getByRole('complementary', {name:'Properties'});
  expect(sidebar.closest('.timeline-editor')).toBeTruthy();
  const input = screen.getByRole('textbox', {name:'Clip label'});
  fireEvent.change(input, {target:{value:'updated'}});
  expect((input as HTMLInputElement).value).toBe('updated');
  view.rerender(<TimelineEditor dataSource={data} />);
  expect(screen.queryByRole('complementary')).toBeNull();
  expect(document.querySelector('.timeline-editor--with-sidebar')).toBeNull();
});


it("rejects a host edit if its data revision changes during the drag", () => {
  let revision = 1;
  const data = source();
  data.getRevision = () => revision;
  data.getItems = () => [{ kind: "clip", id: timelineId<"clip">("c"), rowId, label: "clip", color: "red", range: { start: 0, end: 5 } }];
  const onCommit = vi.fn();
  const view = render(<TimelineEditor dataSource={data} editing={{ onCommit }} />);
  const viewport = screen.getByRole("application", { name: "Timeline scrubber" });
  const pointer = (type: string, x: number) => { const event = new Event(type, { bubbles: true }); Object.assign(event, { button: 0, pointerId: 1, clientX: x, clientY: 10 }); fireEvent(viewport, event); };
  pointer("pointerdown", 20);
  pointer("pointermove", 40);
  revision++;
  view.rerender(<TimelineEditor dataSource={data} editing={{ onCommit }} />);
  pointer("pointerup", 40);
  expect(onCommit).not.toHaveBeenCalled();
});

it("opens the host sidebar on item double-click and leaves its shortcuts host-owned", () => {
  const data = source();
  data.getItems = () => [{ kind: "cue", id: timelineId<"cue">("cue"), rowId, label: "cue", color: "red", time: 1 }];
  const transport = controller();
  const onSelect = vi.fn(), onKeyDown = vi.fn();
  render(<TimelineEditor dataSource={data} playbackController={transport} editing={{ onSelect, onCommit: vi.fn() }}
    sidebar={{ title: "Properties", content: <div role="slider" aria-label="Host slider" tabIndex={0} onKeyDown={onKeyDown} /> }} />);
  // Default scale is fit to the viewport; use the first hit's exact time at 1s.
  const viewport = screen.getByRole("application", { name: "Timeline scrubber" });
  const scale = Number(document.querySelector<HTMLElement>(".timeline-editor__content")?.style.width.replace("px", "")) / 10;
  fireEvent.doubleClick(viewport, { clientX: scale, clientY: 10 });
  expect(onSelect).toHaveBeenCalledWith(data.getItems({ rowIds: [rowId], range: { start: 0, end: 10 } })[0]);
  expect(screen.getByRole("complementary", { name: "Properties" })).toBeTruthy();
  fireEvent.keyDown(screen.getByRole("slider", { name: "Host slider" }), { key: " " });
  expect(onKeyDown).toHaveBeenCalledOnce();
  expect(transport.dispatch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Close Properties" }));
  expect(screen.queryByRole("complementary", { name: "Properties" })).toBeNull();
});

 it("seeks typed frames through the transport and cancels drafts", () => {
    const playback = controller();
    render(<TimelineEditor dataSource={source()} frameRate={30} playbackController={playback} />);
    fireEvent.click(screen.getByRole("button", { name: "Current time" }));
    fireEvent.change(screen.getByRole("spinbutton", { name: "Current frame" }), { target: { value: "75" } });
    fireEvent.keyDown(screen.getByRole("spinbutton", { name: "Current frame" }), { key: "Enter" });
    expect(playback.dispatch).toHaveBeenCalledWith({ type: "seek", time: 2.5, target });
    playback.dispatch.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Current time" }));
    fireEvent.change(screen.getByRole("spinbutton", { name: "Current frame" }), { target: { value: "90" } });
    fireEvent.keyDown(screen.getByRole("spinbutton", { name: "Current frame" }), { key: "Escape" });
    expect(playback.dispatch).not.toHaveBeenCalled();
  });

 it.each([
   ["ue", "ArrowRight", false], ["unity", ".", false], ["maya", ".", true],
 ] as const)("uses %s transport keys without consuming modified host keys", (preset, key, altKey) => {
   const playback = controller();
   render(<TimelineEditor dataSource={source()} frameRate={30} playbackController={playback} initialViewState={{ keyboardPreset: preset }} />);
   const viewport = screen.getByRole("application", { name: "Timeline scrubber" });
   fireEvent.keyDown(viewport, { key, altKey });
   expect(playback.dispatch).toHaveBeenLastCalledWith({ type: "seek", time: 31 / 30, target });
   playback.dispatch.mockClear();
   fireEvent.keyDown(viewport, { key, altKey, ctrlKey: true });
   expect(playback.dispatch).not.toHaveBeenCalled();
 });
 it("reports explicit preset changes for host persistence", () => {
   const changed = vi.fn();
   render(<TimelineEditor dataSource={source()} onViewStateChange={changed} />);
   expect(screen.getByLabelText("Operation preset")).toHaveProperty("value", "default");
   fireEvent.change(screen.getByLabelText("Operation preset"), { target: { value: "ue" } });
   expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({ keyboardPreset: "ue" }));
 });
 it("commits range settings once, preserves a frame interval, and dispatches speed", () => {
   const playback = controller(); const changed = vi.fn();
   render(<TimelineEditor dataSource={source()} frameRate={30} playbackController={playback} onChangePlaybackRange={changed} />);
   const start = screen.getByLabelText("Playback start time");
   fireEvent.change(start, { target: { value: "400" } });
   fireEvent.keyDown(start, { key: "Enter" });
   expect(changed).toHaveBeenCalledExactlyOnceWith({ start: 10 - 1 / 30, end: 10 });
   fireEvent.change(screen.getByLabelText("Playback speed"), { target: { value: "0.5" } });
   fireEvent.blur(screen.getByLabelText("Playback speed"));
   expect(playback.dispatch).toHaveBeenLastCalledWith({ type: "setRate", rate: 0.5, target });
 });
 it("seeks seconds with clamping and ignores empty numeric drafts", () => {
   const playback = controller();
   render(<TimelineEditor dataSource={source()} playbackController={playback} displayMode="seconds" />);
   fireEvent.click(screen.getByRole("button", { name: "Current time" }));
   const input = screen.getByRole("spinbutton", { name: "Current seconds" });
   fireEvent.change(input, { target: { value: "" } }); fireEvent.keyDown(input, { key: "Enter" });
   expect(playback.dispatch).not.toHaveBeenCalled();
   fireEvent.change(input, { target: { value: "100" } }); fireEvent.keyDown(input, { key: "Enter" });
   expect(playback.dispatch).toHaveBeenLastCalledWith({ type: "seek", time: 10, target });
 });

 it.each([[true, false, 1 / 30], [false, false, 0.043], [true, true, 0.043]])(
   "applies snap=%s and Alt=%s to live scrub commands", (snap, altKey, expected) => {
     const playback = controller();
     render(<TimelineEditor dataSource={source()} playbackController={playback} frameRate={30} initialViewState={{ snap, pixelsPerSecond: 100 }} />);
     const viewport = screen.getByRole("application", { name: "Timeline scrubber" });
     const event = new Event("pointerdown", { bubbles: true });
     Object.assign(event, { button: 0, pointerId: 1, clientX: 4.3, altKey });
     fireEvent(viewport, event);
     expect(playback.dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "seek", time: expect.closeTo(expected, 8) }));
   }
 );

it("accepts fractional FPS input and cancels invalid values", () => {
  const changed = vi.fn();
  render(<TimelineEditor dataSource={source()} frameRate={30} onFrameRateChange={changed} />);
  const input = screen.getByRole("spinbutton", { name: "Frame rate" });
  fireEvent.change(input, { target: { value: "29.97" } }); fireEvent.blur(input);
  expect(changed).toHaveBeenCalledExactlyOnceWith("29.97");
  changed.mockClear();
  for (const value of ["", "0", "-24"]) {
    fireEvent.change(input, { target: { value } }); fireEvent.blur(input);
  }
  expect(changed).not.toHaveBeenCalled();
  expect((input as HTMLInputElement).value).toBe("30");
});

it("persists the auto-scroll setting through the host view-state callback", () => {
  const changed = vi.fn();
  render(<TimelineEditor dataSource={source()} initialViewState={{ autoScroll: true }} onViewStateChange={changed} />);
  const checkbox = screen.getByRole("checkbox", { name: "Auto scroll" });
  expect((checkbox as HTMLInputElement).checked).toBe(true);
  fireEvent.click(checkbox);
  expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({ autoScroll: false }));
});


it("uses host tooltips without native titles and preserves transport/editing", () => {
  const playback = controller({ looping: true, loopRange: { start: 2, end: 5 } });
  const view = render(<TimelineEditor dataSource={source()} playbackController={playback}
    slots={{ tooltip: (content, child) => <span data-host-tooltip={content}>{child}</span> }} />);
  expect(view.container.querySelector("[title]")).toBeNull();
  const play = screen.getByRole("button", { name: "Play" });
  expect(play.parentElement?.getAttribute("data-host-tooltip")).toContain("Play / Pause");
  fireEvent.click(play);
  expect(playback.dispatch).toHaveBeenCalledWith({ type: "play", target });
  fireEvent.click(screen.getByRole("button", { name: "Playback rate" }));
  const input = screen.getByRole("spinbutton", { name: "Playback rate" });
  fireEvent.change(input, { target: { value: "0.5" } });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(playback.dispatch).toHaveBeenCalledWith({ type: "setRate", rate: 0.5, target });
  expect(view.container.querySelector('[data-host-tooltip="Clear loop range"]')).not.toBeNull();
  view.rerender(<TimelineEditor dataSource={source()} playbackController={playback} />);
  expect(screen.getByRole("button", { name: "Play" }).getAttribute("title")).toContain("Play / Pause");
});

it("routes every user-visible string through labels", () => {
  const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(400);
  const height = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(200);
  // Every label becomes a sentinel; host data uses words outside the defaults.
  const sentinels = Object.fromEntries(Object.entries(DEFAULT_TIMELINE_EDITOR_LABELS).map(([key, value]) =>
    [key, typeof value === "function" ? () => `⟦${key}⟧` : `⟦${key}⟧`])) as unknown as TimelineEditorLabels;
  const english = new Set<string>();
  for (const value of Object.values(DEFAULT_TIMELINE_EDITOR_LABELS) as Array<string | ((arg: never) => string)>) {
    const texts = typeof value === "function"
      ? (["default", "ue", "unity", "maya", 30, "‹›"] as never[]).map(arg => { try { return value(arg); } catch { return ""; } })
      : [value];
    for (const text of texts) for (const word of text.match(/[A-Za-z]{2,}/g) ?? []) english.add(word.toLowerCase());
  }
  const groupId = timelineId<"row">("group-row");
  const lockedId = timelineId<"row">("locked-row");
  const rowsFor = (expanded: boolean) => [
    { id: groupId, label: "群", kind: "group" as const, depth: 0, expanded },
    { id: rowId, label: "軌道", kind: "track" as const, depth: 1, color: "#678", muted: true },
    { id: lockedId, label: "固定", kind: "track" as const, depth: 1, locked: true },
  ];
  const clip = { kind: "clip" as const, id: timelineId<"clip">("clip"), rowId, label: "素材", color: "#fff", range: { start: 1, end: 4 }, disabled: true, waveform: [0.2, 0.8, 0.4] };
  const cue = { kind: "event-cue" as const, id: timelineId<"cue">("cue"), rowId, label: "合図", color: "#f80", time: 6 };
  const editing = { selectedClipId: null, canEditClip: () => true, canDropFiles: () => true, onSelectClip: vi.fn(), onOpenClipProperties: vi.fn(),
    onResizeClip: vi.fn(), onMoveClip: vi.fn(), onDropFiles: vi.fn(), onDelete: vi.fn(), onUndo: vi.fn(), onRedo: vi.fn() };
  const eventEditing = { selectedId: null, canEdit: () => true, onSelect: vi.fn(), onMove: vi.fn(), onOpenProperties: vi.fn(), onDelete: vi.fn() };
  // Together the cases reach every conditional string: paused/playing, Snap on/off,
  // frames/seconds, expanded/collapsed groups, the Unity hint and the empty state.
  const cases = [
    { rows: rowsFor(true), playing: false, view: { keyboardPreset: "default" as const, snap: true, displayMode: "frames" as const } },
    { rows: rowsFor(false), playing: true, view: { keyboardPreset: "unity" as const, snap: false, displayMode: "seconds" as const } },
    { rows: [], playing: false, view: {} },
  ];
  const leftovers = new Set<string>();
  const seen = new Set<string>();
  for (const { rows, playing, view: initialViewState } of cases) {
    const data: TimelineDataSource = { ...source(), getRowCount: () => rows.length, getRows: () => rows, getItems: () => rows.length ? [clip, cue] : [] };
    const view = render(<TimelineEditor dataSource={data} playbackController={controller({ playing, looping: true, loopRange: { start: 2, end: 5 } })}
      labels={sentinels} editing={editing} eventEditing={eventEditing} initialViewState={initialViewState}
      sidebar={{ title: "属性", content: <span>内容</span> }} onChangePlaybackRange={vi.fn()} onMoveRow={vi.fn()} onReorderRow={vi.fn()}
      onToggleRow={vi.fn()} onRenameRow={vi.fn()} selectedRowIds={[rowId]} onSelectRow={vi.fn()} />);
    view.container.querySelector("details")!.open = true;
    fireEvent.click(screen.getByRole("button", { name: "⟦toggleSidebar⟧" }));
    const texts: string[] = [];
    const collect = () => {
      texts.push(view.container.textContent ?? "");
      for (const element of view.container.querySelectorAll("*")) {
        for (const name of ["aria-label", "aria-valuetext", "title", "placeholder", "alt"]) {
          const value = element.getAttribute(name);
          if (value) texts.push(value);
        }
      }
    };
    collect();
    // Inline editors replace their buttons; open them one at a time.
    fireEvent.click(screen.getByRole("button", { name: "⟦currentTime⟧" }));
    collect();
    const rowLabel = view.container.querySelector(".timeline-editor__row-label");
    if (rowLabel) fireEvent.doubleClick(rowLabel);
    collect();
    for (const text of texts) for (const key of text.match(/⟦\w+⟧/g) ?? []) seen.add(key.slice(1, -1));
    // Shortcut keys appended after a sentinel are key names, not labels.
    for (const text of texts) {
      for (const word of text.replace(/⟦\w+⟧( \([^)]*\))?/g, " ").match(/[A-Za-z]{2,}/g) ?? []) {
        if (english.has(word.toLowerCase())) leftovers.add(`${word} in "${text}"`);
      }
    }
    view.unmount();
  }
  width.mockRestore();
  height.mockRestore();
  expect([...leftovers]).toEqual([]);
  // A label that never renders here would let its hard-coded replacement slip through.
  expect(Object.keys(DEFAULT_TIMELINE_EDITOR_LABELS).filter(key => !seen.has(key))).toEqual([]);
});

describe("host-controlled row and key selection", () => {
  const groupId = timelineId<"row">("group-row");
  const keyA = { kind: "key" as const, id: timelineId<"key">("key-a"), rowId, channelId: timelineId<"channel">("channel"), time: 5 };
  const keyB = { kind: "key" as const, id: timelineId<"key">("key-b"), rowId, channelId: timelineId<"channel">("channel"), time: 7, selected: true };
  function selectionSource(): TimelineDataSource {
    const rows = [
      { id: rowId, label: "Target Track", kind: "track" as const, depth: 0, color: "#678" },
      { id: groupId, label: "Scene Group", kind: "group" as const, depth: 0 },
    ];
    return { ...source(), getRowCount: () => rows.length, getRows: () => rows, getKeys: query => [keyA, keyB].filter(key => query.rowIds.includes(key.rowId) && key.time >= query.range.start && key.time < query.range.end) };
  }
  const press = (element: Element, type: string, init: Record<string, unknown>) => {
    const event = new Event(type, { bubbles: true });
    Object.assign(event, { button: 0, pointerId: 7, clientY: 19, ...init });
    fireEvent(element, event);
  };
  const rowElement = (label: string) => screen.getByText(label).closest(".timeline-editor__row")!;

  it("highlights rows only from selectedRowIds and reports clicks with additive modifiers", () => {
    const onSelectRow = vi.fn();
    const data = selectionSource();
    const view = render(<TimelineEditor dataSource={data} playbackController={controller()} selectedRowIds={[groupId]} onSelectRow={onSelectRow} />);
    expect(rowElement("Scene Group").classList.contains("is-selected")).toBe(true);
    expect(rowElement("Target Track").classList.contains("is-selected")).toBe(false);
    const track = screen.getByRole("button", { name: /Select playback target Target Track/ });
    fireEvent.click(track);
    expect(onSelectRow).toHaveBeenLastCalledWith(rowId, { additive: false });
    // Controlled: the click alone does not move the highlight.
    expect(rowElement("Target Track").classList.contains("is-selected")).toBe(false);
    expect(rowElement("Target Track").classList.contains("is-target-selected")).toBe(false);
    for (const modifier of ["ctrlKey", "metaKey", "shiftKey"]) {
      fireEvent.click(track, { [modifier]: true });
      expect(onSelectRow).toHaveBeenLastCalledWith(rowId, { additive: true });
    }
    // Rows without a playback target become selectable too.
    const group = screen.getByRole("button", { name: "Select Scene Group" });
    expect(group.getAttribute("aria-pressed")).toBe("true");
    fireEvent.keyDown(group, { key: "Enter" });
    expect(onSelectRow).toHaveBeenLastCalledWith(groupId, { additive: false });
    fireEvent.keyDown(group, { key: " ", shiftKey: true });
    expect(onSelectRow).toHaveBeenLastCalledWith(groupId, { additive: true });
    view.rerender(<TimelineEditor dataSource={data} playbackController={controller()} selectedRowIds={[rowId]} onSelectRow={onSelectRow} />);
    expect(rowElement("Target Track").classList.contains("is-selected")).toBe(true);
    expect(track.getAttribute("aria-pressed")).toBe("true");
    expect(rowElement("Scene Group").classList.contains("is-selected")).toBe(false);
    fireEvent.click(document.querySelector(".timeline-editor__tree-viewport")!);
    expect(onSelectRow).toHaveBeenLastCalledWith(null, { additive: false });
  });

  it("keeps the internal target selection when the host does not control rows", () => {
    const playback = controller();
    render(<TimelineEditor dataSource={selectionSource()} playbackController={playback} />);
    expect(screen.queryByRole("button", { name: /Scene Group/ })).toBeNull();
    const track = screen.getByRole("button", { name: /Select playback target Target Track/ });
    fireEvent.click(track);
    expect(track.getAttribute("aria-pressed")).toBe("true");
    expect(rowElement("Target Track").classList.contains("is-target-selected")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    expect(playback.dispatch).toHaveBeenCalledWith({ type: "play", target });
  });

  it("selects a key without seeking and still seeks from empty lane space", () => {
    const onSelectKey = vi.fn();
    const playback = controller();
    render(<TimelineEditor dataSource={selectionSource()} playbackController={playback} onSelectKey={onSelectKey} initialViewState={{ pixelsPerSecond: 100 }} />);
    const viewport = screen.getByRole("application", { name: "Timeline scrubber" });
    // 4px outside the 3.5px glyph still hits.
    press(viewport, "pointerdown", { clientX: 500 + 7 });
    press(viewport, "pointerup", { clientX: 500 + 7 });
    expect(onSelectKey).toHaveBeenLastCalledWith(keyA, { additive: false });
    expect(playback.dispatch).not.toHaveBeenCalled();
    press(viewport, "pointerdown", { clientX: 700, shiftKey: true });
    press(viewport, "pointerup", { clientX: 700 });
    expect(onSelectKey).toHaveBeenLastCalledWith(keyB, { additive: true });
    expect(playback.dispatch).not.toHaveBeenCalled();
    press(viewport, "pointerdown", { clientX: 200 });
    press(viewport, "pointerup", { clientX: 200 });
    expect(onSelectKey).toHaveBeenCalledTimes(2);
    expect(playback.dispatch).toHaveBeenCalledWith({ type: "seek", time: 2, target });
  });

  it("does not pick keys hidden inside aggregated key columns", () => {
    const onSelectKey = vi.fn();
    const playback = controller();
    const data = { ...selectionSource(), getKeyColumns: () => [{ rowId, channelId: keyA.channelId, time: 5, count: 2 }] };
    render(<TimelineEditor dataSource={data} playbackController={playback} onSelectKey={onSelectKey} initialViewState={{ pixelsPerSecond: 100 }} />);
    const viewport = screen.getByRole("application", { name: "Timeline scrubber" });
    press(viewport, "pointerdown", { clientX: 500 });
    press(viewport, "pointerup", { clientX: 500 });
    expect(onSelectKey).not.toHaveBeenCalled();
    expect(playback.dispatch).toHaveBeenCalledWith({ type: "seek", time: 5, target });
  });

  it("paints host-selected keys with --timeline-key-selected", () => {
    const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
    const height = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(200);
    const context = HTMLCanvasElement.prototype.getContext.call(document.createElement("canvas"), "2d") as CanvasRenderingContext2D;
    let fillStyle = "";
    const fills: string[] = [];
    Object.defineProperty(context, "fillStyle", { configurable: true, get: () => fillStyle, set: (value: string) => { fillStyle = value; } });
    vi.mocked(context.fill).mockImplementation(() => { fills.push(fillStyle); });
    const style = document.createElement("style");
    style.textContent = ".timeline-editor { --timeline-key: #111111; --timeline-key-selected: #ab0001; }";
    document.head.append(style);
    try {
      const data = selectionSource();
      const view = render(<TimelineEditor dataSource={data} selectedKeyIds={[keyA.id]} onSelectKey={vi.fn()} initialViewState={{ pixelsPerSecond: 100 }} />);
      // keyB is selected in the data, but the host prop is the only source.
      const keyFills = () => fills.filter(color => color === "#ab0001" || color === "#111111");
      expect(keyFills()).toEqual(["#ab0001", "#111111"]);
      fills.length = 0;
      view.rerender(<TimelineEditor dataSource={data} selectedKeyIds={[keyA.id, keyB.id]} onSelectKey={vi.fn()} initialViewState={{ pixelsPerSecond: 100 }} />);
      expect(keyFills()).toEqual(["#ab0001", "#ab0001"]);
    } finally {
      style.remove();
      width.mockRestore();
      height.mockRestore();
    }
  });

  it("clears key and clip selection on Escape", () => {
    const onSelectKey = vi.fn();
    const onSelectClip = vi.fn();
    const editing = { selectedClipId: null, canEditClip: () => true, canDropFiles: () => true, onSelectClip, onOpenClipProperties: vi.fn(),
      onResizeClip: vi.fn(), onMoveClip: vi.fn(), onDropFiles: vi.fn(), onDelete: vi.fn(), onUndo: vi.fn(), onRedo: vi.fn() };
    render(<TimelineEditor dataSource={selectionSource()} editing={editing} selectedKeyIds={[keyA.id]} onSelectKey={onSelectKey} />);
    fireEvent.keyDown(screen.getByRole("application", { name: "Timeline scrubber" }), { key: "Escape" });
    expect(onSelectKey).toHaveBeenCalledExactlyOnceWith(null, { additive: false });
    expect(onSelectClip).toHaveBeenCalledWith(null);
  });
});

describe("item appearance", () => {
  const items = () => [
    { kind: "clip" as const, id: timelineId<"clip">("tinted"), rowId, label: "Tinted", color: "#ff0000", range: { start: 0, end: 2 } },
    { kind: "clip" as const, id: timelineId<"clip">("clear"), rowId, label: "Clear", color: "transparent", range: { start: 3, end: 4 } },
    { kind: "marker" as const, id: timelineId<"marker">("marker"), rowId, label: "Marker", color: "#00ff00", time: 5 },
    { kind: "cue" as const, id: timelineId<"cue">("cue"), rowId, label: "Cue", color: "#0000ff", time: 6 },
  ];

  function paint(itemAppearance?: "colored" | "neutral") {
    const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
    const height = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(200);
    const context = HTMLCanvasElement.prototype.getContext.call(document.createElement("canvas"), "2d") as CanvasRenderingContext2D;
    let fillStyle = "";
    const fills: string[] = [];
    const rects: string[] = [];
    Object.defineProperty(context, "fillStyle", { configurable: true, get: () => fillStyle, set: (value: string) => { fillStyle = value; } });
    vi.mocked(context.fill).mockImplementation(() => { fills.push(fillStyle); });
    vi.mocked(context.fillRect).mockImplementation(() => { rects.push(fillStyle); });
    const style = document.createElement("style");
    style.textContent = ".timeline-editor { --timeline-clip-bg: #c1b0b0; --timeline-marker: #3a4e00; }";
    document.head.append(style);
    try {
      const data = source();
      data.getItems = items;
      render(<TimelineEditor dataSource={data} itemAppearance={itemAppearance} initialViewState={{ pixelsPerSecond: 100 }} />);
      return { fills, rects };
    } finally {
      style.remove();
      width.mockRestore();
      height.mockRestore();
    }
  }

  it("fills clips and markers with item.color by default", () => {
    const { fills, rects } = paint();
    expect(fills).toEqual(expect.arrayContaining(["#ff0000", "transparent", "#00ff00", "#0000ff"]));
    expect(fills).not.toContain("#c1b0b0");
    expect(fills).not.toContain("#3a4e00");
    expect(rects).toContain("#00ff00"); // marker stem
    expect(document.querySelector(".timeline-editor--neutral-items")).toBeNull();
  });

  it("paints neutral clips with --timeline-clip-bg and keeps item.color only as a top strip", () => {
    const { fills, rects } = paint("neutral");
    expect(fills.filter(color => color === "#c1b0b0")).toHaveLength(2);
    expect(fills).not.toContain("#ff0000");
    expect(fills).not.toContain("#00ff00");
    expect(fills).not.toContain("#0000ff");
    // One strip for the tinted clip, none for the transparent one; the marker stem uses the neutral token.
    expect(rects.filter(color => color === "#ff0000")).toHaveLength(1);
    expect(rects).not.toContain("transparent");
    expect(fills.filter(color => color === "#3a4e00")).toHaveLength(2);
    expect(rects).toContain("#3a4e00");
    expect(document.querySelector(".timeline-editor--neutral-items")).toBeTruthy();
  });

  it("leaves event cue color to CSS in neutral mode", () => {
    const data = source();
    data.getItems = () => [{ kind: "event-cue", id: timelineId<"cue">("event"), rowId, label: "Event", color: "#123456", time: 1, eventType: "host" }];
    const eventEditing = { selectedId: null, canEdit: () => true, onSelect: vi.fn(), onMove: vi.fn() };
    const view = render(<TimelineEditor dataSource={data} eventEditing={eventEditing} />);
    expect(screen.getByRole("button", { name: "Event Event" }).style.color).toBe("rgb(18, 52, 86)");
    view.rerender(<TimelineEditor dataSource={data} eventEditing={eventEditing} itemAppearance="neutral" />);
    expect(screen.getByRole("button", { name: "Event Event" }).style.color).toBe("");
  });
});

describe("row element hooks", () => {
  function rowSource(rows: import("../core/contracts").TimelineRow[]): TimelineDataSource {
    return { ...source(), getRowCount: () => rows.length, getRows: () => rows, getPlaybackTarget: () => null };
  }

  it("exposes the track color, row id, muted state and indent as CSS hooks", () => {
    const groupId = timelineId<"row">("group");
    const trackId = timelineId<"row">("track");
    render(<TimelineEditor dataSource={rowSource([
      { id: groupId, label: "Group", kind: "group", depth: 0, expanded: true },
      { id: trackId, label: "Track", kind: "track", depth: 2, color: "#a1b2c3", muted: true },
    ])} />);
    const group = document.querySelector<HTMLElement>(`.timeline-editor__row[data-row-id="${groupId}"]`)!;
    const track = document.querySelector<HTMLElement>(`.timeline-editor__row[data-row-id="${trackId}"]`)!;
    expect(track.style.getPropertyValue("--timeline-track-color")).toBe("#a1b2c3");
    expect(group.style.getPropertyValue("--timeline-track-color")).toBe("");
    expect(track.querySelector<HTMLElement>(".timeline-editor__row-color")!.getAttribute("style")).toBeNull();
    expect(track.classList.contains("is-muted")).toBe(true);
    expect(group.classList.contains("is-muted")).toBe(false);
    const indent = (row: HTMLElement) => row.querySelector<HTMLElement>(".timeline-editor__row-color + span")!.style.flex;
    expect(indent(track)).toBe("0 0 calc(var(--timeline-row-indent, 16px) * 2)");
    expect(indent(group)).toBe("0 0 calc(var(--timeline-row-indent, 16px) * 0)");
  });

  it("renders host disclosure icons in place of the built-in glyphs", () => {
    const groupId = timelineId<"row">("group");
    const rows = (expanded: boolean) => rowSource([{ id: groupId, label: "Group", kind: "group", depth: 0, expanded }]);
    const slots = { expandedIcon: <i data-testid="expanded" />, collapsedIcon: <i data-testid="collapsed" /> };
    const view = render(<TimelineEditor dataSource={rows(true)} onToggleRow={vi.fn()} slots={slots} />);
    const disclosure = () => document.querySelector(".timeline-editor__row-disclosure")!;
    expect(disclosure().querySelector("[data-testid=expanded]")).toBeTruthy();
    expect(disclosure().textContent).toBe("");
    view.rerender(<TimelineEditor dataSource={rows(false)} onToggleRow={vi.fn()} slots={slots} />);
    expect(disclosure().querySelector("[data-testid=collapsed]")).toBeTruthy();
    view.rerender(<TimelineEditor dataSource={rows(false)} onToggleRow={vi.fn()} />);
    expect(disclosure().textContent).toBe("▸");
    view.rerender(<TimelineEditor dataSource={rows(true)} slots={slots} />);
    expect(disclosure().querySelector("[data-testid=expanded]")).toBeTruthy();
  });
});
