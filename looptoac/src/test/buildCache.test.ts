import * as assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { clearBuildCache, dependencies, replaceFile, withBuild } from '../buildCache';
import { runSolution } from '../runner';

suite('C++ build cache', function () {
    this.timeout(30000);
    let dir: string;
    let source: string;
    let header: string;
    const code = '#include "my header.h"\n#include <cstdio>\nint main(){std::printf("%d", VALUE);}\n';

    setup(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atcoder cache '));
        source = path.join(dir, 'ABC 488 A.cpp');
        header = path.join(dir, 'my header.h');
        fs.writeFileSync(header, '#define VALUE 1\n');
        fs.writeFileSync(source, code);
    });
    teardown(async () => {
        await clearBuildCache();
        fs.rmSync(dir, { recursive: true, force: true });
    });

    const run = () => withBuild(source, async (exe, cached) => ({
        cached, output: execFileSync(exe, { encoding: 'utf8' })
    }));

    test('parses escaped spaces and continuations, rejects unknown formats', () => {
        const escape = (name: string) => name.replace(/ /g, '\\ ');
        const list = 'solution: ' + escape(source) + ' \\\r\n ' + escape(header);
        assert.deepEqual(dependencies(list, source), [source, header]);
        assert.deepEqual(dependencies('unexpected format', source), []);
    });

    test('uses one compilation for concurrent runs and supports manual clearing', async () => {
        const results = await Promise.all([run(), run()]);
        assert.deepEqual(results, [{ cached: false, output: '1' }, { cached: true, output: '1' }]);
        await clearBuildCache();
        assert.equal((await run()).cached, false);
    });

    test('keeps binaries out of the source folder and preserves relative file access', async () => {
        const sibling = source.replace(/\.cpp$/, '.exe');
        fs.writeFileSync(sibling, 'user executable');
        fs.writeFileSync(path.join(dir, 'input.txt'), '42');
        fs.writeFileSync(source, [
            '#include <cstdio>',
            'int main() {',
            '    if (!freopen("input.txt", "r", stdin)) return 1;',
            '    int x; if (scanf("%d", &x) != 1) return 2;',
            '    printf("%d", x);',
            '}'
        ].join('\n'));
        const before = fs.readdirSync(dir);
        const result: any = await runSolution(source, '');
        assert.equal(result.output, '42', result.error);
        const exe = await withBuild(source, async file => file);
        assert.equal(path.dirname(path.dirname(exe)), os.tmpdir());
        assert.deepEqual(fs.readdirSync(dir), before);
        await clearBuildCache();
        assert.equal(fs.existsSync(path.dirname(exe)), false);
        assert.equal(fs.readFileSync(sibling, 'utf8'), 'user executable');
    });

    test('keeps same-named solutions in separate folders independent', async () => {
        const other = path.join(dir, 'other', path.basename(source));
        fs.mkdirSync(path.dirname(other));
        fs.writeFileSync(other, '#include <cstdio>\nint main(){puts("2");}');
        const [first, second] = await Promise.all([
            withBuild(source, async exe => exe), withBuild(other, async exe => exe)
        ]);
        assert.notEqual(first, second);
        assert.equal(execFileSync(first, { encoding: 'utf8' }), '1');
        assert.equal(execFileSync(second, { encoding: 'utf8' }).trim(), '2');
        assert.deepEqual(fs.readdirSync(path.dirname(other)), [path.basename(other)]);
        assert.equal((await run()).cached, true);
    });

    test('clearing the cache waits for an active run to release its binary', async () => {
        const { folder, cleanup } = await withBuild(source, async exe => {
            const cleanup = clearBuildCache();
            await new Promise(resolve => setImmediate(resolve));
            assert.equal(execFileSync(exe, { encoding: 'utf8' }), '1');
            return { folder: path.dirname(exe), cleanup };
        });
        await cleanup;
        assert.equal(fs.existsSync(folder), false);
        assert.equal((await run()).cached, false);
    });

    test('detects same-length header edits, source edits and broken builds', async () => {
        await run();
        fs.writeFileSync(header, '#define VALUE 2\n');
        assert.deepEqual(await run(), { cached: false, output: '2' });
        fs.writeFileSync(source, code.replace('VALUE', 'VALUE + 1'));
        assert.deepEqual(await run(), { cached: false, output: '3' });
        fs.writeFileSync(source, '#error broken');
        await assert.rejects(run(), /broken/);
        assert.deepEqual(fs.readdirSync(dir).sort(), [path.basename(source), path.basename(header)].sort());
        fs.writeFileSync(source, code);
        assert.deepEqual(await run(), { cached: false, output: '2' });
    });

    test('rebuilds missing and modified executables', async () => {
        const exe = await withBuild(source, async file => file);
        fs.unlinkSync(exe);
        await withBuild(source, async (file, cached) => {
            assert.equal(cached, false);
            fs.appendFileSync(file, 'changed');
        });
        assert.deepEqual(await run(), { cached: false, output: '1' });
    });

    test('verifies dependencies beyond the first parallel batch', async () => {
        const includes = Array.from({ length: 6 }, (_, i) => {
            fs.writeFileSync(path.join(dir, i + '.h'), '#define EXTRA' + i + ' 2\n');
            return '#include "' + i + '.h"\n';
        });
        fs.writeFileSync(source, includes.join('') + code.replace('VALUE', 'VALUE + EXTRA5'));
        assert.equal((await run()).output, '3');
        assert.equal((await run()).cached, true);
        fs.writeFileSync(path.join(dir, '5.h'), '#define EXTRA5 3\n');
        assert.deepEqual(await run(), { cached: false, output: '4' });
    });

    test('replacing an executable briefly locked by Windows (antivirus, an exiting run) is retried', async () => {
        const locked = (code: string) => Object.assign(new Error(code), { code });
        let calls = 0;
        await replaceFile('new.exe', 'old.exe', async () => {
            if (++calls < 3) { throw locked('EPERM'); }
        });
        assert.equal(calls, 3);

        calls = 0;
        await assert.rejects(replaceFile('new.exe', 'old.exe', async () => { calls++; throw locked('EBUSY'); }), /EBUSY/);
        assert.ok(calls > 3 && calls < 20, 'gives up after a bounded number of tries');

        calls = 0;
        await assert.rejects(replaceFile('new.exe', 'old.exe', async () => { calls++; throw locked('ENOENT'); }), /ENOENT/);
        assert.equal(calls, 1, 'other errors are not retried');
    });
});
