# Filter Context Comments — backend

A small REST API that stores the comments posted from the
[Filter Context Comments](../visual) Power BI visual. Comments are keyed by
`namespace` (which report) + `contextKey` (which filtered view).

## Run locally

```bash
npm install
cp .env.example .env     # optional
npm start                # http://localhost:3001
```

## Configuration (env vars)

| Variable      | Default                | Purpose                                            |
| ------------- | ---------------------- | -------------------------------------------------- |
| `PORT`        | `3001`                 | Listen port.                                        |
| `API_KEY`     | _(empty)_              | If set, requests to `/api/*` must send `x-api-key`. |
| `CORS_ORIGIN` | `*`                    | Allowed CORS origin(s). `*` lets the PBI sandbox in.|
| `DATA_FILE`   | `./data/comments.json` | Where the file-backed store writes.                 |

## API

| Method | Path                                          | Body / query                                            | Result                |
| ------ | --------------------------------------------- | ------------------------------------------------------- | --------------------- |
| GET    | `/health`                                     | —                                                       | `{ ok: true }`        |
| GET    | `/api/comments?namespace=&contextKey=`        | query params                                            | `{ comments: [...] }` |
| POST   | `/api/comments`                               | `{ namespace, contextKey, contextSummary, author, text }` | `{ comment }` (201)   |
| DELETE | `/api/comments/:id`                           | —                                                       | `204`                 |

A comment looks like:

```json
{
  "id": "uuid",
  "namespace": "sales-report",
  "contextKey": "a1b2c3d4e5f6a7b8",
  "contextSummary": "Region is West  •  Year is 2024",
  "author": "Alice",
  "text": "Sales look low here.",
  "createdAt": "2026-06-16T13:11:03.345Z"
}
```

## Deploying

The visual requires the API to be reachable over **HTTPS** at a public domain,
and that domain must be listed under the `WebAccess` privilege in
[`../visual/capabilities.json`](../visual/capabilities.json).

A `Dockerfile` is included. Common targets:

- **Azure Container Apps / App Service** — `*.azurewebsites.net` is already
  allow-listed in the visual.
- **Render / Fly.io** — `*.onrender.com`, `*.fly.dev` already allow-listed.
- **Vercel** — `*.vercel.app` already allow-listed (note: the file-backed store
  is ephemeral on serverless platforms — use a real database there).

Remember to set `API_KEY` and tighten `CORS_ORIGIN` for anything public.

## Swapping in a real database

The store is intentionally tiny. Re-implement the same contract in a new module
and pass it to `createApp` in `server.js`:

```js
class MyDbStore {
  async list(namespace, contextKey) { /* SELECT ... */ }
  async add({ namespace, contextKey, contextSummary, author, text }) { /* INSERT ... returns the row */ }
  async remove(id) { /* DELETE ... returns boolean */ }
}
```

Nothing else needs to change — `app.js` only depends on those three methods.
