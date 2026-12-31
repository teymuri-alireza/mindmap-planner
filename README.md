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

## Expenses

The **Expenses** button opens <http://localhost:9000/expenses>.

- Add wallets with their own names. The total balance is the sum of all of them.
- Choose a wallet, amount, date and optional note, then press **Deposit** or **Withdraw**.
- Click a wallet to see only its history; click it again to see all.
- To correct a mistake, delete the record and enter it again.

Amounts have no currency symbol and up to two decimals. All wallets are assumed to use the same currency.

## Backup

Open **⚙ Settings → Data**.

- **Export data** saves all canvases, tasks, areas, links, wallets and money records to a JSON file.
- **Import from file** adds the tasks from such a file to their canvases. Canvases and areas are matched
  by name and created if missing. A title that already exists is numbered (`title-2`). Existing tasks are
  not changed, so importing the same file twice creates copies of tasks. Wallets are matched by name, and
  money records that are already present are skipped.

Because importing merges, it does not restore an exact earlier state. For that, copy the database folder:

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

1. Automatic backups
2. Search across all canvases
3. Subtasks / checklists and labels on links
4. Recurring tasks (useful for workouts) and a "due today" view
5. Undo / redo
6. Login, for access from other devices
