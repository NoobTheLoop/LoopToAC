import type { Memento } from 'vscode';
import * as path from 'node:path';
import { validLimit } from './timeLimit';
import { taskInfo } from './platform';
import { isSolution, Language, languageOf, languages } from './language';

export interface Sample {
    input: string;
    output: string;
}

export interface ProblemSession {
    title: string;
    group?: string;
    url: string;
    filename: string;
    /** The user's override. */
    timeLimitMs?: number;
    /** The limit read from the task page at the last import that found one. */
    importedTimeLimitMs?: number;
    samples: Sample[];
    /** The samples from the last import, kept apart from the user's edits. Missing in older sessions. */
    imported?: Sample[];
}

const sameSamples = (a: Sample[], b: Sample[]) =>
    a.length === b.length && a.every((s, i) => s.input === b[i].input && s.output === b[i].output);

// Without a record of the import (sessions from older versions), only an empty
// list is treated as unedited: usually the first import found no samples.
function edited(session: ProblemSession) {
    return session.imported ? !sameSamples(session.samples, session.imported) : session.samples.length > 0;
}

export function normalizeTaskUrl(rawUrl: string): string {
    const task = taskInfo(rawUrl);
    if (task) {
        return task.url;
    }
    try {
        const parsed = new URL(rawUrl);
        return parsed.origin + parsed.pathname.replace(/\/+$/, '');
    } catch {
        return rawUrl;
    }
}

// The displayed index wins over the task slug (e.g. old numeric IDs and
// problems shared between two contests). Keep leading zeroes in contest IDs.
export function problemName(url: string, title: string): string {
    const info = taskInfo(url);
    if (!info) {
        throw new Error('Invalid problem URL');
    }
    if (info.platform === 'Codeforces') {
        return info.contest + ' ' + info.index;
    }
    const { contest, index: task } = info;
    const words = (id: string) => id.replace(/[-_]+/g, ' ')
        .replace(/([a-z])(\d)/gi, '$1 $2')
        .replace(/(\d)([a-z])/gi, '$1 $2').trim().toUpperCase();
    const label = title.trim().match(/^([a-z0-9]+(?:[-_][a-z0-9]+)*)\s+[-–—]\s+/i)?.[1];
    const suffix = task.startsWith(contest + '_') ? task.slice(contest.length + 1) : task;
    const index = label ?? suffix;
    return (words(contest) || 'ATCODER') + ' ' + (index.toLowerCase() === 'ex' ? 'Ex' : index.toUpperCase());
}

const storageKey = 'atcoderhelper.sessions.v1';

// Keep the original C++ keys so existing snapshots and their active tab still load.
function sessionKey(url: string, language: Language) {
    return normalizeTaskUrl(url) + (language === 'python' ? '#python' : '');
}

interface Snapshot {
    active: string;
    problems: ProblemSession[];
}

export class SessionStore {
    private problems = new Map<string, ProblemSession>();
    private active = '';
    private timer?: NodeJS.Timeout;
    private pending: Promise<void> = Promise.resolve();

    constructor(private state: Pick<Memento, 'get' | 'update'>,
                private onError: (err: unknown) => void) {
        const saved = state.get<Snapshot>(storageKey);
        if (saved && Array.isArray(saved.problems)) {
            for (const p of saved.problems) {
                if (p && typeof p.url === 'string' && typeof p.title === 'string'
                    && typeof p.filename === 'string' && path.basename(p.filename) === p.filename
                    && isSolution(p.filename) && Array.isArray(p.samples)) {
                    if (p.imported !== undefined && !Array.isArray(p.imported)) {
                        delete p.imported;
                    }
                    this.problems.set(sessionKey(p.url, languageOf(p.filename)), p);
                }
            }
            this.active = saved.active;
        }
    }

    get current() {
        return this.problems.get(this.active);
    }

    get(url: string, language: Language = 'cpp') {
        return this.problems.get(sessionKey(url, language));
    }

    values() {
        return this.problems.values();
    }

    // Imported files live directly under the first workspace folder.
    selectFile(root: string, file: string) {
        const matches = [...this.values()].filter(p =>
            path.relative(path.join(root, p.filename), file) === '');
        if (matches.length !== 1) {
            return undefined;
        }
        const session = matches[0];
        if (this.current !== session) {
            this.active = sessionKey(session.url, languageOf(session.filename));
            this.save();
        }
        return session;
    }

    filenameFor(url: string, stem: string, language: Language = 'cpp') {
        const existing = this.get(url, language);
        if (existing) {
            return existing.filename;
        }
        const used = new Set([...this.values()].map(p => p.filename.toLowerCase()));
        const extension = languages[language].extension;
        let filename = stem + extension;
        for (let i = 2; used.has(filename.toLowerCase()); i++) {
            filename = stem + '_' + i + extension;
        }
        return filename;
    }

    open(url: string, title: string, filename: string, samples: Sample[], importedTimeLimitMs?: unknown, group?: string) {
        this.active = sessionKey(url, languageOf(filename));
        const previous = this.current;
        const session = {
            url, title, group: group ?? previous?.group,
            timeLimitMs: previous?.timeLimitMs,
            importedTimeLimitMs: validLimit(importedTimeLimitMs) ? importedTimeLimitMs : previous?.importedTimeLimitMs,
            filename: previous?.filename ?? filename,
            samples: previous && edited(previous) ? previous.samples : samples,
            imported: samples
        };
        this.problems.set(this.active, session);
        this.save();
        return session;
    }

    /** Replaces the user's cases with the last imported samples. */
    resetSamples(url: string, language: Language = 'cpp') {
        const key = sessionKey(url, language);
        const session = this.problems.get(key);
        if (!session?.imported) {
            return undefined;
        }
        const reset = { ...session, samples: session.imported };
        this.problems.set(key, reset);
        this.save();
        return reset;
    }

    updateLimit(url: string, timeLimitMs?: number, language: Language = 'cpp') {
        const key = sessionKey(url, language);
        const session = this.problems.get(key);
        if (session) {
            this.problems.set(key, { ...session, timeLimitMs });
            this.save();
        }
    }

    updateSamples(url: string, samples: Sample[], language: Language = 'cpp') {
        const key = sessionKey(url, language);
        const session = this.problems.get(key);
        if (session) {
            this.problems.set(key, { ...session, samples });
            clearTimeout(this.timer);
            this.timer = setTimeout(() => this.save(), 250);
        }
    }

    private save() {
        clearTimeout(this.timer);
        this.timer = undefined;
        const snapshot: Snapshot = { active: this.active, problems: [...this.values()] };
        this.pending = this.pending.then(() => this.state.update(storageKey, snapshot))
            .catch(this.onError);
    }

    flush() {
        if (this.timer) {
            this.save();
        }
        return this.pending;
    }
}
