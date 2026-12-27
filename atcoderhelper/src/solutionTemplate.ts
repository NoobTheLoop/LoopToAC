import { isUtf8 } from 'node:buffer';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Language, languageOf, languages } from './language';
import { taskInfo } from './platform';

const starter = `#include <bits/stdc++.h>
using namespace std;

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);

    return 0;
}
`;

const starters = {
    cpp: starter,
    python: `import sys


def solve():
    input = sys.stdin.readline
    pass


if __name__ == "__main__":
    solve()
`
};

interface TemplateProblem {
    url: string;
    id: string;
    title: string;
    group?: string;
    timeLimitMs: number;
}

// Keep imported page text on one line inside a C++ or Python header comment.
function headerText(value: string) {
    return value.replace(/[\s\p{Cc}]+/gu, ' ').trim().replace(/\*\//g, '* /').replace(/\\$/, '\\.');
}

export function renderTemplate(template: string, problem: TemplateProblem, language: Language, now = new Date()) {
    const task = taskInfo(problem.url);
    if (!task) {
        throw new Error('Invalid problem URL');
    }
    const pad = (n: number) => String(n).padStart(2, '0');
    const values: Record<string, string> = {
        name: headerText(problem.title),
        group: headerText(problem.group ?? '') || problem.id.slice(0, problem.id.lastIndexOf(' ')),
        date: [now.getDate(), now.getMonth() + 1, now.getFullYear()].map(pad).join('-'),
        time: [now.getHours(), now.getMinutes(), now.getSeconds()].map(pad).join(':'),
        platform: task.platform,
        id: problem.id,
        url: task.url,
        timeLimit: problem.timeLimitMs + ' ms',
        language: languages[language].label
    };

    // Match only the original template. Titles can themselves contain dollar signs or tokens.
    const tokens = /\$(name|group|date|time|platform|id|url|timeLimit|language)\$|\$CURSOR_PLACEHOLDER\b/g;
    let content = '';
    let start = 0;
    let cursor: { line: number; character: number } | undefined;
    for (const match of template.matchAll(tokens)) {
        content += template.slice(start, match.index);
        if (match[1]) {
            content += values[match[1]];
        } else if (!cursor) {
            // VS Code omits the BOM and counts UTF-16 code units within a line.
            const lines = content.replace(/^\uFEFF/, '').split(/\r\n?|\n/);
            cursor = { line: lines.length - 1, character: lines[lines.length - 1].length };
        }
        start = match.index + match[0].length;
    }
    return { content: content + template.slice(start), cursor };
}

function writeNew(file: string, content: string | Buffer) {
    try {
        fs.writeFileSync(file, content, { flag: 'wx' });
        return true;
    } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'EEXIST') {
            throw err;
        }
        return false;
    }
}

export function templateFile(setting: string, folder: string | undefined, storage: string, language: Language = 'cpp') {
    const configured = setting.trim();
    if (configured) {
        if (!folder && !path.isAbsolute(configured)) {
            throw new Error('Open a workspace folder to resolve the relative template path.');
        }
        return path.resolve(folder ?? '', configured);
    }
    fs.mkdirSync(storage, { recursive: true });
    const file = path.join(storage, 'template' + languages[language].extension);
    writeNew(file, starters[language]);
    return file;
}

export function createSolution(source: string, setting: string, storage: string, warn: (message: string) => void,
    problem?: TemplateProblem) {
    if (fs.existsSync(source)) {
        return;
    }
    const language = languageOf(source);
    let content: Buffer;
    try {
        const file = templateFile(setting, path.dirname(source), storage, language);
        content = fs.readFileSync(file);
    } catch (err) {
        warn(`Could not read the ${languages[language].label} template. Using the built-in starter. ${(err as Error).message}`);
        content = Buffer.from(starters[language]);
    }
    // Keep legacy template encodings byte-for-byte instead of decoding them as UTF-8.
    if (problem && content.includes('$') && isUtf8(content)) {
        const rendered = renderTemplate(content.toString(), problem, language);
        return writeNew(source, rendered.content) ? rendered.cursor : undefined;
    }
    writeNew(source, content);
}
