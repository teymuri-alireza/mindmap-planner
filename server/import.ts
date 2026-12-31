import type { DatabaseSync } from 'node:sqlite';
import { placementShift } from './placement.ts';
import type { Box } from './placement.ts';

interface ImportTask extends Box {
  id: number;
  canvas_id?: number;
  area_id: number | null;
  title: string;
  description: string;
  status: string;
  priority: string;
  due_date: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

export interface Backup {
  version: 1 | 2 | 3;
  // Absent from files made before the expenses page existed.
  wallets?: { id: number; name: string }[];
  transactions?: { wallet_id: number; amount_cents: number; date: string; note: string; created_at: string }[];
  canvases?: { id: number; name: string }[];
  areas: { id: number; name: string; color: string }[];
  tasks: ImportTask[];
  links: { source_id: number; target_id: number; source_handle: string | null; target_handle: string | null }[];
}

export class ImportError extends Error {
  statusCode = 400;
}

const MAX_TITLE = 200;

/** Returns the title, or "title-2", "title-3"... if it is already taken. */
function uniqueTitle(title: string, taken: Set<string>): string {
  if (!title) return title; // Untitled tasks are not numbered.
  let candidate = title;
  for (let n = 2; taken.has(candidate); n++) {
    const suffix = `-${n}`;
    candidate = title.slice(0, MAX_TITLE - suffix.length) + suffix;
  }
  taken.add(candidate);
  return candidate;
}

/**
 * Wallets are matched by name. A transaction that is already in its wallet is skipped,
 * because adding money records twice would silently change the balance.
 */
function importWallets(db: DatabaseSync, backup: Backup) {
  const walletIds = new Map<number, number>();
  for (const wallet of backup.wallets ?? []) {
    const row =
      db.prepare('SELECT id FROM wallets WHERE name = ?').get(wallet.name) ??
      db.prepare('INSERT INTO wallets (name) VALUES (?) RETURNING id').get(wallet.name);
    walletIds.set(wallet.id, Number(row!.id));
  }

  const key = (walletId: number, t: { amount_cents: unknown; date: unknown; note: unknown; created_at: unknown }) =>
    JSON.stringify([walletId, t.amount_cents, t.date, t.note, t.created_at]);
  const existing = new Set(
    db.prepare('SELECT * FROM transactions').all().map((t) => key(Number(t.wallet_id), t as never)),
  );
  const insert = db.prepare(
    'INSERT INTO transactions (wallet_id, amount_cents, date, note, created_at) VALUES (?, ?, ?, ?, ?)',
  );

  let transactionsImported = 0;
  let transactionsSkipped = 0;
  for (const t of backup.transactions ?? []) {
    const walletId = walletIds.get(t.wallet_id);
    if (walletId === undefined) throw new ImportError('A transaction refers to a wallet that is not in the file.');
    if (existing.has(key(walletId, t))) {
      transactionsSkipped++;
    } else {
      insert.run(walletId, t.amount_cents, t.date, t.note, t.created_at);
      transactionsImported++;
    }
  }
  return { transactionsImported, transactionsSkipped };
}

/**
 * Adds the contents of a backup to the database without changing existing tasks.
 * Canvases and areas are matched by name and created when missing.
 * Must run inside a transaction.
 */
export function importBackup(db: DatabaseSync, backup: Backup) {
  // Version 1 backups were made before canvases existed; their tasks belong to "Main".
  const canvases = backup.version === 1 ? [{ id: 1, name: 'Main' }] : (backup.canvases ?? []);
  let canvasesCreated = 0;

  const canvasIds = new Map<number, number>();
  for (const canvas of canvases) {
    let row = db.prepare('SELECT id FROM canvases WHERE name = ?').get(canvas.name);
    if (!row) {
      // A version 1 file only needs "Main" if it actually has tasks.
      if (backup.version === 1 && !backup.tasks.length) continue;
      row = db.prepare('INSERT INTO canvases (name) VALUES (?) RETURNING id').get(canvas.name);
      canvasesCreated++;
    }
    canvasIds.set(canvas.id, Number(row!.id));
  }

  const areaIds = new Map<number, number>();
  for (const area of backup.areas) {
    const row =
      db.prepare('SELECT id FROM areas WHERE name = ?').get(area.name) ??
      db.prepare('INSERT INTO areas (name, color) VALUES (?, ?) RETURNING id').get(area.name, area.color);
    areaIds.set(area.id, Number(row!.id));
  }

  const titles = new Set(db.prepare('SELECT title FROM tasks').all().map((t) => String(t.title)));
  const insertTask = db.prepare(`
    INSERT INTO tasks (canvas_id, area_id, title, description, status, priority, due_date,
                       x, y, width, height, created_at, updated_at, completed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`);

  // Group by destination, so that each group can be placed clear of the existing tasks.
  const groups = new Map<number, ImportTask[]>();
  for (const task of backup.tasks) {
    const canvasId = canvasIds.get(backup.version === 1 ? 1 : task.canvas_id!);
    if (canvasId === undefined) throw new ImportError(`Task "${task.title}" refers to a canvas that is not in the file.`);
    const group = groups.get(canvasId);
    if (group) group.push(task);
    else groups.set(canvasId, [task]);
  }

  const taskIds = new Map<number, { id: number; canvasId: number }>();
  let renamed = 0;
  for (const [canvasId, group] of groups) {
    const present = db.prepare('SELECT x, y, width, height FROM tasks WHERE canvas_id = ?').all(canvasId);
    const shift = placementShift(group, present as unknown as Box[]);
    for (const task of group) {
      const title = uniqueTitle(task.title, titles);
      if (title !== task.title) renamed++;
      const row = insertTask.get(
        canvasId,
        task.area_id === null ? null : (areaIds.get(task.area_id) ?? null),
        title, task.description, task.status, task.priority, task.due_date,
        task.x, task.y + shift, task.width, task.height,
        task.created_at, task.updated_at, task.completed_at,
      );
      taskIds.set(task.id, { id: Number(row!.id), canvasId });
    }
  }

  const insertLink = db.prepare(
    'INSERT OR IGNORE INTO links (source_id, target_id, source_handle, target_handle) VALUES (?, ?, ?, ?)',
  );
  for (const link of backup.links) {
    const source = taskIds.get(link.source_id);
    const target = taskIds.get(link.target_id);
    // Skip links that could not have been created in the app.
    if (!source || !target || source.id === target.id || source.canvasId !== target.canvasId) continue;
    insertLink.run(source.id, target.id, link.source_handle, link.target_handle);
  }

  return { imported: backup.tasks.length, renamed, canvasesCreated, ...importWallets(db, backup) };
}
