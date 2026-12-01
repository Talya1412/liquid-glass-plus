/*
 * Equicord UserPlugin: VideoWallpaper (Safe WE Property Condition Evaluator)
 * Adapted from dsh-wallpaper-engine src/core/we-cond.js (MIT)
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

const WE_COND_OPS = ["===", "!==", "&&", "||", "==", "!=", ">=", "<=", ">", "<", "!", "(", ")", ".", "-"] as const;

type CondToken =
    | { k: "str"; v: string; }
    | { k: "num"; v: string; }
    | { k: "id"; v: string; }
    | { k: "op"; v: string; };

type CondFn = (values: Record<string, unknown>) => unknown;

const condCache = new Map<string, ((values: Record<string, unknown>) => boolean) | null>();
const COND_CACHE_LIMIT = 512;

function normalizeConditionKey(expr: string): string {
    const trimmed = expr.trim();
    let normalized = "";
    let quote = "";
    let pendingSpace = false;

    for (let i = 0; i < trimmed.length; i++) {
        const ch = trimmed[i];
        if (quote) {
            normalized += ch;
            if (ch === quote) quote = "";
            continue;
        }
        if (ch === "'" || ch === "\"") {
            if (pendingSpace && normalized) normalized += " ";
            pendingSpace = false;
            quote = ch;
            normalized += ch;
            continue;
        }
        if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
            pendingSpace = true;
            continue;
        }
        if (pendingSpace && normalized) normalized += " ";
        pendingSpace = false;
        normalized += ch;
    }

    return normalized;
}

function tokenize(src: string): CondToken[] {
    const out: CondToken[] = [];
    let i = 0;
    while (i < src.length) {
        const ch = src[i];
        if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
            i++;
            continue;
        }
        if (ch === "'" || ch === "\"") {
            const end = src.indexOf(ch, i + 1);
            if (end < 0) throw new Error("unterminated string");
            out.push({ k: "str", v: src.slice(i + 1, end) });
            i = end + 1;
            continue;
        }
        if (ch >= "0" && ch <= "9") {
            let j = i;
            while (j < src.length && /[0-9.]/.test(src[j])) j++;
            out.push({ k: "num", v: src.slice(i, j) });
            i = j;
            continue;
        }
        if (/[A-Za-z_$]/.test(ch)) {
            let j = i;
            while (j < src.length && /[A-Za-z0-9_$]/.test(src[j])) j++;
            out.push({ k: "id", v: src.slice(i, j) });
            i = j;
            continue;
        }
        const op = WE_COND_OPS.find(o => src.startsWith(o, i));
        if (!op) throw new Error(`bad char: ${ch}`);
        out.push({ k: "op", v: op });
        i += op.length;
    }
    return out;
}

function looseEq(a: unknown, b: unknown): boolean {
    if (a === b) return true;
    if (a === undefined || a === null || b === undefined || b === null) {
        return (a === undefined || a === null) && (b === undefined || b === null);
    }
    if (typeof a === typeof b) return false;
    const na = Number(a);
    const nb = Number(b);
    return !Number.isNaN(na) && !Number.isNaN(nb) && na === nb;
}

function numCmp(a: unknown, b: unknown, op: string): boolean {
    const x = Number(a);
    const y = Number(b);
    if (Number.isNaN(x) || Number.isNaN(y)) return false;
    if (op === ">") return x > y;
    if (op === "<") return x < y;
    if (op === ">=") return x >= y;
    return x <= y;
}

function parse(tokens: CondToken[]): CondFn {
    let pos = 0;
    const peek = () => tokens[pos];
    const eat = (v: string) => {
        const t = peek();
        if (!t || t.k !== "op" || t.v !== v) throw new Error(`expected ${v}`);
        pos++;
    };

    const or = (): CondFn => {
        let left = and();
        while (peek()?.k === "op" && peek().v === "||") {
            pos++;
            const right = and();
            const l = left;
            left = values => Boolean(l(values)) || Boolean(right(values));
        }
        return left;
    };

    const and = (): CondFn => {
        let left = cmp();
        while (peek()?.k === "op" && peek().v === "&&") {
            pos++;
            const right = cmp();
            const l = left;
            left = values => Boolean(l(values)) && Boolean(right(values));
        }
        return left;
    };

    const cmp = (): CondFn => {
        const left = unary();
        const t = peek();
        if (t && t.k === "op" && ["==", "!=", "===", "!==", ">", "<", ">=", "<="].includes(t.v)) {
            pos++;
            const right = unary();
            const op = t.v;
            if (op === "==") return values => looseEq(left(values), right(values));
            if (op === "!=") return values => !looseEq(left(values), right(values));
            if (op === "===") return values => left(values) === right(values);
            if (op === "!==") return values => left(values) !== right(values);
            return values => numCmp(left(values), right(values), op);
        }
        return left;
    };

    const unary = (): CondFn => {
        const t = peek();
        if (t && t.k === "op" && t.v === "!") {
            pos++;
            const inner = unary();
            return values => !inner(values);
        }
        if (t && t.k === "op" && t.v === "-") {
            pos++;
            const inner = unary();
            return values => -Number(inner(values));
        }
        return primary();
    };

    const primary = (): CondFn => {
        const t = peek();
        if (!t) throw new Error("unexpected end");
        if (t.k === "op" && t.v === "(") {
            pos++;
            const inner = or();
            eat(")");
            return inner;
        }
        if (t.k === "num") {
            pos++;
            const n = Number(t.v);
            if (Number.isNaN(n)) throw new Error("bad num");
            return () => n;
        }
        if (t.k === "str") {
            pos++;
            const s = t.v;
            return () => s;
        }
        if (t.k === "id") {
            pos++;
            if (t.v === "true") return () => true;
            if (t.v === "false") return () => false;
            const name = t.v;
            if (peek()?.k === "op" && peek().v === ".") {
                pos++;
                const member = peek();
                if (!member || member.k !== "id" || member.v !== "value") throw new Error("only .value supported");
                pos++;
            }
            return values => values[name];
        }
        throw new Error("unexpected token");
    };

    const root = or();
    if (pos !== tokens.length) throw new Error("trailing tokens");
    return root;
}

/** Evaluate a Wallpaper Engine property visibility expression safely (fail-open). */
export function weEvalCondition(expr: string | undefined, values: Record<string, unknown>): boolean {
    if (!expr || !String(expr).trim()) return true;
    const key = normalizeConditionKey(String(expr));
    let compiled: ((values: Record<string, unknown>) => boolean) | null | undefined;
    if (condCache.has(key)) {
        compiled = condCache.get(key);
        condCache.delete(key);
        condCache.set(key, compiled!);
    } else {
        try {
            const ast = parse(tokenize(key));
            compiled = v => Boolean(ast(v));
        } catch {
            compiled = null;
        }
        if (condCache.size >= COND_CACHE_LIMIT) {
            const oldestKey = condCache.keys().next().value;
            if (oldestKey !== undefined) condCache.delete(oldestKey);
        }
        condCache.set(key, compiled!);
    }
    if (!compiled) return true;
    try {
        return compiled(values);
    } catch {
        return true;
    }
}
