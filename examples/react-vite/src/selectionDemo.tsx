import { StrictMode, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { TimelineEditor, type TimelineSelectionEvent } from "@yohawing/timeline-editor";
import { createFixtureTimelineDataSource, createLocalPlaybackController, type TimelineKey } from "@yohawing/timeline-editor/core";
import "@yohawing/timeline-editor/styles.css";
import "./example.css";

/** Fake scene graph: the host owns selection and maps each node to one timeline row. */
const sceneNodes = [
  { id: "node-root", name: "Hero / root", rowId: "row-character" },
  { id: "node-body", name: "Hero / body", rowId: "row-body" },
  { id: "node-face", name: "Hero / face", rowId: "row-face" },
  { id: "node-camera", name: "Shot camera", rowId: "row-camera" },
] as const;

/** Additive clicks toggle here; a host may extend a range instead. */
function nextSelection(current: readonly string[], id: string | null, { additive }: TimelineSelectionEvent): string[] {
  if (id === null) return [];
  if (!additive) return [id];
  return current.includes(id) ? current.filter(value => value !== id) : [...current, id];
}

function SelectionExample() {
  const dataSource = useMemo(() => createFixtureTimelineDataSource(), []);
  const playbackController = useMemo(() => createLocalPlaybackController(12, 0), []);
  const [selectedNodes, setSelectedNodes] = useState<string[]>([]);
  const [selectedKeys, setSelectedKeys] = useState<TimelineKey[]>([]);
  const selectedRowIds = sceneNodes.filter(node => selectedNodes.includes(node.id)).map(node => node.rowId);
  const selectNode = (id: string | null, event: TimelineSelectionEvent) => setSelectedNodes(current => nextSelection(current, id, event));
  return (
    <main className="example-selection">
      <nav className="example-selection__scene" aria-label="Scene">
        {sceneNodes.map(node => (
          <button key={node.id} type="button" aria-pressed={selectedNodes.includes(node.id)}
            onClick={event => selectNode(node.id, { additive: event.ctrlKey || event.metaKey || event.shiftKey })}>{node.name}</button>
        ))}
        <output aria-label="Selected keys">{selectedKeys.length ? selectedKeys.map(key => `${key.id} @ ${key.time}s`).join(", ") : "No keys selected"}</output>
      </nav>
      <TimelineEditor
        dataSource={dataSource}
        playbackController={playbackController}
        showTitle={false}
        selectedRowIds={selectedRowIds}
        onSelectRow={(rowId, event) => {
          // Group rows have no scene node; leave the selection alone.
          const node = sceneNodes.find(item => item.rowId === rowId);
          if (rowId === null || node) selectNode(node?.id ?? null, event);
        }}
        selectedKeyIds={selectedKeys.map(key => key.id)}
        onSelectKey={(key, { additive }) => setSelectedKeys(current => key === null ? [] : !additive ? [key]
          : current.some(item => item.id === key.id) ? current.filter(item => item.id !== key.id) : [...current, key])}
      />
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode><SelectionExample /></StrictMode>);
