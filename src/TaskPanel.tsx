import { PRIORITY_LABEL, STATUS_LABEL } from './types.ts';
import type { Area, Canvas, Priority, Status, Task } from './types.ts';

interface Props {
  task: Task;
  areas: Area[];
  canvases: Canvas[];
  onMove: (canvasId: number) => void;
  onChange: (patch: Partial<Task>) => void;
  onDelete: () => void;
  onClose: () => void;
}

export function TaskPanel({ task, areas, canvases, onMove, onChange, onDelete, onClose }: Props) {
  return (
    <aside className="panel">
      <header>
        <h2>Task details</h2>
        <button onClick={onClose} aria-label="Close">✕</button>
      </header>
      <label>
        Title
        <input
          // Focus the title of a freshly created task.
          autoFocus={task.title === ''}
          value={task.title}
          maxLength={200}
          onChange={(e) => onChange({ title: e.target.value })}
        />
      </label>
      <label>
        Description
        <textarea
          rows={10}
          value={task.description}
          maxLength={20000}
          onChange={(e) => onChange({ description: e.target.value })}
        />
      </label>
      <label>
        Canvas
        <select value={task.canvas_id} onChange={(e) => onMove(Number(e.target.value))}>
          {canvases.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
      </label>
      <label>
        Area
        <select
          value={task.area_id ?? ''}
          onChange={(e) => onChange({ area_id: e.target.value ? Number(e.target.value) : null })}
        >
          <option value="">No area</option>
          {areas.map((a) => (
            <option key={a.id} value={a.id}>{a.name}</option>
          ))}
        </select>
      </label>
      <label>
        Status
        <select value={task.status} onChange={(e) => onChange({ status: e.target.value as Status })}>
          {Object.entries(STATUS_LABEL).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
      </label>
      <label>
        Priority
        <select value={task.priority} onChange={(e) => onChange({ priority: e.target.value as Priority })}>
          {Object.entries(PRIORITY_LABEL).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
      </label>
      <label>
        Due date
        <input type="date" value={task.due_date ?? ''} onChange={(e) => onChange({ due_date: e.target.value || null })} />
      </label>
      <dl>
        <dt>Created</dt>
        <dd>{new Date(task.created_at).toLocaleString()}</dd>
        {task.completed_at && (
          <>
            <dt>Completed</dt>
            <dd>{new Date(task.completed_at).toLocaleString()}</dd>
          </>
        )}
      </dl>
      <button className="danger" onClick={onDelete}>Delete task</button>
    </aside>
  );
}
