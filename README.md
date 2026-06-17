# Filter Context Comments — Power BI custom visual

A custom Power BI visual that lets report users **post comments tied to the
filtered view they are looking at**. When a user posts a comment, it is attached
to the **active filter / slicer state** of the page. Anyone who later returns to
that same filtered view sees the same comment thread.

Comments are stored in an **external backend** (two options included in this
repo), so they persist across sessions and are shared between all viewers —
including read-only viewers in the Power BI Service, who cannot otherwise save
anything back to a report.

You can run it against either backend — the visual talks to both the same way:

- **Azure Function → SharePoint list** (`azure-function/`) — *recommended for an
  always-on corporate setup.* No server to maintain; Microsoft-hosted and always
  available. Comments land in a SharePoint list in your own tenant.
- **Self-hosted REST API** (`backend/`) — a small Node + Express service with a
  file-backed store. Great for local development or if you'd rather host it
  yourself (Docker included).

```
                                          ┌─ Azure Function ──► SharePoint list   (recommended)
Power BI report ──HTTPS (GET/POST/DELETE)─┤
  Filter Context Comments visual          └─ Node/Express API ──► file / your DB  (self-hosted)
```

A custom visual is sandboxed and has **no Microsoft 365 sign-in context**, so it
cannot call SharePoint/Graph directly — the Azure Function bridges that gap (it
holds the credentials and does the SharePoint writes).

## Why a backend is required

Power BI custom visuals run in a sandboxed iframe. They can only persist data
back into the report via `persistProperties`, which is saved with the report —
something report **viewers** generally cannot do. For genuine multi-user
commenting that survives refreshes and is shared between people, the visual must
talk to an external service. That's what `azure-function/` and `backend/`
provide.

## How a comment is "attached" to a filtered view

On every update, the visual computes a **context key** from the active filter
state and uses it to load/save comments:

1. **`options.jsonFilters`** — explicit filters applied to the visual (filter
   pane, page-level and report-level filters, drill-through).
2. **Bound "Filter context fields"** — any dimension fields the author drops
   into the visual's field well. Slicer selections reduce these to the values
   currently in view.

Both signals are normalized into a canonical descriptor, then hashed into a
stable `contextKey`. Two users looking at the same filtered view produce the
same key, so they see the same thread. The visual also stores a human-readable
summary (e.g. *"Region is West • Year is 2024"*) alongside each comment.

> **Recommended:** drop the fields used by your page's slicers/filters into the
> visual's **Filter context fields** well. Because of the sandbox, this is what
> guarantees the visual re-renders when a slicer changes and that slicer
> selections are captured in the key. Prefer low-cardinality fields (Region,
> Quarter, Category) over high-cardinality ones (Order ID).

## Repo layout

```
visual/           The Power BI custom visual (TypeScript, pbiviz project)
azure-function/   Always-on backend: Azure Function -> SharePoint list (recommended)
backend/          Self-hosted reference REST API (Node + Express, file store)
```

## Quick start

### 1. Set up a backend

**Recommended (always-on, no server to maintain):** Azure Function → SharePoint
list. Full step-by-step (SharePoint list, Entra app, deploy, keys) is in
**[azure-function/README.md](azure-function/README.md)**. Because it runs on
`*.azurewebsites.net` — already in the visual's allow-list — you can skip
step 2 below.

**Or self-host the REST API:**

```bash
cd backend
npm install
cp .env.example .env        # optional: set API_KEY, CORS_ORIGIN
npm start                   # listens on http://localhost:3001
# or: docker build -t fcc-backend . && docker run -p 3001:3001 -v "$PWD/data:/app/data" fcc-backend
```

For Power BI to reach it, the backend must be on **HTTPS** at a public URL.
See [backend/README.md](backend/README.md) for deployment notes (Azure App
Service / Container Apps, Render, Fly.io, Vercel, etc.).

### 2. Allow your backend's domain, then build the visual

Power BI only lets a visual call domains declared under the `WebAccess`
privilege. Open [`visual/capabilities.json`](visual/capabilities.json) and make
sure your backend's domain is in the `privileges` list:

```json
"privileges": [
    {
        "name": "WebAccess",
        "essential": true,
        "parameters": [
            "https://your-backend.example.com",
            "https://*.azurewebsites.net",
            "https://*.vercel.app"
        ]
    }
]
```

> ⚠️ **This step is required.** If your backend's domain is not listed here, the
> visual's network requests are blocked by the sandbox and no comments will load
> or save. Replace `https://your-backend.example.com` with your real domain (a
> wildcard subdomain like `https://*.azurewebsites.net` is fine).

Then build:

```bash
cd visual
npm install
npm run package      # produces dist/<guid>.<version>.pbiviz
```

(`dist/` already contains a pre-built `.pbiviz` if you just want to try the
default configuration first.)

### 3. Import into Power BI

In Power BI Desktop or the Service: **Visualizations pane → ⋯ → Import a visual
from a file** and choose the `.pbiviz` from `visual/dist/`.

### 4. Configure and use

1. Add the visual to the page and size it (a narrow side panel works well).
2. (Recommended) Drag the slicer/filter dimension fields into **Filter context
   fields**.
3. Open the **Format pane → Backend** and set:
   - **API base URL** — e.g. `https://fcc-comments-api.azurewebsites.net` (Azure
     Function) or `https://your-backend.example.com` (self-hosted)
   - **API key / Function key** — the Azure Functions key, or the self-hosted
     `API_KEY` (sent as both `x-functions-key` and `x-api-key`)
   - **Namespace / Report ID** — any string; keeps reports separate if they
     share one backend
4. Type a name + comment and click **Post** (or Ctrl/Cmd+Enter). Change a
   slicer and the thread changes with it.

## Security notes

- The reference backend is **open by default**. Set `API_KEY` (and the matching
  key in the visual's Format pane) to require a shared secret, and restrict
  `CORS_ORIGIN`. For real authentication, front it with Azure API Management /
  Entra ID, or add your own auth middleware.
- Comment text is always rendered with `textContent` (never `innerHTML`), so
  stored text cannot inject markup/script into the visual.
- The backend caps author (120 chars) and text (4000 chars) length and
  validates required fields.
- The `contextKey` is a non-reversible hash; the human-readable filter summary
  is stored separately for display.

## Going to production

The backend ships with a simple file-backed JSON store
([`backend/src/store.js`](backend/src/store.js)) so it runs with zero database
setup. For production, re-implement the same `list` / `add` / `remove` contract
against a real database (Postgres, Azure SQL, Cosmos DB, Azure Table Storage,
etc.). The API surface in `backend/src/app.js` stays the same.

## Limitations

- The thread key is derived from the *currently visible* filter values. If the
  underlying data domain changes (e.g. a brand-new Region value appears), an
  unfiltered view's key can shift. Slicing to specific values produces stable
  keys — which is the normal commenting case.
- `jsonFilters` reflects only filters that target the visual. Binding the
  relevant fields into **Filter context fields** is what makes slicer state
  reliably observable.
- This is a non-certified custom visual (it makes external web requests).
  Distribute it via your organization or by file import.
```
