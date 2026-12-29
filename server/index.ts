import { fileURLToPath } from 'node:url';
import { buildApp } from './app.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const app = buildApp({
  dbPath: process.env.DB_PATH ?? `${root}data/planner.db`,
  staticDir: `${root}dist`,
});

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '127.0.0.1';

await app.listen({ port, host });
console.log(`Planner listening on http://${host}:${port}`);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => void app.close().then(() => process.exit(0)));
}
