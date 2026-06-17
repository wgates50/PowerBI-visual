"use strict";

/*
 * JsonStore - a zero-dependency, file-backed store for comments.
 *
 * It is intentionally simple so the reference backend runs with no database to
 * set up. The public methods (init / list / add / remove) form the contract you
 * would re-implement against a real database (Postgres, Cosmos DB, Azure Table,
 * etc.) for production. See README.md for guidance.
 */

const fs = require("fs");
const path = require("path");
const { randomUUID } = require("crypto");

class JsonStore {
    constructor(filePath) {
        this.filePath = filePath;
        this.comments = [];
        // Serializes writes so concurrent requests can't clobber the file.
        this._writeChain = Promise.resolve();
        this._load();
    }

    _load() {
        try {
            const raw = fs.readFileSync(this.filePath, "utf8");
            const parsed = JSON.parse(raw);
            this.comments = Array.isArray(parsed) ? parsed : [];
        } catch {
            this.comments = [];
            fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
        }
    }

    _persist() {
        const snapshot = JSON.stringify(this.comments, null, 2);
        this._writeChain = this._writeChain.then(() =>
            fs.promises
                .mkdir(path.dirname(this.filePath), { recursive: true })
                .then(() => fs.promises.writeFile(this.filePath, snapshot, "utf8"))
                .catch(err => console.error("Failed to persist comments:", err))
        );
        return this._writeChain;
    }

    /** Comments for one filtered view, oldest first. */
    async list(namespace, contextKey) {
        return this.comments
            .filter(c => c.namespace === namespace && c.contextKey === contextKey)
            .sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
    }

    async add({ namespace, contextKey, contextSummary, author, text }) {
        const comment = {
            id: randomUUID(),
            namespace,
            contextKey,
            contextSummary,
            author,
            text,
            createdAt: new Date().toISOString()
        };
        this.comments.push(comment);
        await this._persist();
        return comment;
    }

    async remove(id) {
        const before = this.comments.length;
        this.comments = this.comments.filter(c => c.id !== id);
        const removed = this.comments.length < before;
        if (removed) {
            await this._persist();
        }
        return removed;
    }
}

module.exports = { JsonStore };
