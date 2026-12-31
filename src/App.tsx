import {
  Background,
  ConnectionMode,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  useEdgesState,
  useNodesState,
  useReactFlow,
} from '@xyflow/react';
import type { Connection, Edge, Viewport } from '@xyflow/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import { api } from './api.ts';
import { CanvasTabs } from './CanvasTabs.tsx';
import { SettingsDialog } from './SettingsDialog.tsx';
import { Sidebar } from './Sidebar.tsx';
import { TaskNode } from './TaskNode.tsx';
import { TaskPanel } from './TaskPanel.tsx';
import type { Area, Canvas, Link, Snapshot, Task, TaskNodeType } from './types.ts';
import { useTaskSaver } from './useTaskSaver.ts';

const nodeTypes = { task: TaskNode };

const toNode = (task: Task): TaskNodeType => ({
  id: String(task.id),
  type: 'task',
  position: { x: task.x, y: task.y },
  width: task.width,
  height: task.height,
  data: { task, onToggleDone: () => {} },
});

const toEdge = (link: Link): Edge => ({
  id: String(link.id),
  source: String(link.source_id),
  target: String(link.target_id),
  sourceHandle: link.source_handle,
  targetHandle: link.target_handle,
  markerEnd: { type: MarkerType.ArrowClosed },
});

const CANVAS_KEY = 'planner.canvas';

// Remembering the open canvas is only a convenience, so storage errors are ignored.
function rememberedCanvas(): number {
  try {
    return Number(localStorage.getItem(CANVAS_KEY));
  } catch {
    return 0;
  }
}

export function App() {
  const [nodes, setNodes, onNodesChange] = useNodesState<TaskNodeType>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [areas, setAreas] = useState<Area[]>([]);
  const [canvases, setCanvases] = useState<Canvas[]>([]);
  const [canvasId, setCanvasId] = useState<number | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const viewports = useRef(new Map<number, Viewport>());
  const [focusedArea, setFocusedArea] = useState<number | null>(null);
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const { save, discard, flush, state: saveState } = useTaskSaver();
  const { screenToFlowPosition, fitView, getViewport, setViewport } = useReactFlow();

  const report = useCallback((e: unknown) => setError(e instanceof Error ? e.message : String(e)), []);

  const loaded = canvasId !== null;

  const applySnapshot = useCallback(
    (snapshot: Snapshot) => {
      setCanvases(snapshot.canvases);
      setAreas(snapshot.areas);
      setNodes(snapshot.tasks.map(toNode));
      setEdges(snapshot.links.map(toEdge));
    },
    [setNodes, setEdges],
  );

  useEffect(() => {
    api.snapshot().then((snapshot) => {
      applySnapshot(snapshot);
      const last = rememberedCanvas();
      setCanvasId(snapshot.canvases.some((c) => c.id === last) ? last : snapshot.canvases[0].id);
    }, report);
  }, [applySnapshot, report]);

  // When switching canvas, return to where the user last was on it.
  useEffect(() => {
    if (canvasId === null) return;
    try {
      localStorage.setItem(CANVAS_KEY, String(canvasId));
    } catch {
      // Not essential.
    }
    const frame = requestAnimationFrame(() => {
      const viewport = viewports.current.get(canvasId);
      if (viewport) void setViewport(viewport);
      else void setViewport({ x: 0, y: 0, zoom: 1 }).then(() => fitView({ maxZoom: 1, padding: 0.2 }));
    });
    return () => cancelAnimationFrame(frame);
  }, [canvasId, fitView, setViewport]);

  const clearSelection = useCallback(() => {
    setNodes((current) => current.map((n) => (n.selected ? { ...n, selected: false } : n)));
    setEdges((current) => current.map((e) => (e.selected ? { ...e, selected: false } : e)));
    setOpenId(null);
  }, [setNodes, setEdges]);

  const switchCanvas = (id: number) => {
    if (id === canvasId) return;
    if (canvasId !== null) viewports.current.set(canvasId, getViewport());
    clearSelection();
    setCanvasId(id);
  };

  // Persist position and size once a drag or resize has finished.
  useEffect(() => {
    let changed = false;
    const next = nodes.map((node) => {
      if (node.dragging || node.resizing) return node;
      const { task } = node.data;
      const { x, y } = node.position;
      const width = node.width ?? task.width;
      const height = node.height ?? task.height;
      if (x === task.x && y === task.y && width === task.width && height === task.height) return node;
      changed = true;
      save(task.id, { x, y, width, height });
      return { ...node, data: { ...node.data, task: { ...task, x, y, width, height } } };
    });
    if (changed) setNodes(next);
  }, [nodes, setNodes, save]);

  const editTask = useCallback(
    (id: number, patch: Partial<Task>) => {
      setNodes((current) =>
        current.map((node) => {
          if (node.data.task.id !== id) return node;
          const task = { ...node.data.task, ...patch };
          if (patch.status && patch.status !== node.data.task.status) {
            task.completed_at = patch.status === 'done' ? new Date().toISOString() : null;
          }
          return { ...node, data: { ...node.data, task } };
        }),
      );
      save(id, patch);
    },
    [setNodes, save],
  );

  const canvasNodes = useMemo(() => nodes.filter((n) => n.data.task.canvas_id === canvasId), [nodes, canvasId]);
  const canvasEdges = useMemo(() => {
    const ids = new Set(canvasNodes.map((n) => n.id));
    return edges.filter((e) => ids.has(e.source) && ids.has(e.target));
  }, [canvasNodes, edges]);
  const tasks = useMemo(() => canvasNodes.map((n) => n.data.task), [canvasNodes]);
  const selectedIds = canvasNodes.filter((n) => n.selected).map((n) => n.data.task.id);

  const toggleDone = useCallback(
    (id: number) => {
      const task = tasks.find((t) => t.id === id);
      if (task) editTask(id, { status: task.status === 'done' ? 'todo' : 'done' });
    },
    [tasks, editTask],
  );

  // Attach area colors and dim boxes that do not match the current filter.
  const visibleNodes = useMemo(() => {
    const query = search.trim().toLowerCase();
    return canvasNodes.map((node) => {
      const { task } = node.data;
      const matches =
        (focusedArea === null || task.area_id === focusedArea) &&
        (!query || `${task.title}\n${task.description}`.toLowerCase().includes(query));
      return {
        ...node,
        className: matches ? '' : 'dimmed',
        data: { task, area: areas.find((a) => a.id === task.area_id), onToggleDone: toggleDone },
      };
    });
  }, [canvasNodes, areas, focusedArea, search, toggleDone]);

  const addTask = useCallback(
    async (screen: { x: number; y: number }) => {
      if (canvasId === null) return;
      const { x, y } = screenToFlowPosition(screen);
      try {
        const task = await api.createTask({ canvas_id: canvasId, x: x - 120, y: y - 70, area_id: focusedArea });
        setNodes((current) => [
          ...current.map((n) => ({ ...n, selected: false })),
          { ...toNode(task), selected: true },
        ]);
        setOpenId(String(task.id));
      } catch (e) {
        report(e);
      }
    },
    [canvasId, focusedArea, screenToFlowPosition, setNodes, report],
  );

  const addAtCenter = () => {
    const box = document.querySelector('.canvas')!.getBoundingClientRect();
    // Offset each new box a little so they do not stack exactly on top of each other.
    const offset = (canvasNodes.length % 6) * 24;
    void addTask({ x: box.x + box.width / 2 + offset, y: box.y + box.height / 2 + offset });
  };

  const onDoubleClick = (event: MouseEvent) => {
    if ((event.target as HTMLElement).classList.contains('react-flow__pane')) {
      void addTask({ x: event.clientX, y: event.clientY });
    }
  };

  const onConnect = useCallback(
    async (c: Connection) => {
      try {
        const link = await api.createLink({
          source_id: Number(c.source),
          target_id: Number(c.target),
          source_handle: c.sourceHandle ?? null,
          target_handle: c.targetHandle ?? null,
        });
        setEdges((current) => [...current, toEdge(link)]);
      } catch (e) {
        report(e);
      }
    },
    [setEdges, report],
  );

  const removeTask = async (id: string) => {
    const task = tasks.find((t) => String(t.id) === id);
    if (!task || !window.confirm(`Delete "${task.title || 'Untitled'}"?`)) return;
    try {
      discard(task.id);
      await api.deleteTask(task.id);
      setNodes((current) => current.filter((n) => n.id !== id));
      setEdges((current) => current.filter((e) => e.source !== id && e.target !== id));
      setOpenId(null);
    } catch (e) {
      report(e);
    }
  };

  const openTask = tasks.find((t) => String(t.id) === openId);

  const addCanvas = async () => {
    const name = window.prompt('Name of the new canvas')?.trim();
    if (!name) return;
    try {
      const canvas = await api.createCanvas(name.slice(0, 60));
      setCanvases((current) => [...current, canvas]);
      switchCanvas(canvas.id);
    } catch (e) {
      report(e);
    }
  };

  const renameCanvas = async (canvas: Canvas) => {
    const name = window.prompt('Rename canvas', canvas.name)?.trim();
    if (!name || name === canvas.name) return;
    try {
      const renamed = await api.renameCanvas(canvas.id, name.slice(0, 60));
      setCanvases((current) => current.map((c) => (c.id === renamed.id ? renamed : c)));
    } catch (e) {
      report(e);
    }
  };

  const deleteCanvas = async (canvas: Canvas) => {
    const count = tasks.length;
    const warning = count ? ` and its ${count} task${count === 1 ? '' : 's'}` : '';
    if (!window.confirm(`Delete the canvas "${canvas.name}"${warning}? This cannot be undone.`)) return;
    try {
      await api.deleteCanvas(canvas.id);
      const gone = new Set(canvasNodes.map((n) => n.id));
      gone.forEach((id) => discard(Number(id)));
      setNodes((current) => current.filter((n) => !gone.has(n.id)));
      setEdges((current) => current.filter((e) => !gone.has(e.source) && !gone.has(e.target)));
      const remaining = canvases.filter((c) => c.id !== canvas.id);
      setCanvases(remaining);
      viewports.current.delete(canvas.id);
      setOpenId(null);
      setCanvasId(remaining[0].id);
    } catch (e) {
      report(e);
    }
  };

  const moveTasks = async (ids: number[], target: number) => {
    if (target === canvasId) return;
    const moving = new Set(ids.map(String));
    const lost = canvasEdges.filter((e) => moving.has(e.source) !== moving.has(e.target)).length;
    const links = lost === 1 ? '1 link' : `${lost} links`;
    if (lost && !window.confirm(`Moving will remove ${links} to tasks that stay on this canvas. Continue?`)) return;
    try {
      // Save pending edits first, so they cannot overwrite the new position afterwards.
      if (!(await flush())) throw new Error('Some changes are not saved yet. Try moving again in a moment.');
      applySnapshot(await api.moveTasks(ids, target));
      // Show the whole destination next time, including the tasks that just arrived.
      viewports.current.delete(target);
      setOpenId(null);
    } catch (e) {
      report(e);
    }
  };

  const addArea = async (name: string, color: string) => {
    try {
      const area = await api.createArea({ name, color });
      setAreas((current) => [...current, area]);
      return true;
    } catch (e) {
      report(e);
      return false;
    }
  };

  const updateArea = (id: number, patch: Partial<Area>) => {
    setAreas((current) => current.map((a) => (a.id === id ? { ...a, ...patch } : a)));
    api.updateArea(id, patch).catch(report);
  };

  const deleteArea = async (area: Area) => {
    if (!window.confirm(`Delete the area "${area.name}"? Its tasks are kept without an area.`)) return;
    try {
      await api.deleteArea(area.id);
      setAreas((current) => current.filter((a) => a.id !== area.id));
      setNodes((current) =>
        current.map((n) =>
          n.data.task.area_id === area.id
            ? { ...n, data: { ...n.data, task: { ...n.data.task, area_id: null } } }
            : n,
        ),
      );
      setFocusedArea((f) => (f === area.id ? null : f));
    } catch (e) {
      report(e);
    }
  };

  // Both directions save pending edits first, so the data is complete.
  const saveAll = async () => {
    if (!(await flush())) throw new Error('Some changes are not saved yet. Try again in a moment.');
  };

  const exportData = async () => {
    await saveAll();
    const link = document.createElement('a');
    link.href = '/api/export';
    link.download = '';
    link.click();
  };

  const importData = async (file: File) => {
    if (file.size > 20 * 1024 * 1024) throw new Error('The file is larger than 20 MB.');
    let backup: { tasks?: unknown; transactions?: unknown };
    try {
      backup = JSON.parse(await file.text());
    } catch {
      throw new Error('This file is not valid JSON.');
    }
    if (!Array.isArray(backup?.tasks)) throw new Error('This file is not a planner export.');
    const count = backup.tasks.length;
    const records = Array.isArray(backup.transactions) ? backup.transactions.length : 0;
    if (!window.confirm(`Import from "${file.name}"? Tasks: ${count}. Money records: ${records}.`)) return null;

    await saveAll();
    const result = await api.importBackup(backup);
    applySnapshot(result.snapshot);
    viewports.current.clear();
    requestAnimationFrame(() => void fitView({ maxZoom: 1, padding: 0.2 }));
    return (
      `Tasks imported: ${result.imported}. Renamed: ${result.renamed}. Canvases created: ${result.canvasesCreated}. ` +
      `Money records imported: ${result.transactionsImported}. Already present: ${result.transactionsSkipped}.`
    );
  };

  return (
    <div className="app">
      <header className="topbar">
        <h1>Mindmap Planner</h1>
        <button className="primary" onClick={addAtCenter} disabled={!loaded}>+ New task</button>
        <input type="search" placeholder="Search tasks" value={search} onChange={(e) => setSearch(e.target.value)} />
        <span className={`save-state ${saveState}`}>
          {{ saved: 'All changes saved', saving: 'Saving…', error: 'Save failed' }[saveState]}
        </span>
        <button
          disabled={!loaded}
          onClick={() => {
            clearSelection();
            setSettingsOpen(true);
          }}
        >
          ⚙ Settings
        </button>
        <a
          className="button"
          href="/expenses"
          onClick={async (event) => {
            // Leave modified clicks (such as "open in a new tab") to the browser.
            if (event.ctrlKey || event.metaKey || event.shiftKey) return;
            event.preventDefault();
            if (await flush()) window.location.assign('/expenses');
            else report('Some changes are not saved yet. Try again in a moment.');
          }}
        >
          Expenses
        </a>
      </header>
      {settingsOpen && (
        <SettingsDialog onExport={exportData} onImport={importData} onClose={() => setSettingsOpen(false)} />
      )}
      {error && (
        <div className="error" role="alert">
          {error} <button onClick={() => setError('')}>Dismiss</button>
        </div>
      )}
      <main>
        <Sidebar
          areas={areas}
          tasks={tasks}
          focused={focusedArea}
          onFocus={setFocusedArea}
          onAdd={addArea}
          onUpdate={updateArea}
          onDelete={deleteArea}
        />
        <section className="workspace">
          <CanvasTabs
            canvases={canvases}
            current={canvasId}
            onSelect={switchCanvas}
            onAdd={() => void addCanvas()}
            onRename={(c) => void renameCanvas(c)}
            onDelete={(c) => void deleteCanvas(c)}
          />
          <div className="canvas" onDoubleClick={onDoubleClick}>
            <ReactFlow
              nodes={visibleNodes}
              edges={canvasEdges}
              nodeTypes={nodeTypes}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onNodeClick={(_, node) => setOpenId(node.id)}
              onPaneClick={() => setOpenId(null)}
              onConnect={onConnect}
              onBeforeDelete={async ({ nodes: doomed, edges: doomedEdges }) => {
                if (!doomed.length) return true;
                const label = doomed.length === 1 ? 'this task' : `these ${doomed.length} tasks`;
                return window.confirm(`Delete ${label}?`) ? { nodes: doomed, edges: doomedEdges } : false;
              }}
              onDelete={({ nodes: removed, edges: removedEdges }) => {
                const gone = new Set(removed.map((n) => n.id));
                for (const node of removed) {
                  discard(Number(node.id));
                  api.deleteTask(Number(node.id)).catch(report);
                }
                // Links of deleted tasks are removed by the database itself.
                for (const edge of removedEdges) {
                  if (!gone.has(edge.source) && !gone.has(edge.target)) api.deleteLink(Number(edge.id)).catch(report);
                }
                if (openId && gone.has(openId)) setOpenId(null);
              }}
              deleteKeyCode={['Delete', 'Backspace']}
              connectionMode={ConnectionMode.Loose}
              connectionRadius={30}
              zoomOnDoubleClick={false}
              minZoom={0.1}
            >
              <Background gap={24} />
              <Controls />
              <MiniMap pannable zoomable nodeColor={(n) => (n as TaskNodeType).data.area?.color ?? '#6b7280'} />
            </ReactFlow>
            {selectedIds.length > 1 && canvases.length > 1 && (
              <div className="selection-bar">
                {selectedIds.length} tasks selected
                <select value="" onChange={(e) => void moveTasks(selectedIds, Number(e.target.value))} aria-label="Move selected tasks">
                  <option value="" disabled>Move to…</option>
                  {canvases.filter((c) => c.id !== canvasId).map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
            )}
            {loaded && !canvasNodes.length && <div className="empty">Double-click anywhere to create your first task.</div>}
          </div>
        </section>
        {openTask && (
          <TaskPanel
            key={openTask.id}
            task={openTask}
            areas={areas}
            canvases={canvases}
            onMove={(target) => void moveTasks([openTask.id], target)}
            onChange={(patch) => editTask(openTask.id, patch)}
            onDelete={() => void removeTask(String(openTask.id))}
            onClose={() => setOpenId(null)}
          />
        )}
      </main>
    </div>
  );
}
