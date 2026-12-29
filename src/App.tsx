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
import type { Connection, Edge } from '@xyflow/react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { MouseEvent } from 'react';
import { api } from './api.ts';
import { Sidebar } from './Sidebar.tsx';
import { TaskNode } from './TaskNode.tsx';
import { TaskPanel } from './TaskPanel.tsx';
import type { Area, Link, Task, TaskNodeType } from './types.ts';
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

export function App() {
  const [nodes, setNodes, onNodesChange] = useNodesState<TaskNodeType>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [areas, setAreas] = useState<Area[]>([]);
  const [focusedArea, setFocusedArea] = useState<number | null>(null);
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const { save, discard, state: saveState } = useTaskSaver();
  const { screenToFlowPosition, fitView } = useReactFlow();

  const report = useCallback((e: unknown) => setError(e instanceof Error ? e.message : String(e)), []);

  useEffect(() => {
    api.board().then((board) => {
      setAreas(board.areas);
      setNodes(board.tasks.map(toNode));
      setEdges(board.links.map(toEdge));
      setLoaded(true);
      requestAnimationFrame(() => void fitView({ maxZoom: 1, padding: 0.2 }));
    }, report);
  }, [setNodes, setEdges, fitView, report]);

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

  const tasks = useMemo(() => nodes.map((n) => n.data.task), [nodes]);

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
    return nodes.map((node) => {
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
  }, [nodes, areas, focusedArea, search, toggleDone]);

  const addTask = useCallback(
    async (screen: { x: number; y: number }) => {
      if (!loaded) return;
      const { x, y } = screenToFlowPosition(screen);
      try {
        const task = await api.createTask({ x: x - 120, y: y - 70, area_id: focusedArea });
        setNodes((current) => [
          ...current.map((n) => ({ ...n, selected: false })),
          { ...toNode(task), selected: true },
        ]);
        setOpenId(String(task.id));
      } catch (e) {
        report(e);
      }
    },
    [loaded, focusedArea, screenToFlowPosition, setNodes, report],
  );

  const addAtCenter = () => {
    const box = document.querySelector('.canvas')!.getBoundingClientRect();
    // Offset each new box a little so they do not stack exactly on top of each other.
    const offset = (nodes.length % 6) * 24;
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

  return (
    <div className="app">
      <header className="topbar">
        <h1>Mindmap Planner</h1>
        <button className="primary" onClick={addAtCenter} disabled={!loaded}>+ New task</button>
        <input type="search" placeholder="Search tasks" value={search} onChange={(e) => setSearch(e.target.value)} />
        <span className={`save-state ${saveState}`}>
          {{ saved: 'All changes saved', saving: 'Saving…', error: 'Save failed' }[saveState]}
        </span>
        <a href="/api/export" download>Export backup</a>
      </header>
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
        <div className="canvas" onDoubleClick={onDoubleClick}>
          <ReactFlow
            nodes={visibleNodes}
            edges={edges}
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
          {loaded && !nodes.length && <div className="empty">Double-click anywhere to create your first task.</div>}
        </div>
        {openTask && (
          <TaskPanel
            key={openTask.id}
            task={openTask}
            areas={areas}
            onChange={(patch) => editTask(openTask.id, patch)}
            onDelete={() => void removeTask(String(openTask.id))}
            onClose={() => setOpenId(null)}
          />
        )}
      </main>
    </div>
  );
}
