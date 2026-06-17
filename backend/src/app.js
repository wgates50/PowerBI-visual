"use strict";

/*
 * Express app factory for the comments API.
 *
 * Routes:
 *   GET  /health                                  -> liveness probe
 *   GET  /api/comments?namespace=&contextKey=     -> list comments for a view
 *   POST /api/comments                            -> create a comment
 *   DELETE /api/comments/:id                      -> delete a comment
 *
 * If an apiKey is configured, every /api request must send a matching
 * `x-api-key` header.
 */

const express = require("express");
const cors = require("cors");

const MAX_TEXT_LENGTH = 4000;
const MAX_AUTHOR_LENGTH = 120;

function createApp(store, options = {}) {
    const apiKey = options.apiKey || "";
    const corsOrigin = options.corsOrigin || "*";

    const app = express();
    app.use(cors({ origin: corsOrigin }));
    app.use(express.json({ limit: "64kb" }));

    app.get("/health", (req, res) => {
        res.json({ ok: true });
    });

    // API-key guard (only enforced when a key is configured).
    app.use("/api", (req, res, next) => {
        if (!apiKey || req.get("x-api-key") === apiKey) {
            return next();
        }
        return res.status(401).json({ error: "Invalid or missing API key" });
    });

    app.get("/api/comments", async (req, res, next) => {
        try {
            const namespace = String(req.query.namespace || "default");
            const contextKey = String(req.query.contextKey || "");
            if (!contextKey) {
                return res.status(400).json({ error: "contextKey is required" });
            }
            const comments = await store.list(namespace, contextKey);
            res.json({ comments });
        } catch (err) {
            next(err);
        }
    });

    app.post("/api/comments", async (req, res, next) => {
        try {
            const body = req.body || {};
            const contextKey = String(body.contextKey || "");
            const text = String(body.text || "").trim();
            if (!contextKey || !text) {
                return res.status(400).json({ error: "contextKey and text are required" });
            }
            const comment = await store.add({
                namespace: String(body.namespace || "default"),
                contextKey,
                contextSummary: String(body.contextSummary || ""),
                author: String(body.author || "Anonymous").slice(0, MAX_AUTHOR_LENGTH),
                text: text.slice(0, MAX_TEXT_LENGTH)
            });
            res.status(201).json({ comment });
        } catch (err) {
            next(err);
        }
    });

    app.delete("/api/comments/:id", async (req, res, next) => {
        try {
            await store.remove(req.params.id);
            res.status(204).end();
        } catch (err) {
            next(err);
        }
    });

    // eslint-disable-next-line no-unused-vars
    app.use((err, req, res, next) => {
        console.error(err);
        res.status(500).json({ error: "Internal server error" });
    });

    return app;
}

module.exports = { createApp };
