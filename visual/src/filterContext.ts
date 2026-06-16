/*
 *  Filter Context Comments - active filter/slicer context extraction.
 *
 *  Power BI custom visuals run sandboxed and can only "see" the filter state
 *  through two channels:
 *    1. options.jsonFilters  - explicit filters applied to the visual
 *                              (filter pane, page/report level filters, drill).
 *    2. the bound dataView    - the (already filtered) values of any fields the
 *                              author dropped into the "Filter context fields"
 *                              well. Slicer selections show up here as a reduced
 *                              set of category values.
 *
 *  We combine both into a single canonical descriptor, then hash it into a
 *  stable `key`. Two users looking at the same filtered view produce the same
 *  key, so they see the same comment thread.
 */
"use strict";

import powerbi from "powerbi-visuals-api";
import VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
import DataView = powerbi.DataView;

export interface ContextPart {
    /** "table.column" identifier, used to dedupe. */
    field: string;
    /** Human readable description shown to the user. */
    description: string;
    /** Canonical token contributed to the hash. */
    canonical: string;
}

export interface FilterContext {
    /** Stable key identifying this filtered view. */
    key: string;
    /** Human readable one-line summary of the active filters. */
    summary: string;
    parts: ContextPart[];
    /** True when no filters / no context fields are in effect. */
    isEmpty: boolean;
}

const MAX_VALUES_IN_DESCRIPTION = 6;
const UNFILTERED_KEY = "__ALL__";

/** Extract the active filter context from the current update. */
export function extractContext(options: VisualUpdateOptions): FilterContext {
    const dataView: DataView | undefined = options.dataViews && options.dataViews[0];
    const parts: ContextPart[] = [];

    collectFromDataView(dataView, parts);
    collectFromJsonFilters(options, parts);

    // Dedupe by canonical token, then sort for a deterministic ordering.
    const seen = new Set<string>();
    const unique = parts.filter(p => {
        if (seen.has(p.canonical)) {
            return false;
        }
        seen.add(p.canonical);
        return true;
    });
    unique.sort((a, b) => (a.canonical < b.canonical ? -1 : a.canonical > b.canonical ? 1 : 0));

    if (unique.length === 0) {
        return {
            key: UNFILTERED_KEY,
            summary: "No filters applied — comments here apply to the whole page.",
            parts: [],
            isEmpty: true
        };
    }

    const canonical = unique.map(p => p.canonical).join("||");
    return {
        key: hashString(canonical),
        summary: unique.map(p => p.description).join("  •  "),
        parts: unique,
        isEmpty: false
    };
}

/** Read the (already filtered) distinct values of any bound context fields. */
function collectFromDataView(dataView: DataView | undefined, parts: ContextPart[]): void {
    const categories = dataView && dataView.categorical && dataView.categorical.categories;
    if (!categories) {
        return;
    }

    for (const category of categories) {
        const source = category.source;
        const field = source.queryName || source.displayName || "field";
        const displayName = source.displayName || field;

        const distinct = Array.from(new Set((category.values || []).map(formatValue)));
        distinct.sort();
        if (distinct.length === 0) {
            continue;
        }

        parts.push({
            field,
            description: `${displayName}: ${describeValues(distinct)}`,
            canonical: `cat:${field}=[${distinct.join("|")}]`
        });
    }
}

/** Parse explicit filters carried on options.jsonFilters. */
function collectFromJsonFilters(options: VisualUpdateOptions, parts: ContextPart[]): void {
    // jsonFilters is loosely typed across filter kinds; handle defensively.
    const filters: any[] = (options as any).jsonFilters || [];
    for (const filter of filters) {
        if (!filter) {
            continue;
        }
        const field = describeTarget(filter.target);
        const name = targetColumnName(filter.target) || field;

        if (Array.isArray(filter.values) && filter.operator) {
            // Basic filter (e.g. from a slicer or the filter pane): operator + values.
            const values = filter.values.map(basicValueToString);
            values.sort();
            parts.push({
                field,
                description: `${name} ${humanOperator(filter.operator)} ${describeValues(values)}`,
                canonical: `flt:${field}:${filter.operator}=[${values.join("|")}]`
            });
        } else if (Array.isArray(filter.conditions)) {
            // Advanced filter: a set of operator/value conditions.
            const conds = filter.conditions.map((c: any) => `${c.operator}:${formatValue(c.value)}`);
            conds.sort();
            const human = filter.conditions
                .map((c: any) => `${humanOperator(c.operator)} ${formatValue(c.value)}`)
                .join(` ${filter.logicalOperator || "And"} `);
            parts.push({
                field,
                description: `${name} ${human}`,
                canonical: `adv:${field}:${filter.logicalOperator || "And"}=[${conds.join("|")}]`
            });
        } else {
            // Unknown filter shape — fold the whole thing into the key so it is
            // still distinct, even if we can't describe it nicely.
            parts.push({
                field: field || "filter",
                description: `${name || "Filter"} applied`,
                canonical: `raw:${stableStringify(filter)}`
            });
        }
    }
}

/** "table.column" / "table.measure" / joined tuple target. */
function describeTarget(target: any): string {
    if (!target) {
        return "";
    }
    if (Array.isArray(target)) {
        return target.map(describeTarget).join("+");
    }
    const table = target.table ? `${target.table}.` : "";
    const col = target.column || target.measure || target.hierarchyLevel || target.hierarchy || "";
    return `${table}${col}`;
}

function targetColumnName(target: any): string {
    if (!target) {
        return "";
    }
    if (Array.isArray(target)) {
        return target.map(targetColumnName).filter(Boolean).join(" + ");
    }
    return target.column || target.measure || target.hierarchyLevel || target.hierarchy || "";
}

function humanOperator(op: string): string {
    switch (op) {
        case "In": return "is";
        case "NotIn": return "is not";
        case "All": return "is anything";
        case "LessThan": return "<";
        case "LessThanOrEqual": return "<=";
        case "GreaterThan": return ">";
        case "GreaterThanOrEqual": return ">=";
        case "Is": return "=";
        case "IsNot": return "≠";
        case "Contains": return "contains";
        case "DoesNotContain": return "does not contain";
        case "StartsWith": return "starts with";
        case "IsBlank": return "is blank";
        case "IsNotBlank": return "is not blank";
        default: return op || "";
    }
}

function describeValues(values: string[]): string {
    if (values.length <= MAX_VALUES_IN_DESCRIPTION) {
        return values.join(", ");
    }
    const shown = values.slice(0, MAX_VALUES_IN_DESCRIPTION).join(", ");
    return `${shown} (+${values.length - MAX_VALUES_IN_DESCRIPTION} more)`;
}

function basicValueToString(v: any): string {
    // Basic filter values may be primitives or { value } wrappers.
    if (v !== null && typeof v === "object" && "value" in v) {
        return formatValue(v.value);
    }
    return formatValue(v);
}

function formatValue(v: powerbi.PrimitiveValue | any): string {
    if (v === null || v === undefined || v === "") {
        return "(blank)";
    }
    if (v instanceof Date) {
        return v.toISOString();
    }
    return String(v);
}

/** Deterministic JSON.stringify with sorted object keys. */
function stableStringify(value: any): string {
    if (value === null || typeof value !== "object") {
        return JSON.stringify(value);
    }
    if (Array.isArray(value)) {
        return `[${value.map(stableStringify).join(",")}]`;
    }
    const keys = Object.keys(value).sort();
    return `{${keys.map(k => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(",")}}`;
}

/**
 * Two independent FNV-1a passes combined into a 64-bit hex string. Not a
 * cryptographic hash, but the 64-bit space makes accidental collisions between
 * distinct filter states effectively impossible for realistic report usage.
 */
export function hashString(s: string): string {
    let h1 = 0x811c9dc5;
    let h2 = 0x811c9dc5 ^ 0x5a5a5a5a;
    for (let i = 0; i < s.length; i++) {
        const c = s.charCodeAt(i);
        h1 ^= c;
        h1 = Math.imul(h1, 0x01000193);
        h2 ^= c;
        h2 = Math.imul(h2, 0x01000193);
        h2 ^= h2 >>> 7;
    }
    const hex = (n: number) => (n >>> 0).toString(16).padStart(8, "0");
    return hex(h1) + hex(h2);
}
