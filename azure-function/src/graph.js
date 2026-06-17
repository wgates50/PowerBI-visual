"use strict";

/*
 * Microsoft Graph client for storing comments in a SharePoint list.
 *
 * Authenticates app-only (client credentials) using a confidential client.
 * The TENANT_ID / CLIENT_ID / CLIENT_SECRET live in the Function App settings
 * (server-side) and are never exposed to the Power BI visual.
 *
 * Required app settings:
 *   TENANT_ID, CLIENT_ID, CLIENT_SECRET  - Entra app registration
 *   SITE_ID                              - target SharePoint site id
 *   LIST_ID                              - target list id (or list display name)
 *
 * The SharePoint list is expected to have these (single-/multi-line text)
 * columns, with internal names exactly:
 *   Namespace, ContextKey, ContextSummary, Author, CommentText
 * The built-in Title and createdDateTime are used for the author label and
 * timestamp respectively. Index Namespace + ContextKey for best performance.
 */

const { ClientSecretCredential } = require("@azure/identity");

const GRAPH = "https://graph.microsoft.com/v1.0";
const GRAPH_SCOPE = "https://graph.microsoft.com/.default";

let credential;

function getConfig() {
    const { TENANT_ID, CLIENT_ID, CLIENT_SECRET, SITE_ID, LIST_ID } = process.env;
    const missing = ["TENANT_ID", "CLIENT_ID", "CLIENT_SECRET", "SITE_ID", "LIST_ID"]
        .filter(k => !process.env[k]);
    if (missing.length) {
        throw new Error(`Missing required app settings: ${missing.join(", ")}`);
    }
    return { TENANT_ID, CLIENT_ID, CLIENT_SECRET, SITE_ID, LIST_ID };
}

function getCredential(cfg) {
    if (!credential) {
        credential = new ClientSecretCredential(cfg.TENANT_ID, cfg.CLIENT_ID, cfg.CLIENT_SECRET);
    }
    return credential;
}

async function graphFetch(path, options = {}) {
    const cfg = getConfig();
    const token = await getCredential(cfg).getToken(GRAPH_SCOPE);
    return fetch(`${GRAPH}${path}`, {
        ...options,
        headers: {
            Authorization: `Bearer ${token.token}`,
            "Content-Type": "application/json",
            ...(options.headers || {})
        }
    });
}

function itemsPath(cfg) {
    return `/sites/${cfg.SITE_ID}/lists/${cfg.LIST_ID}/items`;
}

async function listComments(namespace, contextKey) {
    const cfg = getConfig();
    const filter = `fields/Namespace eq '${escapeOData(namespace)}' and fields/ContextKey eq '${escapeOData(contextKey)}'`;
    const path = `${itemsPath(cfg)}?$expand=fields&$top=200&$filter=${encodeURIComponent(filter)}`;
    const res = await graphFetch(path, {
        // Allows filtering on non-indexed columns (recommended: index them).
        headers: { Prefer: "HonorNonIndexedQueriesWarningMayFailRandomly" }
    });
    if (!res.ok) {
        throw await graphError(res);
    }
    const body = await res.json();
    const items = (body.value || []).map(toComment);
    items.sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
    return items;
}

async function createComment({ namespace, contextKey, contextSummary, author, text }) {
    const cfg = getConfig();
    const res = await graphFetch(itemsPath(cfg), {
        method: "POST",
        body: JSON.stringify({
            fields: {
                Title: author,
                Namespace: namespace,
                ContextKey: contextKey,
                ContextSummary: contextSummary,
                Author: author,
                CommentText: text
            }
        })
    });
    if (!res.ok) {
        throw await graphError(res);
    }
    return toComment(await res.json());
}

async function deleteComment(id) {
    const cfg = getConfig();
    const res = await graphFetch(`${itemsPath(cfg)}/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (!res.ok && res.status !== 404) {
        throw await graphError(res);
    }
}

function toComment(item) {
    const f = item.fields || {};
    return {
        id: item.id,
        namespace: f.Namespace || "",
        contextKey: f.ContextKey || "",
        contextSummary: f.ContextSummary || "",
        author: f.Author || "",
        text: f.CommentText || "",
        createdAt: item.createdDateTime || new Date().toISOString()
    };
}

function escapeOData(value) {
    return String(value).replace(/'/g, "''");
}

async function graphError(res) {
    let detail = "";
    try {
        detail = JSON.stringify(await res.json());
    } catch {
        /* response had no JSON body */
    }
    return new Error(`Graph request failed (${res.status}): ${detail}`);
}

module.exports = { listComments, createComment, deleteComment };
