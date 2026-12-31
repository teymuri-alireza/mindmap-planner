import { existsSync } from 'node:fs';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import type { FastifyError } from 'fastify';
import { openDatabase } from './db.ts';
import { importBackup } from './import.ts';
import type { Backup } from './import.ts';
import { placementShift } from './placement.ts';
import type { Box } from './placement.ts';
import { MAX_CENTS, walletData } from './wallets.ts';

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

const canvasSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['name'],
  properties: { name: { type: 'string', minLength: 1, maxLength: 60 } },
};

const date = { type: 'string', format: 'date' };
const note = { type: 'string', maxLength: 200 };
const amount = {
  type: 'integer',
  minimum: -MAX_CENTS,
  maximum: MAX_CENTS,
  not: { const: 0 },
};

const handle = { anyOf: [{ type: 'null' }, { type: 'string', enum: ['top', 'right', 'bottom', 'left'] }] };

type Row = Record<string, string | number | null>;
type Table = 'canvases' | 'tasks' | 'areas' | 'links' | 'wallets' | 'transactions';

const timestamp = { type: 'string', format: 'date-time' };

const list = (properties: Record<string, object>) => ({
  type: 'array',
  maxItems: 10000,
  items: { type: 'object', additionalProperties: false, required: Object.keys(properties), properties },
});

// An exported file. canvases and canvas_id are absent from version 1 files.
const tasksList = list({
  id,
  ...taskProperties,
  created_at: timestamp,
  updated_at: timestamp,
  completed_at: { anyOf: [{ type: 'null' }, timestamp] },
});
const backupSchema = {
  type: 'object',
  required: ['version', 'areas', 'tasks', 'links'],
  properties: {
    version: { type: 'integer', enum: [1, 2, 3] },
    wallets: list({ id, ...canvasSchema.properties }),
    transactions: list({ wallet_id: id, amount_cents: amount, date, note, created_at: timestamp }),
    canvases: list({ id, ...canvasSchema.properties }),
    areas: list({ id, ...areaProperties }),
    tasks: { ...tasksList, items: { ...tasksList.items, properties: { ...tasksList.items.properties, canvas_id: id } } },
    links: list({ source_id: id, target_id: id, source_handle: handle, target_handle: handle }),
  },
  allOf: [
    {
      if: { properties: { version: { enum: [2, 3] } } },
      then: { required: ['canvases'], properties: { tasks: { type: 'array', items: { type: 'object', required: ['canvas_id'] } } } },
    },
    { if: { properties: { version: { const: 3 } } }, then: { required: ['wallets', 'transactions'] } },
  ],
};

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

  const one = (table: Table, rowId: number) =>
    db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(rowId) as Row | undefined;

  const notFound = { error: 'Not found' };

  // Column names come only from the schemas above (unknown keys are stripped by validation).
  function insert(table: Table, values: Row) {
    const keys = Object.keys(values);
    const result = db
      .prepare(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`)
      .run(...Object.values(values));
    return one(table, Number(result.lastInsertRowid));
  }

  function update(table: 'tasks' | 'areas' | 'canvases' | 'wallets', rowId: number, values: Row) {
    const keys = Object.keys(values);
    if (keys.length) {
      db.prepare(`UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(',')} WHERE id = ?`)
        .run(...Object.values(values), rowId);
    }
    return one(table, rowId);
  }

  function transaction<T>(work: () => T): T {
    db.exec('BEGIN');
    try {
      const result = work();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  const snapshot = () => ({
    canvases: db.prepare('SELECT * FROM canvases ORDER BY id').all(),
    areas: db.prepare('SELECT * FROM areas ORDER BY id').all(),
    tasks: db.prepare('SELECT * FROM tasks ORDER BY id').all(),
    links: db.prepare('SELECT * FROM links ORDER BY id').all(),
  });

  app.get('/api/health', async () => ({ ok: true }));
  app.get('/api/snapshot', async () => snapshot());
  app.get('/api/export', async (_request, reply) => {
    const day = new Date().toISOString().slice(0, 10);
    reply.header('Content-Disposition', `attachment; filename="planner-${day}.json"`);
    return { version: 3, exported_at: new Date().toISOString(), ...snapshot(), ...walletData(db) };
  });

  app.post<{ Body: Backup }>(
    '/api/import',
    { bodyLimit: 20 * 1024 * 1024, schema: { body: backupSchema } },
    async (request) => transaction(() => ({ ...importBackup(db, request.body), snapshot: snapshot() })),
  );

  // Expenses
  app.get('/api/expenses', async () => walletData(db));

  app.post<{ Body: Row }>('/api/wallets', { schema: { body: canvasSchema } }, async (request, reply) => {
    reply.code(201);
    return insert('wallets', request.body);
  });

  app.patch<{ Params: { id: number }; Body: Row }>(
    '/api/wallets/:id',
    { schema: { params: idParams, body: canvasSchema } },
    async (request, reply) => {
      if (!one('wallets', request.params.id)) return reply.code(404).send(notFound);
      return update('wallets', request.params.id, request.body);
    },
  );

  app.post<{ Body: Row }>(
    '/api/transactions',
    {
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['wallet_id', 'amount_cents', 'date'],
          properties: { wallet_id: id, amount_cents: amount, date, note },
        },
      },
    },
    async (request, reply) => {
      if (!one('wallets', Number(request.body.wallet_id))) return reply.code(404).send(notFound);
      reply.code(201);
      return insert('transactions', { ...request.body, created_at: new Date().toISOString() });
    },
  );

  // Canvases
  app.post<{ Body: Row }>('/api/canvases', { schema: { body: canvasSchema } }, async (request, reply) => {
    reply.code(201);
    return insert('canvases', request.body);
  });

  app.patch<{ Params: { id: number }; Body: Row }>(
    '/api/canvases/:id',
    { schema: { params: idParams, body: canvasSchema } },
    async (request, reply) => {
      if (!one('canvases', request.params.id)) return reply.code(404).send(notFound);
      return update('canvases', request.params.id, request.body);
    },
  );

  // Deleting a canvas also deletes its tasks (and their links).
  app.delete<{ Params: { id: number } }>('/api/canvases/:id', { schema: { params: idParams } }, async (request, reply) => {
    if (!one('canvases', request.params.id)) return reply.code(404).send(notFound);
    const { total } = db.prepare('SELECT COUNT(*) AS total FROM canvases').get() as { total: number };
    if (total === 1) return reply.code(409).send({ error: 'The last canvas cannot be deleted.' });
    db.prepare('DELETE FROM canvases WHERE id = ?').run(request.params.id);
    return reply.code(204).send();
  });

  // Tasks
  app.post<{ Body: Row }>(
    '/api/tasks',
    {
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['canvas_id'],
          properties: { ...taskProperties, canvas_id: id },
        },
      },
    },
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

  // Moves tasks together. Links among them are kept; links to tasks left behind are removed.
  app.post<{ Body: { ids: number[]; canvas_id: number } }>(
    '/api/tasks/move',
    {
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['ids', 'canvas_id'],
          properties: { ids: { type: 'array', items: id, minItems: 1, maxItems: 1000, uniqueItems: true }, canvas_id: id },
        },
      },
    },
    async (request, reply) => {
      const { ids, canvas_id } = request.body;
      const moving = ids.map((taskId) => one('tasks', taskId));
      if (!one('canvases', canvas_id) || moving.some((task) => !task)) return reply.code(404).send(notFound);

      return transaction(() => {
        const present = db.prepare('SELECT * FROM tasks WHERE canvas_id = ?').all(canvas_id) as Row[];
        const incoming = (moving as Row[]).filter((task) => task.canvas_id !== canvas_id);
        const shift = placementShift(incoming as unknown as Box[], present as unknown as Box[]);

        const now = new Date().toISOString();
        for (const task of incoming) {
          update('tasks', Number(task.id), { canvas_id, y: Number(task.y) + shift, updated_at: now });
        }
        db.exec(`DELETE FROM links WHERE
          (SELECT canvas_id FROM tasks WHERE id = links.source_id) <>
          (SELECT canvas_id FROM tasks WHERE id = links.target_id)`);
        return snapshot();
      });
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
      const source = one('tasks', Number(request.body.source_id));
      const target = one('tasks', Number(request.body.target_id));
      if (source && target && source.canvas_id !== target.canvas_id) {
        return reply.code(409).send({ error: 'Only tasks on the same canvas can be linked.' });
      }
      reply.code(201);
      return insert('links', request.body);
    },
  );

  for (const table of ['tasks', 'areas', 'links', 'wallets', 'transactions'] as const) {
    app.delete<{ Params: { id: number } }>(
      `/api/${table}/:id`,
      { schema: { params: idParams } },
      async (request, reply) => {
        const result = db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(request.params.id);
        return result.changes ? reply.code(204).send() : reply.code(404).send(notFound);
      },
    );
  }

  if (staticDir && existsSync(staticDir)) {
    app.register(fastifyStatic, { root: staticDir });
    // Pages of the web interface other than "/" are served by the same HTML file.
    app.get('/expenses', (_request, reply) => reply.sendFile('index.html'));
  }

  return app;
}
