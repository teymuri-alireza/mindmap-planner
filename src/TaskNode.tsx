import { Handle, NodeResizer, Position } from '@xyflow/react';
import type { NodeProps } from '@xyflow/react';
import { memo } from 'react';
import { PRIORITY_LABEL, STATUS_LABEL } from './types.ts';
import type { TaskNodeType } from './types.ts';

const sides = [Position.Top, Position.Right, Position.Bottom, Position.Left];

export const TaskNode = memo(function TaskNode({ data, selected }: NodeProps<TaskNodeType>) {
  const { task, area, onToggleDone } = data;
  const done = task.status === 'done';
  const today = new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD in local time
  const overdue = !done && task.due_date !== null && task.due_date < today;

  return (
    <div
      className={`task ${task.status} ${selected ? 'selected' : ''}`}
      style={{ borderTopColor: area?.color ?? '#6b7280' }}
    >
      <NodeResizer isVisible={selected} minWidth={180} minHeight={100} maxWidth={2000} maxHeight={2000} />
      {sides.map((side) => (
        <Handle key={side} id={side} type="source" position={side} />
      ))}
      <div className="task-head">
        <input
          type="checkbox"
          className="nodrag"
          checked={done}
          onChange={() => onToggleDone(task.id)}
          aria-label="Mark as done"
        />
        <span className="task-title">{task.title || 'Untitled'}</span>
      </div>
      <p className="task-description">{task.description}</p>
      <div className="task-meta">
        {area && <span style={{ color: area.color }}>{area.name}</span>}
        <span>{STATUS_LABEL[task.status]}</span>
        {task.priority !== 'medium' && (
          <span className={`priority-${task.priority}`}>{PRIORITY_LABEL[task.priority]}</span>
        )}
      </div>
      <div className="task-meta dates">
        <span>Created {new Date(task.created_at).toLocaleDateString()}</span>
        {task.due_date && <span className={overdue ? 'overdue' : ''}>Due {task.due_date}</span>}
      </div>
    </div>
  );
});
