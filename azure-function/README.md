# Filter Context Comments — Azure Function + SharePoint list backend

An always-on backend for the [Filter Context Comments](../visual) visual that
stores comments in a **SharePoint list** in your Microsoft 365 tenant, via the
**Microsoft Graph API** using app-only (client-credentials) auth.

Why this design: a Power BI custom visual is sandboxed and has no Microsoft 365
sign-in context, so it **cannot call SharePoint/Graph directly**. This Azure
Function is the bridge — the visual calls the Function over HTTPS (authenticated
with a Function key), and the Function holds the credentials and does the
SharePoint writes. Both Azure Functions and SharePoint are Microsoft-hosted and
always available, so there is no server for you to keep alive.

```
Power BI visual ──HTTPS + x-functions-key──► Azure Function ──Graph (app-only)──► SharePoint list
```

The Function exposes the **same REST contract** as the self-hosted reference
backend, so the visual needs no special configuration beyond the URL + key:

| Method | Route |
| ------ | ----- |
| GET    | `/api/comments?namespace=&contextKey=` |
| POST   | `/api/comments` |
| DELETE | `/api/comments/{id}` |

---

## Prerequisites

- An Azure subscription (the Function runs on a cheap Consumption plan).
- Permission to create an **Entra app registration**, and a tenant admin to
  grant Graph admin consent.
- A SharePoint site you can create a list in.
- [Azure Functions Core Tools v4](https://learn.microsoft.com/azure/azure-functions/functions-run-local)
  and/or the VS Code Azure Functions extension to deploy.

## Step 1 — Create the SharePoint list

In your SharePoint site, create a list (e.g. **"Report Comments"**) with these
columns. The **internal names must match exactly** (create them as single words
so SharePoint doesn't rename them):

| Column           | Type                        | Notes                       |
| ---------------- | --------------------------- | --------------------------- |
| `Namespace`      | Single line of text         | **Index this column**       |
| `ContextKey`     | Single line of text         | **Index this column**       |
| `ContextSummary` | Multiple lines of text      | Human-readable filter desc. |
| `Author`         | Single line of text         |                             |
| `CommentText`    | Multiple lines of text      | The comment body            |

The built-in **Title** (set to the author) and **Created** date/time are reused,
so you don't need a separate timestamp column. Index `Namespace` and
`ContextKey` (List settings → Indexed columns) for fast, reliable filtering.

## Step 2 — Register an Entra app (app-only Graph access)

1. **Entra ID → App registrations → New registration.** Name it e.g.
   *"Filter Context Comments"*. No redirect URI needed.
2. Note the **Application (client) ID** and **Directory (tenant) ID**.
3. **Certificates & secrets → New client secret.** Copy the secret **value**.
4. **API permissions → Add a permission → Microsoft Graph → Application
   permissions.** Pick one:
   - **`Sites.Selected`** *(recommended, least privilege)* — then grant this app
     write access to only your one site (see below).
   - **`Sites.ReadWrite.All`** *(simplest)* — access to all sites. Easier, but
     broad.
5. Click **Grant admin consent**.

If you chose `Sites.Selected`, an admin grants the app access to just your site
(run once in [Graph Explorer](https://developer.microsoft.com/graph/graph-explorer)
or a script, with `Sites.FullControl.All`):

```http
POST https://graph.microsoft.com/v1.0/sites/{siteId}/permissions
Content-Type: application/json

{
  "roles": ["write"],
  "grantedToIdentities": [
    { "application": { "id": "<CLIENT_ID>", "displayName": "Filter Context Comments" } }
  ]
}
```

## Step 3 — Find SITE_ID and LIST_ID

Using Graph Explorer (signed in):

```http
# SITE_ID  (returns an id like "contoso.sharepoint.com,<guid>,<guid>")
GET https://graph.microsoft.com/v1.0/sites/{tenant}.sharepoint.com:/sites/{your-site-path}

# LIST_ID  (the GUID of your list)
GET https://graph.microsoft.com/v1.0/sites/{SITE_ID}/lists?$filter=displayName eq 'Report Comments'
```

## Step 4 — Deploy the Function

```bash
cd azure-function
npm install

# Create the Function App (Linux, Node 20, Consumption) if you don't have one:
az group create -n rg-fcc -l eastus
az storage account create -n stfcc$RANDOM -g rg-fcc -l eastus --sku Standard_LRS
az functionapp create -g rg-fcc -n fcc-comments-api \
  --consumption-plan-location eastus --runtime node --runtime-version 20 \
  --functions-version 4 --storage-account <storageNameFromAbove> --os-type Linux

# Configure secrets as app settings (never commit these):
az functionapp config appsettings set -g rg-fcc -n fcc-comments-api --settings \
  TENANT_ID=<tenant-id> CLIENT_ID=<client-id> CLIENT_SECRET=<client-secret> \
  SITE_ID=<site-id> LIST_ID=<list-id>

# Deploy the code:
func azure functionapp publish fcc-comments-api
```

(Or deploy with the VS Code Azure Functions extension and set the same app
settings in the portal.)

## Step 5 — Enable CORS

The visual runs in a browser sandbox, so the Function App must allow
cross-origin calls:

```bash
az functionapp cors add -g rg-fcc -n fcc-comments-api --allowed-origins "*"
```

You can later restrict origins; `*` is fine to start and works with the Power
BI sandbox (which sends a `null`/`*.powerbi.com` origin).

## Step 6 — Configure the visual

In the report, select the visual and open **Format pane → Backend**:

- **API base URL:** `https://fcc-comments-api.azurewebsites.net`
- **API key / Function key:** a Function (host) key — get it from the portal
  (**Function App → App keys → default**) or:
  ```bash
  az functionapp keys list -g rg-fcc -n fcc-comments-api
  ```
- **Namespace / Report ID:** any label, e.g. `sales-weekly`

`*.azurewebsites.net` is already in the visual's `WebAccess` allow-list, so no
rebuild is needed unless you use a custom domain.

## Local development

```bash
cp local.settings.json.example local.settings.json   # fill in the 5 values
npm install
func start      # http://localhost:7071/api/comments
```

## Security notes

- Secrets (`CLIENT_SECRET`, etc.) live only in Function App settings — never in
  the visual or the report. Store the client secret in Key Vault for production
  (`@Microsoft.KeyVault(...)` reference) and rotate it.
- The Function key authorizes callers; treat it like a password. It is saved in
  the report's visual config, so anyone who can edit the report can read it.
  Rotate keys from the portal if needed.
- Prefer `Sites.Selected` so the app can only touch the one comments site.
- The Function caps author/text length and validates input; the visual renders
  comment text via `textContent`, so stored text can't inject markup.

## Troubleshooting

- **403 from Graph** — admin consent missing, or (for `Sites.Selected`) the
  site grant in Step 2 wasn't applied.
- **400 "Field 'X' is not recognized"** — a list column internal name doesn't
  match; recreate it as a single word.
- **CORS errors in the browser console** — Step 5 not applied, or the visual's
  base URL domain isn't in `WebAccess` (only relevant for custom domains).
- **Filter returns nothing / random failures on large lists** — index the
  `Namespace` and `ContextKey` columns.
