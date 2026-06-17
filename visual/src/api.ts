/*
 *  Filter Context Comments - REST backend client.
 *
 *  Uses the standard fetch API. For these requests to be allowed out of the
 *  Power BI sandbox, the backend's domain must be listed under the "WebAccess"
 *  privilege in capabilities.json.
 */
"use strict";

export interface Comment {
    id: string;
    namespace: string;
    contextKey: string;
    contextSummary: string;
    author: string;
    text: string;
    createdAt: string;
}

export interface NewComment {
    namespace: string;
    contextKey: string;
    contextSummary: string;
    author: string;
    text: string;
}

export class CommentsApi {
    private readonly baseUrl: string;
    private readonly apiKey: string;

    constructor(baseUrl: string, apiKey?: string) {
        // Trim and drop any trailing slash so we can build paths predictably.
        this.baseUrl = (baseUrl || "").trim().replace(/\/+$/, "");
        this.apiKey = (apiKey || "").trim();
    }

    public get isConfigured(): boolean {
        return /^https?:\/\//i.test(this.baseUrl);
    }

    public async list(namespace: string, contextKey: string): Promise<Comment[]> {
        const url = `${this.baseUrl}/api/comments?namespace=${encodeURIComponent(namespace)}&contextKey=${encodeURIComponent(contextKey)}`;
        const res = await fetch(url, { method: "GET", headers: this.headers() });
        if (!res.ok) {
            throw new Error(`Failed to load comments (${res.status})`);
        }
        const body = await res.json();
        return (body && body.comments) || [];
    }

    public async create(comment: NewComment): Promise<Comment> {
        const res = await fetch(`${this.baseUrl}/api/comments`, {
            method: "POST",
            headers: this.headers(),
            body: JSON.stringify(comment)
        });
        if (!res.ok) {
            throw new Error(`Failed to post comment (${res.status})`);
        }
        const body = await res.json();
        return body.comment || body;
    }

    public async remove(id: string): Promise<void> {
        const res = await fetch(`${this.baseUrl}/api/comments/${encodeURIComponent(id)}`, {
            method: "DELETE",
            headers: this.headers()
        });
        if (!res.ok && res.status !== 404) {
            throw new Error(`Failed to delete comment (${res.status})`);
        }
    }

    private headers(): Record<string, string> {
        const h: Record<string, string> = { "Content-Type": "application/json" };
        if (this.apiKey) {
            h["x-api-key"] = this.apiKey;        // self-hosted reference backend
            h["x-functions-key"] = this.apiKey;  // Azure Functions backend
        }
        return h;
    }
}
