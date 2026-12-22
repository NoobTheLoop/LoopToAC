import * as fs from 'node:fs';
import * as path from 'node:path';
import { Language, languageOf, languages } from './language';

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

function writeNew(file: string, content: string | Buffer) {
    try {
        fs.writeFileSync(file, content, { flag: 'wx' });
    } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'EEXIST') {
            throw err;
        }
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

export function createSolution(source: string, setting: string, storage: string, warn: (message: string) => void) {
    if (fs.existsSync(source)) {
        return;
    }
    const language = languageOf(source);
    let content: string | Buffer;
    try {
        const file = templateFile(setting, path.dirname(source), storage, language);
        content = fs.readFileSync(file);
    } catch (err) {
        warn(`Could not read the ${languages[language].label} template. Using the built-in starter. ${(err as Error).message}`);
        content = starters[language];
    }
    writeNew(source, content);
}
