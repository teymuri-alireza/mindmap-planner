import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from './api.ts';
import type { Task } from './types.ts';

export type SaveState = 'saved' | 'saving' | 'error';

/**
 * Collects edits per task and writes them shortly after the user pauses.
 * Requests run one at a time, so an older value can never overwrite a newer one.
 * Failed writes stay queued and are retried.
 */
export function useTaskSaver() {
  const pending = useRef(new Map<number, Partial<Task>>());
  const timer = useRef<number | undefined>(undefined);
  const running = useRef(false);
  const [state, setState] = useState<SaveState>('saved');

  const flush = useCallback(async () => {
    window.clearTimeout(timer.current);
    if (running.current) return;
    running.current = true;
    while (pending.current.size) {
      const [id, patch] = pending.current.entries().next().value!;
      pending.current.delete(id);
      try {
        await api.updateTask(id, patch);
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) continue; // The task was deleted.
        // A rejected value (4xx) would fail forever, so only retry other errors.
        const rejected = error instanceof ApiError && error.status < 500;
        if (!rejected) pending.current.set(id, { ...patch, ...pending.current.get(id) });
        setState('error');
        running.current = false;
        if (pending.current.size) timer.current = window.setTimeout(flush, 3000);
        return;
      }
    }
    running.current = false;
    setState('saved');
  }, []);

  const save = useCallback(
    (id: number, patch: Partial<Task>) => {
      pending.current.set(id, { ...pending.current.get(id), ...patch });
      setState('saving');
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(flush, 400);
    },
    [flush],
  );

  const discard = useCallback((id: number) => void pending.current.delete(id), []);

  useEffect(() => {
    const onHide = () => void flush();
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (pending.current.size || running.current) {
        void flush();
        event.preventDefault();
      }
    };
    window.addEventListener('pagehide', onHide);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('pagehide', onHide);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [flush]);

  return { save, discard, state };
}
