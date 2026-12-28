import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createSolution, renderTemplate, templateFile } from '../solutionTemplate';

suite('Solution placeholders', () => {
    const problem = {
        url: 'https://codeforces.com/problemset/problem/4/A?locale=en#examples',
        id: 'CF 4 A', title: 'A. Watermelon', group: 'Codeforces Beta Round 4 (Div. 2 Only)', timeLimitMs: 1000
    };

    test('expands the header using one local timestamp and the canonical task link', () => {
        const now = new Date(2026, 1, 3, 4, 5, 6);
        const template = '/* $name$ | $group$ | $time$ $date$\r\n$platform$ $id$ $url$ $timeLimit$ $language$ */\r\n'
            + 'void solve() {\r\n    $CURSOR_PLACEHOLDER\r\n}\r\n';
        const result = renderTemplate(template, problem, 'cpp', now);
        assert.equal(result.content, '/* A. Watermelon | Codeforces Beta Round 4 (Div. 2 Only) | 04:05:06 03-02-2026\r\n'
            + 'Codeforces CF 4 A https://codeforces.com/contest/4/problem/A 1000 ms C++ */\r\nvoid solve() {\r\n    \r\n}\r\n');
        assert.deepEqual(result.cursor, { line: 3, character: 4 });
    });

    test('uses the first marker after expansion and preserves BOM, Unicode, tabs and unknown tokens', () => {
        const template = '\uFEFF# $name$\t$CURSOR_PLACEHOLDER$name$ $other$ $1\n$CURSOR_PLACEHOLDER';
        const result = renderTemplate(template, { ...problem, title: '🍉 $id$' }, 'python');
        assert.equal(result.content, '\uFEFF# 🍉 $id$\t🍉 $id$ $other$ $1\n');
        assert.deepEqual(result.cursor, { line: 0, character: '# 🍉 $id$\t'.length });
    });

    test('keeps page text inside header comments and falls back to a short contest name', () => {
        const result = renderTemplate('/* $name$ | $group$ */', {
            ...problem, title: 'A. */\r\n $& $CURSOR_PLACEHOLDER', group: undefined
        }, 'cpp');
        assert.equal(result.content, '/* A. * / $& $CURSOR_PLACEHOLDER | CF 4 */');
        assert.equal(result.cursor, undefined);
    });
});

suite('C++ template imports', () => {
    let dir: string;
    let storage: string;
    const file = (name: string) => path.join(dir, name);
    const read = (name: string) => fs.readFileSync(file(name), 'utf8');
    const create = (name: string, setting = '') => createSolution(file(name), setting, storage, assert.fail);

    setup(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'looptoac-template-'));
        storage = file('storage');
    });
    teardown(() => fs.rmSync(dir, { recursive: true }));

    test('default starter can be edited and is never regenerated over edits', () => {
        create('A.cpp');
        assert.match(read('A.cpp'), /int main/);
        fs.writeFileSync(templateFile('', undefined, storage), '// edited');
        create('B.cpp');
        assert.equal(read('B.cpp'), '// edited');
    });

    test('reads saved content on each import and supports changing paths', () => {
        fs.writeFileSync(file('my template.cpp'), '// π\r\n');
        create('A.cpp', file('my template.cpp'));
        assert.equal(read('A.cpp'), '// π\r\n');
        fs.writeFileSync(file('my template.cpp'), '// changed');
        create('B.cpp', 'my template.cpp');
        assert.equal(read('B.cpp'), '// changed');
        fs.writeFileSync(file('new.cpp'), '// alternate');
        create('C.cpp', 'new.cpp');
        assert.equal(read('C.cpp'), '// alternate');
    });

    test('copies legacy template bytes with ordinary dollar signs unchanged', () => {
        const bytes = Buffer.from('// café costs $2\r\n', 'latin1');
        fs.writeFileSync(file('legacy.cpp'), bytes);
        const cursor = createSolution(file('A.cpp'), 'legacy.cpp', storage, assert.fail, {
            url: 'https://atcoder.jp/contests/abc350/tasks/abc350_a', id: 'ABC 350 A', title: 'A - Demo', timeLimitMs: 2000
        });
        assert.equal(cursor, undefined);
        assert.deepEqual(fs.readFileSync(file('A.cpp')), bytes);
    });

    test('reimport skips template reads and preserves solutions including empty files', () => {
        for (const content of ['// solved', '']) {
            fs.writeFileSync(file('A.cpp'), content);
            create('A.cpp', 'missing.cpp');
            assert.equal(read('A.cpp'), content);
        }
    });

    test('warns and uses the built-in starter for missing files', () => {
        const warnings: string[] = [];
        createSolution(file('A.cpp'), 'missing.cpp', storage, msg => warnings.push(msg));
        assert.equal(warnings.length, 1);
        assert.match(read('A.cpp'), /int main/);
    });
});
