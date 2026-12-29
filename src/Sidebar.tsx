import { useState } from 'react';
import type { Area, Task } from './types.ts';

interface Props {
  areas: Area[];
  tasks: Task[];
  focused: number | null;
  onFocus: (id: number | null) => void;
  onAdd: (name: string, color: string) => Promise<boolean>;
  onUpdate: (id: number, patch: Partial<Area>) => void;
  onDelete: (area: Area) => void;
}

export function Sidebar({ areas, tasks, focused, onFocus, onAdd, onUpdate, onDelete }: Props) {
  const [name, setName] = useState('');
  const [color, setColor] = useState('#eab308');

  const progress = (list: Task[]) => `${list.filter((t) => t.status === 'done').length}/${list.length}`;

  return (
    <nav className="sidebar">
      <h2>Areas</h2>
      <button className={`area ${focused === null ? 'active' : ''}`} onClick={() => onFocus(null)}>
        <span className="name">All tasks</span>
        <span className="count">{progress(tasks)}</span>
      </button>
      {areas.map((area) => (
        <div key={area.id} className="area-row">
          <input
            type="color"
            value={area.color}
            onChange={(e) => onUpdate(area.id, { color: e.target.value })}
            aria-label={`Color of ${area.name}`}
          />
          <button
            className={`area ${focused === area.id ? 'active' : ''}`}
            onClick={() => onFocus(focused === area.id ? null : area.id)}
          >
            <span className="name">{area.name}</span>
            <span className="count">{progress(tasks.filter((t) => t.area_id === area.id))}</span>
          </button>
          <button className="icon" onClick={() => onDelete(area)} aria-label={`Delete ${area.name}`}>✕</button>
        </div>
      ))}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (name.trim() && (await onAdd(name.trim(), color))) setName('');
        }}
      >
        <input type="color" value={color} onChange={(e) => setColor(e.target.value)} aria-label="New area color" />
        <input value={name} maxLength={60} placeholder="New area" onChange={(e) => setName(e.target.value)} />
        <button type="submit">Add</button>
      </form>
      <p className="hint">
        Double-click the canvas to add a task.<br />
        Drag from a dot to another box to link them.<br />
        Select a box or link and press Delete to remove it.
      </p>
    </nav>
  );
}
