import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildApp } from '../server/app.ts';

test('tasks and links: create, update, validate, delete', async (t) => {
  const app = buildApp({ dbPath: ':memory:' });
  t.after(() => app.close());

  const send = async (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object) => {
    const res = await app.inject({ method, url, payload });
    return { status: res.statusCode, body: res.body ? res.json() : null };
  };

  const board = (await send('GET', '/api/board')).body;
  assert.equal(board.areas.length, 0);
  const area = (await send('POST', '/api/areas', { name: 'Hacking', color: '#3ecf8e' })).body;

  const a = (await send('POST', '/api/tasks', { title: 'Learn TCP/IP', area_id: area.id })).body;
  const b = (await send('POST', '/api/tasks', { title: 'Write a port scanner' })).body;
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
  assert.equal((await send('GET', '/api/board')).body.tasks[0].area_id, null);

  assert.equal((await send('DELETE', `/api/tasks/${a.id}`)).status, 204);
  assert.equal((await send('GET', '/api/board')).body.links.length, 0);
});
