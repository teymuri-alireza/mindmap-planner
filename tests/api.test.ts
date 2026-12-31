import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { buildApp } from '../server/app.ts';
import { formatAmount, parseAmount } from '../src/money.ts';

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

test('import: round trip, new canvases, numbered titles, all or nothing', async (t) => {
  const source = buildApp({ dbPath: ':memory:' });
  const target = buildApp({ dbPath: ':memory:' });
  t.after(() => Promise.all([source.close(), target.close()]));
  const post = async (app: typeof source, url: string, payload: object) => {
    const res = await app.inject({ method: 'POST', url, payload });
    return { status: res.statusCode, body: res.json() };
  };

  const area = (await post(source, '/api/areas', { name: 'Hacking', color: '#3ecf8e' })).body;
  const gym = (await post(source, '/api/canvases', { name: 'Gym' })).body;
  const a = (await post(source, '/api/tasks', { canvas_id: gym.id, title: 'Squats', area_id: area.id, status: 'done' })).body;
  const b = (await post(source, '/api/tasks', { canvas_id: gym.id, title: 'Squats', x: 400 })).body;
  await post(source, '/api/links', { source_id: a.id, target_id: b.id });
  const backup = (await source.inject('/api/export')).json();

  const first = (await post(target, '/api/import', backup)).body;
  assert.deepEqual([first.imported, first.renamed, first.canvasesCreated], [2, 1, 1]);
  const [one, two] = first.snapshot.tasks;
  assert.deepEqual([one.title, two.title], ['Squats', 'Squats-2']);
  assert.equal(one.created_at, a.created_at);
  assert.equal(one.completed_at, a.completed_at);
  assert.equal(first.snapshot.areas[0].name, 'Hacking');
  assert.equal(one.area_id, first.snapshot.areas[0].id);

  const second = (await post(target, '/api/import', backup)).body;
  assert.deepEqual([second.renamed, second.canvasesCreated], [2, 0]);
  assert.deepEqual(second.snapshot.tasks.map((x: { title: string }) => x.title), ['Squats', 'Squats-2', 'Squats-3', 'Squats-4']);
  assert.equal(second.snapshot.areas.length, 1);
  assert.equal(second.snapshot.links.length, 2);
  assert.ok(second.snapshot.tasks[2].y >= one.y + one.height, 'imported tasks must not cover existing ones');

  // A bad reference rolls everything back, including canvases created on the way.
  const broken = structuredClone(backup);
  broken.canvases.push({ id: 50, name: 'Never' });
  broken.tasks[1].canvas_id = 99;
  assert.equal((await post(target, '/api/import', broken)).status, 400);
  assert.equal((await post(target, '/api/import', { version: 2, tasks: 'no' })).status, 400);
  assert.equal((await post(target, '/api/import', { ...backup, canvases: undefined })).status, 400);
  const after = (await target.inject('/api/snapshot')).json();
  assert.equal(after.tasks.length, 4);
  assert.equal(after.canvases.length, 2);

  // Version 1 files have no canvases; their tasks go to "Main".
  const { canvases: _, wallets: _w, transactions: _t, ...old } = structuredClone(backup);
  old.version = 1;
  for (const task of old.tasks) delete task.canvas_id;
  const legacy = (await post(target, '/api/import', old)).body;
  assert.equal(legacy.snapshot.tasks.at(-1).canvas_id, 1);
});

test('amounts are read exactly', () => {
  assert.equal(parseAmount('12'), 1200);
  assert.equal(parseAmount(' 0.5 '), 50);
  assert.equal(parseAmount('19.99'), 1999);
  assert.equal(parseAmount('1,250,000.05'), 125000005);
  for (const bad of ['', '0', '-5', '12,50', '1.999', '1e3', 'abc']) assert.equal(parseAmount(bad), null, bad);
  assert.equal(formatAmount(-125000005), '-1,250,000.05');
});

test('wallets: balances, validation, delete, backup', async (t) => {
  const app = buildApp({ dbPath: ':memory:' });
  const copy = buildApp({ dbPath: ':memory:' });
  t.after(() => Promise.all([app.close(), copy.close()]));
  const post = async (url: string, payload: object) => {
    const res = await app.inject({ method: 'POST', url, payload });
    return { status: res.statusCode, body: res.json() };
  };
  const expenses = async (from = app) => (await from.inject('/api/expenses')).json();
  const balances = async (from = app) => (await expenses(from)).wallets.map((w: { balance_cents: number }) => w.balance_cents);

  const cash = (await post('/api/wallets', { name: 'Cash' })).body;
  const bank = (await post('/api/wallets', { name: 'Bank' })).body;
  assert.equal((await post('/api/wallets', { name: 'Cash' })).status, 409);

  const record = (wallet_id: number, amount_cents: number, date = '2026-12-30') =>
    post('/api/transactions', { wallet_id, amount_cents, date });
  await record(cash.id, 10);
  await record(cash.id, 20);
  await record(bank.id, 50000);
  const spent = (await record(bank.id, -70000, '2026-01-15')).body;
  assert.deepEqual(await balances(), [30, -20000]);
  assert.equal((await expenses()).transactions.at(-1).date, '2026-01-15');

  assert.equal((await record(cash.id, 0)).status, 400);
  assert.equal((await record(cash.id, 1.5)).status, 400);
  assert.equal((await record(cash.id, 100, '2026-02-30')).status, 400);
  assert.equal((await record(99, 100)).status, 404);

  // Importing the same file twice must not change balances.
  const backup = (await app.inject('/api/export')).json();
  for (const expected of [[4, 0], [0, 4]]) {
    const res = (await copy.inject({ method: 'POST', url: '/api/import', payload: backup })).json();
    assert.deepEqual([res.transactionsImported, res.transactionsSkipped], expected);
    assert.deepEqual(await balances(copy), [30, -20000]);
  }

  await app.inject({ method: 'DELETE', url: `/api/transactions/${spent.id}` });
  assert.deepEqual(await balances(), [30, 50000]);
  await app.inject({ method: 'DELETE', url: `/api/wallets/${bank.id}` });
  assert.equal((await expenses()).transactions.length, 2);
});
