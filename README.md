# Mindmap Planner

A self-hosted planner where tasks are boxes on infinite canvases that you can link together.

> **Note:** this repository is for personal use.

## Run with Docker

Requires Docker Engine with the Compose plugin.

```bash
docker compose up -d --build
```

Open <http://localhost:9000>.

```bash
docker compose logs -f     # view logs
docker compose down        # stop (your data is kept)
docker compose down -v     # stop and PERMANENTLY DELETE all data
```

## Using it

| Action | How |
|---|---|
| Add a canvas | **+ New canvas** above the board |
| Rename or delete a canvas | **✎** or **✕** on the open tab (deleting removes its tasks) |
| Move one task | Open it and change **Canvas** |
| Move several tasks | Select them, then **Move to…** (links among them are kept) |
| Add a task | Double-click the canvas, or **+ New task** |
| Edit a task | Click its box |
| Link tasks | Drag from a dot on one box to a dot on another (the arrow points to the second) |
| Resize | Select a box and drag its corners or edges |
| Delete | Select a box or link, press `Delete` |
| Select several | Hold `Shift` and drag a rectangle |
| Focus one area | Click it in the sidebar; other tasks are dimmed |

## Backup

**Export backup** downloads all canvases, tasks, areas and links as JSON. Importing that file is not
implemented yet. For a backup you can restore today, copy the whole database folder:

```bash
docker compose stop
docker compose cp planner:/data ./backup
docker compose start
```

To restore it (this replaces the current data):

```bash
docker compose down -v
docker compose create
docker compose cp ./backup/. planner:/data
docker compose run --rm --user root planner chown -R node:node /data
docker compose up -d
```

## Updating

Back up first (see above), then rebuild. The database is upgraded automatically on start.

```bash
docker compose up -d --build
```

## Security

There is **no login**. The port is bound to `127.0.0.1`, so only your computer can reach it.
Do not expose it to a network or the internet without adding authentication or putting it
behind a VPN or an authenticating reverse proxy.

## Development

Requires Node.js 22.18 or newer.

```bash
npm install
npm run server   # API on :3000 (data in ./data)
npm run dev      # in a second terminal: UI with live reload
npm test         # API tests
npm run typecheck
```

```
server/   Fastify API and SQLite schema (db.ts holds the migrations)
src/      React interface (canvas built with React Flow)
tests/    API tests
```

## Roadmap (suggested)

1. Import a backup, and automatic backups
2. Search across all canvases
3. Subtasks / checklists and labels on links
4. Recurring tasks (useful for workouts) and a "due today" view
5. Undo / redo
6. Login, for access from other devices
