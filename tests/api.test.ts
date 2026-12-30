import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { buildApp } from '../server/app.ts';

test('tasks and links: create, update, validate, delete', async (t) => {
  const app = buildApp({ dbPath: ':memory:' });
  t.after(() => app.close());

  const send = async (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object) => {
    const res = await app.inject({ method, url, payload });
    return { status: res.statusCode, body: res.body ? res.json() : null };
  };

  const board = (await send('GET', '/api/snapshot')).body;
  assert.equal(board.areas.length, 0);
  assert.deepEqual(board.canvases, [{ id: 1, name: 'Main' }]);
  const area = (await send('POST', '/api/areas', { name: 'Hacking', color: '#3ecf8e' })).body;

  const a = (await send('POST', '/api/tasks', { canvas_id: 1, title: 'Learn TCP/IP', area_id: area.id })).body;
  const b = (await send('POST', '/api/tasks', { canvas_id: 1, title: 'Write a port scanner' })).body;
  assert.ok(a.created_at);
  assert.equal(b.area_id, null);

  const done = (await send('PATCH', `/api/tasks/${a.id}`, { status: 'done' })).body;
  assert.ok(done.completed_at);
  const reopened = (await send('PATCH', `/api/tasks/${a.id}`, { status: 'todo', due_date: null })).body;
  assert.equal(reopened.completed_at, null);
  assert.equal(reopened.title, 'Learn TCP/IP');

  assert.equal((await send('PATCH', `/api/tasks/${a.id}`, { status: 'later' })).status, 400);
  assert.equal((await send('PATCH', `/api/tasks/${a.id}`, { title: null })).status, 400);
  assert.equal((await send('PATCH', `/api/tasks/${a.id}`, { due_date: 'tomorrow' })).status, 400);
  assert.equal((await send('PATCH', '/api/tasks/999', { title: 'x' })).status, 404);

  const link = { source_id: a.id, target_id: b.id, source_handle: 'right', target_handle: 'left' };
  assert.equal((await send('POST', '/api/links', link)).status, 201);
  assert.equal((await send('POST', '/api/links', link)).status, 409);
  assert.equal((await send('POST', '/api/links', { source_id: a.id, target_id: a.id })).status, 409);

  assert.equal((await send('DELETE', `/api/areas/${area.id}`)).status, 204);
  assert.equal((await send('GET', '/api/snapshot')).body.tasks[0].area_id, null);

  assert.equal((await send('DELETE', `/api/tasks/${a.id}`)).status, 204);
  assert.equal((await send('GET', '/api/snapshot')).body.links.length, 0);
});

test('canvases: move tasks, keep links within a group, delete', async (t) => {
  const app = buildApp({ dbPath: ':memory:' });
  t.after(() => app.close());
  const send = async (method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object) => {
    const res = await app.inject({ method, url, payload });
    return { status: res.statusCode, body: res.body ? res.json() : null };
  };

  const other = (await send('POST', '/api/canvases', { name: 'Workouts' })).body;
  const ids: number[] = [];
  for (const x of [0, 300, 600]) ids.push((await send('POST', '/api/tasks', { canvas_id: 1, x })).body.id);
  const resident = (await send('POST', '/api/tasks', { canvas_id: other.id, x: 0, y: 0 })).body;
  const [a, b, c] = ids;
  await send('POST', '/api/links', { source_id: a, target_id: b });
  await send('POST', '/api/links', { source_id: b, target_id: c });

  const moved = (await send('POST', '/api/tasks/move', { ids: [a, b], canvas_id: other.id })).body;
  assert.equal(moved.links.length, 1);
  assert.deepEqual([moved.links[0].source_id, moved.links[0].target_id], [a, b]);
  const first = moved.tasks.find((task: { id: number }) => task.id === a);
  assert.equal(first.canvas_id, other.id);
  assert.ok(first.y >= resident.y + resident.height, 'moved tasks must not cover existing ones');

  assert.equal((await send('POST', '/api/links', { source_id: a, target_id: c })).status, 409);
  assert.equal((await send('POST', '/api/tasks/move', { ids: [c], canvas_id: 99 })).status, 404);
  assert.equal((await send('POST', '/api/tasks/move', { ids: [c, 99], canvas_id: other.id })).status, 404);

  assert.equal((await send('DELETE', `/api/canvases/${other.id}`)).status, 204);
  const left = (await send('GET', '/api/snapshot')).body;
  assert.deepEqual(left.tasks.map((task: { id: number }) => task.id), [c]);
  assert.equal(left.links.length, 0);
  assert.equal((await send('DELETE', '/api/canvases/1')).status, 409);
});

test('upgrading a version 1 database keeps its data', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'planner-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'planner.db');

  // Only the columns the upgrade depends on.
  const old = new DatabaseSync(path);
  old.exec(`
    CREATE TABLE areas (id INTEGER PRIMARY KEY, name TEXT, color TEXT);
    CREATE TABLE tasks (id INTEGER PRIMARY KEY, title TEXT);
    CREATE TABLE links (id INTEGER PRIMARY KEY, source_id INTEGER, target_id INTEGER);
    INSERT INTO areas VALUES (1, 'Hacking', '#3ecf8e');
    INSERT INTO tasks VALUES (1, 'Keep me');
    PRAGMA user_version = 1;
  `);
  old.close();

  const app = buildApp({ dbPath: path });
  const board = (await app.inject('/api/snapshot')).json();
  await app.close();
  assert.equal(board.areas.length, 1);
  assert.deepEqual(board.tasks, [{ id: 1, title: 'Keep me', canvas_id: 1 }]);
});
