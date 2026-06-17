"use strict";

/*
 * HTTP endpoint for the Filter Context Comments visual.
 *
 * Exposes the same REST contract as the self-hosted reference backend, so the
 * visual needs no special handling:
 *   GET    /api/comments?namespace=&contextKey=
 *   POST   /api/comments              { namespace, contextKey, contextSummary, author, text }
 *   DELETE /api/comments/{id}
 *
 * authLevel "function" => callers must present the function key (the visual
 * sends it as the x-functions-key header).
 */

const { app } = require("@azure/functions");
const { listComments, createComment, deleteComment } = require("../graph");

const MAX_TEXT = 4000;
const MAX_AUTHOR = 120;

app.http("comments", {
    methods: ["GET", "POST", "DELETE"],
    authLevel: "function",
    route: "comments/{id?}",
    handler: async (request, context) => {
        try {
            switch (request.method) {
                case "GET": {
                    const namespace = request.query.get("namespace") || "default";
                    const contextKey = request.query.get("contextKey") || "";
                    if (!contextKey) {
                        return { status: 400, jsonBody: { error: "contextKey is required" } };
                    }
                    const comments = await listComments(namespace, contextKey);
                    return { status: 200, jsonBody: { comments } };
                }
                case "POST": {
                    const body = await request.json().catch(() => ({}));
                    const contextKey = String(body.contextKey || "");
                    const text = String(body.text || "").trim();
                    if (!contextKey || !text) {
                        return { status: 400, jsonBody: { error: "contextKey and text are required" } };
                    }
                    const comment = await createComment({
                        namespace: String(body.namespace || "default"),
                        contextKey,
                        contextSummary: String(body.contextSummary || ""),
                        author: String(body.author || "Anonymous").slice(0, MAX_AUTHOR),
                        text: text.slice(0, MAX_TEXT)
                    });
                    return { status: 201, jsonBody: { comment } };
                }
                case "DELETE": {
                    const id = request.params.id;
                    if (!id) {
                        return { status: 400, jsonBody: { error: "comment id is required" } };
                    }
                    await deleteComment(id);
                    return { status: 204 };
                }
                default:
                    return { status: 405, jsonBody: { error: "Method not allowed" } };
            }
        } catch (err) {
            context.error(err);
            return { status: 500, jsonBody: { error: "Internal server error" } };
        }
    }
});
