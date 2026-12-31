import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * Schema migrations, applied in order. To change the schema, APPEND a new entry;
 * never edit an existing one, so that existing databases upgrade safely.
 */
const migrations = [
  `
  CREATE TABLE areas (
    id    INTEGER PRIMARY KEY,
    name  TEXT NOT NULL UNIQUE,
    color TEXT NOT NULL
  );

  CREATE TABLE tasks (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    title        TEXT    NOT NULL DEFAULT '',
    description  TEXT    NOT NULL DEFAULT '',
    area_id      INTEGER REFERENCES areas(id) ON DELETE SET NULL,
    status       TEXT    NOT NULL DEFAULT 'todo'   CHECK (status IN ('todo','doing','done')),
    priority     TEXT    NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high')),
    due_date     TEXT,
    x            REAL    NOT NULL DEFAULT 0,
    y            REAL    NOT NULL DEFAULT 0,
    width        REAL    NOT NULL DEFAULT 240,
    height       REAL    NOT NULL DEFAULT 140,
    created_at   TEXT    NOT NULL,
    updated_at   TEXT    NOT NULL,
    completed_at TEXT
  );

  CREATE TABLE links (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    source_id     INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    target_id     INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    source_handle TEXT,
    target_handle TEXT,
    UNIQUE (source_id, target_id),
    CHECK (source_id <> target_id)
  );
  `,
  // 2: multiple canvases. Existing tasks are placed on a canvas called "Main".
  `
  CREATE TABLE canvases (
    id   INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE
  );
  INSERT INTO canvases (id, name) VALUES (1, 'Main');

  ALTER TABLE tasks ADD COLUMN canvas_id INTEGER REFERENCES canvases(id) ON DELETE CASCADE;
  UPDATE tasks SET canvas_id = 1;
  CREATE INDEX tasks_canvas ON tasks(canvas_id);
  `,
  // 3: wallets and their deposits and withdrawals.
  `
  CREATE TABLE wallets (
    id   INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE
  );

  CREATE TABLE transactions (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    wallet_id    INTEGER NOT NULL REFERENCES wallets(id) ON DELETE CASCADE,
    amount_cents INTEGER NOT NULL CHECK (amount_cents <> 0),
    date         TEXT    NOT NULL,
    note         TEXT    NOT NULL DEFAULT '',
    created_at   TEXT    NOT NULL
  );
  CREATE INDEX transactions_wallet ON transactions(wallet_id);
  `,
];

export function openDatabase(path: string): DatabaseSync {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');

  const { user_version } = db.prepare('PRAGMA user_version').get() as { user_version: number };
  for (let v = user_version; v < migrations.length; v++) {
    db.exec(`BEGIN; ${migrations[v]}; PRAGMA user_version = ${v + 1}; COMMIT;`);
  }
  return db;
}
