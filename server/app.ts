import { existsSync } from 'node:fs';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import type { FastifyError } from 'fastify';
import { openDatabase } from './db.ts';

const color = { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' };
const id = { type: 'integer', minimum: 1 };
const idParams = { type: 'object', properties: { id }, required: ['id'] };

const taskProperties = {
  title: { type: 'string', maxLength: 200 },
  description: { type: 'string', maxLength: 20000 },
  area_id: { anyOf: [{ type: 'null' }, id] },
  status: { type: 'string', enum: ['todo', 'doing', 'done'] },
  priority: { type: 'string', enum: ['low', 'medium', 'high'] },
  due_date: { anyOf: [{ type: 'null' }, { type: 'string', format: 'date' }] },
  x: { type: 'number' },
  y: { type: 'number' },
  width: { type: 'number', minimum: 100, maximum: 2000 },
  height: { type: 'number', minimum: 60, maximum: 2000 },
};

const areaProperties = {
  name: { type: 'string', minLength: 1, maxLength: 60 },
  color,
};

const handle = { anyOf: [{ type: 'null' }, { type: 'string', enum: ['top', 'right', 'bottom', 'left'] }] };

type Row = Record<string, string | number | null>;

export function buildApp({ dbPath, staticDir }: { dbPath: string; staticDir?: string }) {
  // coerceTypes is off so that, for example, null is never silently turned into 0 or "".
  // Path parameters arrive as strings, so they are converted explicitly below.
  const app = Fastify({ ajv: { customOptions: { coerceTypes: false } } });
  app.addHook('preValidation', async (request) => {
    const params = request.params as { id?: unknown } | undefined;
    if (params && typeof params.id === 'string' && /^\d+$/.test(params.id)) params.id = Number(params.id);
  });
  // Only JSON bodies are accepted, which blocks simple cross-site form posts.
  app.removeContentTypeParser('text/plain');

  const db = openDatabase(dbPath);
  app.addHook('onClose', async () => db.close());

  app.setErrorHandler((error: FastifyError, _request, reply) => {
    if (error.message.includes('constraint failed')) {
      return reply.code(409).send({ error: 'The change conflicts with existing data.' });
    }
    const status = error.statusCode ?? 500;
    if (status >= 500) console.error(error);
    return reply.code(status).send({ error: status >= 500 ? 'Internal server error' : error.message });
  });

  const one = (table: 'tasks' | 'areas' | 'links', rowId: number) =>
    db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(rowId) as Row | undefined;

  const notFound = { error: 'Not found' };

  // Column names come only from the schemas above (unknown keys are stripped by validation).
  function insert(table: 'tasks' | 'areas' | 'links', values: Row) {
    const keys = Object.keys(values);
    const result = db
      .prepare(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`)
      .run(...Object.values(values));
    return one(table, Number(result.lastInsertRowid));
  }

  function update(table: 'tasks' | 'areas', rowId: number, values: Row) {
    const keys = Object.keys(values);
    if (keys.length) {
      db.prepare(`UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(',')} WHERE id = ?`)
        .run(...Object.values(values), rowId);
    }
    return one(table, rowId);
  }

  const snapshot = () => ({
    areas: db.prepare('SELECT * FROM areas ORDER BY id').all(),
    tasks: db.prepare('SELECT * FROM tasks ORDER BY id').all(),
    links: db.prepare('SELECT * FROM links ORDER BY id').all(),
  });

  app.get('/api/health', async () => ({ ok: true }));
  app.get('/api/board', async () => snapshot());
  app.get('/api/export', async (_request, reply) => {
    const day = new Date().toISOString().slice(0, 10);
    reply.header('Content-Disposition', `attachment; filename="planner-${day}.json"`);
    return { version: 1, exported_at: new Date().toISOString(), ...snapshot() };
  });

  // Tasks
  app.post<{ Body: Row }>(
    '/api/tasks',
    { schema: { body: { type: 'object', additionalProperties: false, properties: taskProperties } } },
    async (request, reply) => {
      const now = new Date().toISOString();
      const completed_at = request.body.status === 'done' ? now : null;
      reply.code(201);
      return insert('tasks', { ...request.body, created_at: now, updated_at: now, completed_at });
    },
  );

  app.patch<{ Params: { id: number }; Body: Row }>(
    '/api/tasks/:id',
    { schema: { params: idParams, body: { type: 'object', additionalProperties: false, properties: taskProperties } } },
    async (request, reply) => {
      const current = one('tasks', request.params.id);
      if (!current) return reply.code(404).send(notFound);
      const now = new Date().toISOString();
      const values: Row = { ...request.body, updated_at: now };
      if (request.body.status && request.body.status !== current.status) {
        values.completed_at = request.body.status === 'done' ? now : null;
      }
      return update('tasks', request.params.id, values);
    },
  );

  // Areas
  app.post<{ Body: Row }>(
    '/api/areas',
    { schema: { body: { type: 'object', additionalProperties: false, required: ['name', 'color'], properties: areaProperties } } },
    async (request, reply) => {
      reply.code(201);
      return insert('areas', request.body);
    },
  );

  app.patch<{ Params: { id: number }; Body: Row }>(
    '/api/areas/:id',
    { schema: { params: idParams, body: { type: 'object', additionalProperties: false, properties: areaProperties } } },
    async (request, reply) => {
      if (!one('areas', request.params.id)) return reply.code(404).send(notFound);
      return update('areas', request.params.id, request.body);
    },
  );

  // Links
  app.post<{ Body: Row }>(
    '/api/links',
    {
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['source_id', 'target_id'],
          properties: { source_id: id, target_id: id, source_handle: handle, target_handle: handle },
        },
      },
    },
    async (request, reply) => {
      reply.code(201);
      return insert('links', request.body);
    },
  );

  for (const table of ['tasks', 'areas', 'links'] as const) {
    app.delete<{ Params: { id: number } }>(
      `/api/${table}/:id`,
      { schema: { params: idParams } },
      async (request, reply) => {
        const result = db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(request.params.id);
        return result.changes ? reply.code(204).send() : reply.code(404).send(notFound);
      },
    );
  }

  if (staticDir && existsSync(staticDir)) app.register(fastifyStatic, { root: staticDir });

  return app;
}
