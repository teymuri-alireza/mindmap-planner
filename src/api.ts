import type { Area, Board, Link, Task } from './types.ts';

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    // Lets an in-flight save finish if the tab is closed.
    keepalive: method === 'PATCH',
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new ApiError(data?.error ?? `Request failed (${response.status})`, response.status);
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export const api = {
  board: () => request<Board>('GET', '/api/board'),
  createTask: (task: Partial<Task>) => request<Task>('POST', '/api/tasks', task),
  updateTask: (id: number, patch: Partial<Task>) => request<Task>('PATCH', `/api/tasks/${id}`, patch),
  deleteTask: (id: number) => request<void>('DELETE', `/api/tasks/${id}`),
  createArea: (area: Omit<Area, 'id'>) => request<Area>('POST', '/api/areas', area),
  updateArea: (id: number, patch: Partial<Area>) => request<Area>('PATCH', `/api/areas/${id}`, patch),
  deleteArea: (id: number) => request<void>('DELETE', `/api/areas/${id}`),
  createLink: (link: Omit<Link, 'id'>) => request<Link>('POST', '/api/links', link),
  deleteLink: (id: number) => request<void>('DELETE', `/api/links/${id}`),
};
