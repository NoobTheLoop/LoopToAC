import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { clearBuildCache } from '../buildCache';
import { runSolution, RunOptions } from '../runner';
import { stressTest } from '../stress';
import { createSolution, templateFile } from '../solutionTemplate';

suite('Python solutions', function () {
    this.timeout(30000);
    let dir: string;
    let source: string;
    setup(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'python test '));
        source = path.join(dir, 'ABC 488 A.py');
    });
    teardown(() => {
        clearBuildCache();
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
    });

    const run = (options: RunOptions = {}): Promise<any> => runSolution(source, '世界\n', options);

    test('uses a separate starter and supports custom templates without overwriting code', () => {
        const file = templateFile('', dir, dir, 'python');
        assert.match(fs.readFileSync(file, 'utf8'), /def solve\(\)/);
        assert.match(fs.readFileSync(templateFile('', dir, dir), 'utf8'), /int main/);
        fs.writeFileSync(path.join(dir, 'custom.py'), 'print(input())');
        createSolution(source, 'custom.py', dir, assert.fail);
        createSolution(source, '', dir, assert.fail);
        assert.equal(fs.readFileSync(source, 'utf8'), 'print(input())');
    });

    test('runs the current script with UTF-8 I/O, stderr and no C++ build', async () => {
        const debug: string[] = [];
        fs.writeFileSync(source, 'import sys\nprint(input())\nprint("trace", file=sys.stderr)');
        const result = await run({ compiler: { compilerPath: 'missing-g++' }, onStderr: c => debug.push(c.text) });
        assert.equal(result.output, '世界', result.error);
        assert.equal(debug.join('').trim(), 'trace');
        fs.writeFileSync(source, 'print(123)');
        assert.equal((await run()).output, '123');
        assert.deepEqual(fs.readdirSync(dir), [path.basename(source)]);
    });

    test('reports missing interpreters and Python tracebacks', async () => {
        fs.writeFileSync(source, 'raise ValueError("oops")');
        const missing = await run({ pythonPath: path.join(dir, 'missing interpreter') });
        assert.match(missing.error, /Python Path/);
        const result = await run();
        assert.equal(result.type, 'runtime');
        assert.match(result.stderr, /ValueError: oops/);
    });

    test('enforces timeout, stop and output limits', async () => {
        fs.writeFileSync(source, 'import time\ntime.sleep(30)');
        assert.equal((await run({ timeLimitMs: 150 })).type, 'tle');
        const controller = new AbortController();
        const running = run({ signal: controller.signal, timeLimitMs: 15000 });
        controller.abort();
        assert.equal((await running).type, 'cancelled');
        fs.writeFileSync(source, 'print("x" * 2000000)');
        assert.equal((await run({ outputLimitMiB: 1 })).type, 'ole');
    });

    test('mixes Python and C++ stress programs and identifies a failing seed', async () => {
        const generator = path.join(dir, 'generate.py');
        const reference = path.join(dir, 'reference.cpp');
        fs.writeFileSync(generator, 'print(int(input()) + 1)');
        fs.writeFileSync(reference, '#include <cstdio>\nint main(){int x; scanf("%d",&x); printf("%d",2*x);}');
        fs.writeFileSync(source, 'print(int(input()) * 2)');
        const config = { generator, reference, solution: source, seed: 8, count: 2 };
        const result = await stressTest(config, {}, () => {});
        assert.equal(result.status, 'passed', result.debug);
        fs.writeFileSync(source, 'print(0)');
        const failure = await stressTest(config, {}, () => {});
        assert.equal(failure.status, 'mismatch');
        assert.equal(failure.expected, '18');
        assert.equal(failure.seed, 8);
    });
});
