/*
 *  Filter Context Comments
 *
 *  A Power BI custom visual that lets report users post comments which are
 *  attached to the active filter / slicer state of the page they are viewing.
 *  Comments are persisted in an external REST backend (see ../backend), so they
 *  survive across sessions and are shared between all viewers.
 */
"use strict";

import powerbi from "powerbi-visuals-api";
import { FormattingSettingsService } from "powerbi-visuals-utils-formattingmodel";
import "./../style/visual.less";

import IVisual = powerbi.extensibility.visual.IVisual;
import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
import VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import IVisualEventService = powerbi.extensibility.IVisualEventService;

import { VisualFormattingSettingsModel } from "./settings";
import { extractContext, FilterContext } from "./filterContext";
import { CommentsApi, Comment } from "./api";

const AUTHOR_STORAGE_KEY = "fcc.author";

export class Visual implements IVisual {
    private readonly host: IVisualHost;
    private readonly events: IVisualEventService;
    private readonly formattingSettingsService: FormattingSettingsService;
    private formattingSettings: VisualFormattingSettingsModel;

    // Runtime state
    private api: CommentsApi;
    private namespace = "default";
    private allowDelete = false;
    private context: FilterContext;
    private comments: Comment[] = [];
    private loadedKey: string | null = null;
    private isPosting = false;

    // DOM references
    private titleEl: HTMLElement;
    private summaryEl: HTMLElement;
    private statusEl: HTMLElement;
    private listEl: HTMLElement;
    private composerEl: HTMLElement;
    private authorInput: HTMLInputElement;
    private textArea: HTMLTextAreaElement;
    private postButton: HTMLButtonElement;

    constructor(options: VisualConstructorOptions) {
        this.host = options.host;
        this.events = options.host.eventService;
        this.formattingSettingsService = new FormattingSettingsService();
        this.buildScaffold(options.element);
    }

    public update(options: VisualUpdateOptions): void {
        this.events.renderingStarted(options);
        try {
            const dataView = options.dataViews && options.dataViews[0];
            try {
                this.formattingSettings = this.formattingSettingsService
                    .populateFormattingSettingsModel(VisualFormattingSettingsModel, dataView);
            } catch {
                this.formattingSettings = new VisualFormattingSettingsModel();
            }

            const backend = this.formattingSettings.backend;
            const commentsCard = this.formattingSettings.comments;

            this.api = new CommentsApi(backend.apiBaseUrl.value, backend.apiKey.value);
            this.namespace = (backend.namespace.value || "default").trim() || "default";
            this.allowDelete = !!commentsCard.allowDelete.value;

            // Header
            this.titleEl.textContent = (commentsCard.title.value || "Comments").trim() || "Comments";
            this.context = extractContext(options);
            this.summaryEl.textContent = this.context.summary;
            this.summaryEl.title = this.context.summary;

            this.initAuthorDefault(commentsCard.defaultAuthor.value);
            this.textArea.placeholder = "Add a comment for this view…";

            if (!this.api.isConfigured) {
                this.setComposerEnabled(false);
                this.comments = [];
                this.loadedKey = null;
                this.renderList();
                this.setStatus(
                    "Set the API base URL in the Format pane → Backend to start collecting comments.",
                    "info"
                );
                this.events.renderingFinished(options);
                return;
            }

            this.setComposerEnabled(true);

            if (this.context.key !== this.loadedKey) {
                this.loadComments(this.context.key);
            } else {
                this.renderList();
            }

            this.events.renderingFinished(options);
        } catch (error) {
            this.setStatus(`Unexpected error: ${String(error)}`, "error");
            this.events.renderingFailed(options, String(error));
        }
    }

    public getFormattingModel(): powerbi.visuals.FormattingModel {
        return this.formattingSettingsService.buildFormattingModel(this.formattingSettings);
    }

    // --- Data loading ------------------------------------------------------

    private loadComments(key: string): void {
        this.loadedKey = key;
        this.setStatus("Loading comments…", "info");
        this.renderList();
        this.api.list(this.namespace, key)
            .then(comments => {
                if (this.loadedKey !== key) {
                    return; // a newer filter context superseded this request
                }
                this.comments = comments;
                this.setStatus("", "info");
                this.renderList();
            })
            .catch(err => {
                if (this.loadedKey !== key) {
                    return;
                }
                this.comments = [];
                this.renderList();
                this.setStatus(`Could not load comments: ${err.message}`, "error");
            });
    }

    private postComment(): void {
        if (this.isPosting || !this.api || !this.api.isConfigured || !this.context) {
            return;
        }
        const text = this.textArea.value.trim();
        if (!text) {
            this.textArea.focus();
            return;
        }
        const author = (this.authorInput.value || "").trim() || "Anonymous";
        this.rememberAuthor(author);

        this.isPosting = true;
        this.setComposerEnabled(true);
        this.postButton.disabled = true;
        this.setStatus("Posting…", "info");

        const key = this.context.key;
        this.api.create({
            namespace: this.namespace,
            contextKey: key,
            contextSummary: this.context.summary,
            author,
            text
        })
            .then(created => {
                this.isPosting = false;
                this.postButton.disabled = false;
                this.textArea.value = "";
                // Only show it if the user is still on the same view.
                if (this.loadedKey === key) {
                    this.comments.push(created);
                    this.renderList();
                }
                this.setStatus("", "info");
            })
            .catch(err => {
                this.isPosting = false;
                this.postButton.disabled = false;
                this.setStatus(`Could not post comment: ${err.message}`, "error");
            });
    }

    private deleteComment(id: string): void {
        this.api.remove(id)
            .then(() => {
                this.comments = this.comments.filter(c => c.id !== id);
                this.renderList();
            })
            .catch(err => this.setStatus(`Could not delete comment: ${err.message}`, "error"));
    }

    // --- Rendering ---------------------------------------------------------

    private buildScaffold(root: HTMLElement): void {
        root.replaceChildren();
        const container = el("div", "fcc-root");

        const header = el("div", "fcc-header");
        this.titleEl = el("div", "fcc-title", "Comments");
        const contextRow = el("div", "fcc-context");
        const tag = el("span", "fcc-context-label", "This view");
        this.summaryEl = el("span", "fcc-context-summary");
        contextRow.appendChild(tag);
        contextRow.appendChild(this.summaryEl);
        header.appendChild(this.titleEl);
        header.appendChild(contextRow);

        this.statusEl = el("div", "fcc-status");
        this.listEl = el("div", "fcc-list");

        // Composer
        this.composerEl = el("div", "fcc-composer");
        this.authorInput = document.createElement("input");
        this.authorInput.type = "text";
        this.authorInput.className = "fcc-author";
        this.authorInput.placeholder = "Your name";
        this.authorInput.setAttribute("aria-label", "Your name");

        this.textArea = document.createElement("textarea");
        this.textArea.className = "fcc-text";
        this.textArea.rows = 2;
        this.textArea.placeholder = "Add a comment for this view…";
        this.textArea.setAttribute("aria-label", "Comment text");
        // Ctrl/Cmd+Enter to post.
        this.textArea.addEventListener("keydown", (e: KeyboardEvent) => {
            if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                e.preventDefault();
                this.postComment();
            }
        });

        const actions = el("div", "fcc-actions");
        this.postButton = document.createElement("button");
        this.postButton.className = "fcc-post";
        this.postButton.type = "button";
        this.postButton.textContent = "Post";
        this.postButton.addEventListener("click", () => this.postComment());
        actions.appendChild(this.postButton);

        this.composerEl.appendChild(this.authorInput);
        this.composerEl.appendChild(this.textArea);
        this.composerEl.appendChild(actions);

        container.appendChild(header);
        container.appendChild(this.statusEl);
        container.appendChild(this.listEl);
        container.appendChild(this.composerEl);
        root.appendChild(container);
    }

    private renderList(): void {
        this.listEl.replaceChildren();

        const sorted = this.comments.slice().sort((a, b) => {
            const ta = Date.parse(a.createdAt) || 0;
            const tb = Date.parse(b.createdAt) || 0;
            return tb - ta; // newest first
        });

        if (sorted.length === 0) {
            const empty = el("div", "fcc-empty",
                this.loadedKey ? "No comments yet for this view. Be the first to add one." : "");
            this.listEl.appendChild(empty);
            return;
        }

        for (const comment of sorted) {
            const card = el("div", "fcc-comment");

            const meta = el("div", "fcc-comment-meta");
            const author = el("span", "fcc-comment-author", comment.author || "Anonymous");
            const time = el("span", "fcc-comment-time", timeAgo(comment.createdAt));
            time.title = comment.createdAt || "";
            meta.appendChild(author);
            meta.appendChild(time);

            if (this.allowDelete) {
                const del = document.createElement("button");
                del.className = "fcc-delete";
                del.type = "button";
                del.title = "Delete comment";
                del.textContent = "×";
                del.addEventListener("click", () => this.deleteComment(comment.id));
                meta.appendChild(del);
            }

            // textContent (not innerHTML) so comment text can never inject markup.
            const body = el("div", "fcc-comment-body");
            body.textContent = comment.text || "";

            card.appendChild(meta);
            card.appendChild(body);
            this.listEl.appendChild(card);
        }
    }

    private setStatus(message: string, kind: "info" | "error"): void {
        this.statusEl.textContent = message || "";
        this.statusEl.className = "fcc-status" + (message ? ` fcc-status-${kind}` : "");
    }

    private setComposerEnabled(enabled: boolean): void {
        this.composerEl.style.display = enabled ? "" : "none";
        this.authorInput.disabled = !enabled;
        this.textArea.disabled = !enabled;
        this.postButton.disabled = !enabled || this.isPosting;
    }

    // --- Author persistence ------------------------------------------------

    private initAuthorDefault(settingDefault: string): void {
        if (this.authorInput.value) {
            return;
        }
        const remembered = this.readAuthor();
        this.authorInput.value = remembered || (settingDefault || "").trim();
    }

    private rememberAuthor(author: string): void {
        try {
            window.localStorage.setItem(AUTHOR_STORAGE_KEY, author);
        } catch {
            // localStorage may be unavailable in the sandbox; ignore.
        }
    }

    private readAuthor(): string {
        try {
            return window.localStorage.getItem(AUTHOR_STORAGE_KEY) || "";
        } catch {
            return "";
        }
    }
}

// --- small helpers ---------------------------------------------------------

function el(tag: string, className?: string, text?: string): HTMLElement {
    const node = document.createElement(tag);
    if (className) {
        node.className = className;
    }
    if (text !== undefined) {
        node.textContent = text;
    }
    return node;
}

function timeAgo(iso: string): string {
    const then = Date.parse(iso);
    if (isNaN(then)) {
        return "";
    }
    const seconds = Math.max(0, (Date.now() - then) / 1000);
    if (seconds < 60) {
        return "just now";
    }
    const minutes = seconds / 60;
    if (minutes < 60) {
        return `${Math.floor(minutes)}m ago`;
    }
    const hours = minutes / 60;
    if (hours < 24) {
        return `${Math.floor(hours)}h ago`;
    }
    const days = hours / 24;
    if (days < 7) {
        return `${Math.floor(days)}d ago`;
    }
    return new Date(then).toLocaleDateString();
}
