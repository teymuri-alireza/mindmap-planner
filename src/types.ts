import type { Node } from '@xyflow/react';

export type Status = 'todo' | 'doing' | 'done';
export type Priority = 'low' | 'medium' | 'high';

export interface Canvas {
  id: number;
  name: string;
}

export interface Area {
  id: number;
  name: string;
  color: string;
}

export interface Task {
  id: number;
  canvas_id: number;
  title: string;
  description: string;
  area_id: number | null;
  status: Status;
  priority: Priority;
  due_date: string | null;
  x: number;
  y: number;
  width: number;
  height: number;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

export interface Link {
  id: number;
  source_id: number;
  target_id: number;
  source_handle: string | null;
  target_handle: string | null;
}

export interface Snapshot {
  canvases: Canvas[];
  areas: Area[];
  tasks: Task[];
  links: Link[];
}

export type TaskNodeType = Node<{ task: Task; area?: Area; onToggleDone: (id: number) => void }, 'task'>;

export const STATUS_LABEL: Record<Status, string> = { todo: 'To do', doing: 'In progress', done: 'Done' };
export const PRIORITY_LABEL: Record<Priority, string> = { low: 'Low', medium: 'Medium', high: 'High' };
