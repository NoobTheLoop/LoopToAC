import { commands, fakeDocument, fakeView, messages, resetVscode, settings, statusItems, views, vscode } from './vscodeStub';
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as net from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { activate, deactivate } from '../extension';
import { serverConfig } from '../server';
import { testcaseSidebar } from '../panel';

const port = 10943;
const ORIGIN = 'chrome-extension://' + 'abcdefghijklmnopabcdefghijklmnop';
const task = 'https://atcoder.jp/contests/abc350/tasks/abc350_a';

serverConfig.port = port;
serverConfig.retryMs = 50;

interface Reply { status: number; headers: http.IncomingHttpHeaders; body: any }

function send(method: string, pathname: string,
    options: { body?: unknown; raw?: string; origin?: string | null; host?: string; browserVersion?: string } = {}): Promise<Reply> {
    const headers: Record<string, string> = { Host: options.host ?? 'localhost:' + port };
    if (options.browserVersion) { headers['X-LoopToAC-Browser-Version'] = options.browserVersion; }
    if (options.origin !== null) {
        headers.Origin = options.origin ?? ORIGIN;
    }
    const payload = options.raw ?? (options.body === undefined ? undefined : JSON.stringify(options.body));
    if (payload !== undefined) {
        headers['Content-Type'] = 'application/json';
    }
    return new Promise((resolve, reject) => {
        const req = http.request({ host: 'localhost', port, path: pathname, method, headers }, res => {
            let text = '';
            res.setEncoding('utf8');
            res.on('data', chunk => text += chunk);
            res.on('end', () => {
                let body: any = text;
                try { body = JSON.parse(text); } catch { }
                resolve({ status: res.statusCode!, headers: res.headers, body });
            });
        });
        req.on('error', reject);
        req.end(payload);
    });
}

const listening = () => send('GET', '/').then(() => true, () => false);

async function waitFor(check: () => boolean | Promise<boolean>, what: string, ms = 3000) {
    const end = Date.now() + ms;
    while (!await check()) {
        assert.ok(Date.now() < end, 'timed out waiting until ' + what);
        await new Promise(resolve => setTimeout(resolve, 20));
    }
}

function memento() {
    const values = new Map<string, unknown>();
    return {
        get: (key: string, fallback?: unknown) => values.has(key) ? values.get(key) : fallback,
        update: async (key: string, value: unknown) => { values.set(key, value); },
        keys: () => [...values.keys()]
    };
}

function start() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'companion-server-'));
    const context: any = {
        subscriptions: [] as { dispose(): unknown }[],
        workspaceState: memento(), globalState: memento(),
        globalStorageUri: { fsPath: path.join(dir, 'storage') },
        extension: { id: 'test.looptoac' }
    };
    vscode.workspace.workspaceFolders = [{ uri: { scheme: 'file', fsPath: dir } }];
    activate(context);
    return {
        dir, context,
        async stop() {
            for (const item of context.subscriptions.splice(0)) {
                item.dispose();
            }
            await deactivate();
            fs.rmSync(dir, { recursive: true, force: true });
        }
    };
}

function blockPort() {
    const blocker = net.createServer();
    return new Promise<net.Server>((resolve, reject) => {
        blocker.once('error', reject);
        blocker.listen(port, 'localhost', () => resolve(blocker));
    });
}

const sample = (input: string, output: string) => ({ input, output });

suite('Extension activation and local server', function () {
    this.timeout(10000);
    let app: ReturnType<typeof start>;
    setup(async () => {
        resetVscode();
        settings.autoCheckBrowserUpdates = false;
        app = start();
        await waitFor(listening, 'the server listens');
    });
    teardown(() => app.stop());

    test('activation registers every contributed command, the sidebar and the server status', async () => {
        const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '../../package.json'), 'utf8'));
        for (const { command } of manifest.contributes.commands) {
            assert.ok(commands.has(command), command + ' is registered');
        }
        assert.ok(views.has(manifest.contributes.views['looptoac-sidebar'][0].id));
        await waitFor(() => statusItems.some(i => /listening/i.test(String(i.tooltip))), 'the status bar shows the server');
    });

    test('browser update checks are private, nonblocking and limited to successful handoffs', async () => {
        const requests: { url: string; options?: RequestInit }[] = [];
        const original = globalThis.fetch;
        let finish!: (response: Response) => void;
        const response = new Promise<Response>(resolve => { finish = resolve; });
        globalThis.fetch = async (url, options) => {
            requests.push({ url: String(url), options });
            return response;
        };
        settings.autoCheckBrowserUpdates = true;
        const status = () => statusItems.find(item => item.tooltip?.includes('localhost:'));
        const body = { url: task, title: 'A - Demo', samples: [sample('123', '456')], browserVersion: '99.0.0' };
        const browserVersion = '1.8.0';
        try {
            assert.equal((await send('POST', '/', { body, origin: null, browserVersion })).status, 403);
            assert.equal((await send('POST', '/', { body: {}, browserVersion })).status, 400);
            assert.equal((await send('POST', '/claim', { body: {}, browserVersion })).body.type, 'none');
            assert.equal(requests.length, 0);
            assert.equal((await send('POST', '/', { body, browserVersion })).status, 200);
            assert.equal(requests.length, 1);
            assert.equal(requests[0].url, 'https://api.github.com/repos/NoobTheLoop/LoopToAC/releases/latest');
            assert.equal(requests[0].options?.body, undefined);
            assert.equal(requests[0].options?.credentials, 'omit');
            assert.equal(requests[0].options?.redirect, 'error');
            assert.match(status()!.tooltip!, /Browser companion 1\.8\.0/);
            const manual = commands.get('looptoac.checkBrowserUpdates')!();
            finish(Response.json({ tag_name: 'v0.8.0', assets: [{ state: 'uploaded', name: 'looptoac-web-1.9.0.zip' }] }));
            await manual;
            await waitFor(() => messages.some(m => m.includes('1.8.0 → 1.9.0')), 'the update notice arrives');
            assert.equal(requests.length, 1);
            assert.match(status()!.text, /cloud-download/);
            assert.equal((await send('POST', '/', { body, browserVersion: '1.9.0' })).status, 200);
            assert.match(status()!.text, /plug/);
            assert.equal(requests.length, 1);
        } finally {
            finish(Response.json({}));
            globalThis.fetch = original;
        }
    });

    test('opening an import renders once and switching tabs still follows the active file', async () => {
        const view = fakeView();
        views.get('looptoac.testcasesView').resolveWebviewView(view.view);
        const revision = () => Number(view.view.webview.html.match(/data-revision="(\d+)"/)[1]);
        const before = revision();
        const body = { url: task, title: 'A - Demo', samples: [sample('1', '2')] };
        assert.equal((await send('POST', '/', { body })).status, 200);
        assert.equal(revision(), before + 1);
        assert.ok(view.view.webview.html.includes(task));
        await vscode.window.showTextDocument(fakeDocument('file', path.join(app.dir, 'scratch.py'), ''));
        assert.equal(revision(), before + 2);
        assert.ok(view.view.webview.html.includes('scratch.py'));
        await vscode.window.showTextDocument(fakeDocument('file', path.join(app.dir, 'ABC 350 A.cpp'), ''));
        assert.equal(revision(), before + 3);
        assert.ok(view.view.webview.html.includes(task));
    });

    test('submit opens AtCoder and hands the code to the browser extension exactly once', async () => {
        assert.equal((await send('POST', '/', { body: { url: task, title: 'A - Demo', samples: [] } })).status, 200);
        const file = path.join(app.dir, 'ABC 350 A.cpp');
        fs.writeFileSync(file, 'int main() { return 0; }\n');
        vscode.workspace.openTextDocument = async (fsPath: string) =>
            fakeDocument('file', fsPath, fs.readFileSync(fsPath, 'utf8'));
        const opened: string[] = [];
        vscode.env.openExternal = async (uri: any) => { opened.push(uri.toString()); return true; };

        const view = fakeView();
        views.get('looptoac.testcasesView').resolveWebviewView(view.view);
        const revision = view.view.webview.html.match(/data-revision="(\d+)"/)?.[1];
        assert.ok(revision, 'the sidebar renders a revision');
        await view.send({ type: 'submit', revision, problemUrl: task });
        assert.deepEqual(view.posted.filter(m => m.type === 'submit_error'), []);
        assert.equal(opened.length, 1);
        const page = opened[0];
        assert.match(page, /^https:\/\/atcoder\.jp\/contests\/abc350\/submit\?taskScreenName=abc350_a#companion-[\da-f-]{36}$/);
        const token = page.split('#companion-')[1];

        assert.deepEqual((await send('POST', '/claim', { body: { token, url: page.replace('abc350_a', 'abc350_b') } })).body,
            { type: 'none' }, 'another page gets nothing');
        const claim = await send('POST', '/claim', { body: { token, url: page }, browserVersion: '1.7.1' });
        assert.ok(statusItems.some(item => item.tooltip?.includes('Browser companion 1.7.1')));
        assert.equal(claim.headers['cache-control'], 'no-store');
        assert.deepEqual(claim.body, { type: 'submit', language: 'cpp', code: 'int main() { return 0; }\n', url: task });
        assert.deepEqual((await send('POST', '/claim', { body: { token, url: page } })).body, { type: 'none' });

        assert.equal((await send('POST', '/verdict', { body: { token, url: task, status: 'waiting' } })).status, 204);
        assert.equal(view.posted.filter(m => m.type === 'verdict').at(-1)?.verdict.status, 'waiting');
        await view.send({ type: 'submit', revision, problemUrl: task });
        assert.equal(opened.length, 1, 'a second submit is refused while one is pending');
        assert.match(view.posted.filter(m => m.type === 'submit_error').at(-1)?.error, /Already tracking/);
    });

    test('Codeforces archive and contest links share a solution, cases, and one tracked submission', async () => {
        const url = 'https://codeforces.com/contest/4/problem/A';
        const archive = 'https://codeforces.com/problemset/problem/4/A?locale=en#examples';
        const view = fakeView();
        testcaseSidebar.resolveWebviewView(view.view);
        const action = (type: string, args = {}) => view.send({
            type, ...args, revision: view.view.webview.html.match(/data-revision="(\d+)"/)[1], problemUrl: url
        });
        const post = (link: string) => send('POST', '/', { body: {
            url: link, title: 'A. Watermelon', samples: [sample('8', 'YES')], timeLimitMs: 1000
        } });
        vscode.workspace.openTextDocument = async (file: string) =>
            fakeDocument('file', file, fs.readFileSync(file, 'utf8'));
        assert.equal((await post(archive)).status, 200);
        assert.match(view.view.webview.html, /data-site="Codeforces"/);
        assert.match(view.view.webview.html, /class="subtitle" title="Watermelon"/);
        assert.match(view.view.webview.html, /data-ms="1000"/);
        assert.match(view.view.webview.html, /data-url="https:\/\/codeforces.com\/contest\/4\/my"/);
        const cpp = path.join(app.dir, 'CF 4 A.cpp');
        assert.match(fs.readFileSync(cpp, 'utf8'), /int main/);
        fs.writeFileSync(cpp, '// preserve');
        const edited = [sample('2', 'NO')];
        await action('samples_updated', { samples: edited });
        assert.equal((await post(url)).status, 200);
        assert.equal(fs.readFileSync(cpp, 'utf8'), '// preserve');
        assert.deepEqual((testcaseSidebar as any)._samples, edited);
        await action('switch_language', { language: 'python' });
        const file = path.join(app.dir, 'CF 4 A.py');
        assert.match(fs.readFileSync(file, 'utf8'), /def solve/);
        const code = 'n = int(input())\nprint("YES" if n > 2 and n % 2 == 0 else "NO")';
        fs.writeFileSync(file, code);
        await action('run', { input: '8', expected: 'YES', index: 0, runId: 1 });
        assert.equal(view.posted.at(-1).ok, true);
        let page = '';
        vscode.env.openExternal = async (uri: any) => { page = uri.toString(); return true; };
        await action('submit');
        assert.match(page, /^https:\/\/codeforces\.com\/contest\/4\/submit#companion-[\da-f-]{36}$/);
        const token = page.split('#companion-')[1];
        const claim = (link: string) => send('POST', '/claim', { body: { token, url: link, supportsPython: true } });
        assert.equal((await claim(page.replace('/4/', '/5/'))).body.type, 'none');
        assert.deepEqual((await claim(page)).body, { type: 'submit', code, url, language: 'python' });
        assert.equal((await claim(page)).body.type, 'none');
        const row = { token, url, id: '321', status: 'Pretests passed' };
        assert.equal((await send('POST', '/verdict', { body: row })).status, 204);
        assert.equal(testcaseSidebar.history?.latest(archive)?.pending, true);
        assert.equal((await send('POST', '/verdict/detail', { body: { ...row, url: task, status: 'AC' } })).status, 409);
        assert.equal((await send('POST', '/verdict/detail', { body: { ...row, status: 'AC', time: '15 ms' } })).status, 204);
        const saved = testcaseSidebar.history?.latest(url);
        assert.equal(saved?.link, 'https://codeforces.com/contest/4/submission/321');
        assert.equal(saved?.status, 'AC');
        assert.equal(saved?.time, '15 ms');
        assert.equal(saved?.pending, false);
    });

    test('CSES imports both languages, claims once and reconciles only the assigned result', async () => {
        const base = 'https://cses.fi/problemset/';
        const url = base + 'task/1068/';
        const view = fakeView();
        testcaseSidebar.resolveWebviewView(view.view);
        vscode.workspace.openTextDocument = async (file: string) =>
            fakeDocument('file', file, fs.readFileSync(file, 'utf8'));
        const action = (type: string, args = {}) => view.send({
            type, ...args, revision: view.view.webview.html.match(/data-revision="(\d+)"/)[1], problemUrl: url
        });
        const body = { url: base + 'task/1068#example', title: 'Weird Algorithm', group: 'CSES Problem Set',
            samples: [sample('3', '3 10 5 16 8 4 2 1')], timeLimitMs: 1000 };
        assert.equal((await send('POST', '/', { body })).status, 200);
        assert.match(view.view.webview.html, /data-site="CSES"/);
        assert.ok(view.view.webview.html.includes('data-url="' + base + 'view/1068/"'));
        assert.match(view.view.webview.html, /data-ms="1000"/);
        assert.ok(fs.existsSync(path.join(app.dir, 'CSES 1068.cpp')));
        await action('switch_language', { language: 'python' });
        const file = path.join(app.dir, 'CSES 1068.py');
        assert.match(fs.readFileSync(file, 'utf8'), /def solve/);
        const code = 'print(input())';
        fs.writeFileSync(file, code);
        let page = '';
        vscode.env.openExternal = async (uri: any) => { page = uri.toString(); return true; };
        await action('submit');
        assert.match(page, /^https:\/\/cses\.fi\/problemset\/submit\/1068\/#companion-[\da-f-]{36}$/);
        const token = page.split('#companion-')[1];
        const claim = (link: string) => send('POST', '/claim', { body: { token, url: link, supportsPython: true } });
        assert.equal((await claim(page.replace('1068/', '1069/'))).body.type, 'none');
        assert.deepEqual((await claim(page)).body, { type: 'submit', code, url, language: 'python' });
        assert.equal((await claim(page)).body.type, 'none');
        assert.equal((await send('POST', '/verdict', { body: { token, url, id: '123', status: 'WJ' } })).status, 204);
        const detail = (id: string) => send('POST', '/verdict/detail', { body: { url, id, status: 'WA', time: '20 ms' } });
        assert.equal((await detail('122')).status, 409);
        assert.equal((await detail('123')).status, 204);
        const saved = testcaseSidebar.history?.latest(url);
        assert.equal(saved?.link, base + 'result/123/');
        assert.equal(saved?.status, 'WA');
        assert.equal(saved?.language, 'python');
        assert.equal(saved?.pending, false);
    });

    test('CSES task imports reject results, courses, invalid IDs and unrelated sites', async () => {
        for (const url of ['https://cses.fi.example/problemset/task/1068/', 'http://cses.fi/problemset/task/1068/',
            'https://cses.fi/course/task/1068/', 'https://cses.fi/problemset/result/1068/',
            'https://cses.fi/problemset/task/0/', 'https://cses.fi/problemset/task/1068/extra']) {
            assert.equal((await send('POST', '/', { body: { url, samples: [] } })).status, 400);
        }
    });

    test('CodeChef practice and contest submissions keep separate source files and official verdicts', async () => {
        const practice = 'https://www.codechef.com/problems/AIRINDEX';
        const url = 'https://www.codechef.com/START100A/problems/AIRINDEX';
        const view = fakeView();
        testcaseSidebar.resolveWebviewView(view.view);
        vscode.workspace.openTextDocument = async (file: string) =>
            fakeDocument('file', file, fs.readFileSync(file, 'utf8'));
        const action = (type: string, args = {}) => view.send({
            type, ...args, revision: view.view.webview.html.match(/data-revision="(\d+)"/)[1], problemUrl: url
        });
        for (const link of [practice, url]) {
            const body = { url: link + '?tab=statement', title: 'Air Quality Index', samples: [sample('50', 'YES')], timeLimitMs: 1500 };
            assert.equal((await send('POST', '/', { body })).status, 200);
            assert.match(view.view.webview.html, /data-site="CodeChef"/);
            assert.ok(view.view.webview.html.includes('data-url="' + link + '?tab=submissions"'));
            assert.match(view.view.webview.html, /data-ms="1500"/);
        }
        assert.ok(fs.existsSync(path.join(app.dir, 'CC AIRINDEX.cpp')));
        assert.ok(fs.existsSync(path.join(app.dir, 'CC START100A AIRINDEX.cpp')));
        await action('switch_language', { language: 'python' });
        const file = path.join(app.dir, 'CC START100A AIRINDEX.py');
        assert.match(fs.readFileSync(file, 'utf8'), /def solve/);
        const code = 'print("YES" if int(input()) < 100 else "NO")';
        fs.writeFileSync(file, code);
        await action('run', { input: '50', expected: 'YES', index: 0, runId: 1 });
        assert.equal(view.posted.at(-1).ok, true);
        let page = '';
        vscode.env.openExternal = async (uri: any) => { page = uri.toString(); return true; };
        await action('submit');
        assert.match(page, /^https:\/\/www\.codechef\.com\/START100A\/submit\/AIRINDEX#companion-[\da-f-]{36}$/);
        const token = page.split('#companion-')[1];
        const claim = (link: string) => send('POST', '/claim', { body: { token, url: link, supportsPython: true } });
        assert.equal((await claim(page.replace('/START100A', ''))).body.type, 'none');
        assert.deepEqual((await claim(page)).body, { type: 'submit', code, url, language: 'python' });
        const row = { token, url, id: '456', status: 'Judging' };
        assert.equal((await send('POST', '/verdict', { body: row })).status, 204);
        assert.equal((await send('POST', '/verdict/detail', { body: { ...row, url: practice, status: 'AC' } })).status, 409);
        assert.equal((await send('POST', '/verdict', { body: { ...row, status: 'AC' } })).status, 204);
        assert.equal(testcaseSidebar.history?.latest(url)?.link, 'https://www.codechef.com/viewsolution/456');
        assert.equal(testcaseSidebar.history?.latest(url)?.pending, false);
        assert.equal(testcaseSidebar.history?.latest(practice), undefined);
    });

    test('CodeChef imports reject unrelated and malformed pages', async () => {
        for (const url of ['https://www.codechef.com.example/problems/TEST', 'http://www.codechef.com/problems/TEST',
            'https://www.codechef.com/submit/TEST', 'https://www.codechef.com/problems/../TEST',
            'https://www.codechef.com/viewsolution/123', 'https://www.codechef.com/problems/TEST/extra']) {
            assert.equal((await send('POST', '/', { body: { url, samples: [] } })).status, 400);
        }
    });

    test('Codeforces imports reject malformed, unrelated or lookalike pages', async () => {
        for (const url of ['http://codeforces.com/contest/4/problem/A', 'https://codeforces.com.example/contest/4/problem/A',
            'https://codeforces.com/contest/4/problem/A/extra', 'https://codeforces.com/contest/4/submit',
            'https://codeforces.com/contest/4/problem/..', 'https://codeforces.com/problemset/problem/../A']) {
            assert.equal((await send('POST', '/', { body: { url, samples: [] } })).status, 400);
        }
    });

    test('only new solutions expand templates and focus the marker, including on a language switch', async () => {
        settings.cppTemplatePath = 'start.cpp';
        settings.pythonTemplatePath = 'start.py';
        const file = (name: string) => path.join(app.dir, name);
        const template = '// $platform$ $name$ $group$ $language$ $timeLimit$\r\n    $CURSOR_PLACEHOLDER\r\n';
        fs.writeFileSync(file('start.cpp'), template);
        fs.writeFileSync(file('start.py'), '# $id$ $group$ $language$ $timeLimit$ $url$\n\t$CURSOR_PLACEHOLDER');
        const actions: unknown[] = [];
        vscode.commands.executeCommand = async (id: string) => actions.push(id);
        vscode.window.showTextDocument = async (_doc: unknown, options: any) => actions.push(options.selection);
        const view = fakeView();
        testcaseSidebar.resolveWebviewView(view.view);
        const body = { url: task + '?lang=en', title: 'A - Demo', samples: [], timeLimitMs: 1500 };
        const group = 'AtCoder Beginner Contest 350';
        const focus = 'looptoac.testcasesView.focus';
        assert.equal((await send('POST', '/', { body: { ...body, group } })).status, 200);
        assert.equal(fs.readFileSync(file('ABC 350 A.cpp'), 'utf8'),
            '// AtCoder A - Demo AtCoder Beginner Contest 350 C++ 1500 ms\r\n    \r\n');
        assert.equal(fs.readFileSync(file('start.cpp'), 'utf8'), template);
        assert.deepEqual(actions.splice(0), [focus, new vscode.Range(1, 4, 1, 4)]);

        fs.writeFileSync(file('ABC 350 A.cpp'), '// saved edits');
        assert.equal((await send('POST', '/', { body })).status, 200);
        assert.equal(fs.readFileSync(file('ABC 350 A.cpp'), 'utf8'), '// saved edits');
        assert.deepEqual(actions.splice(0), [undefined, focus]);

        await view.send({ type: 'switch_language', language: 'python', problemUrl: body.url,
            revision: view.view.webview.html.match(/data-revision="(\d+)"/)[1] });
        assert.equal(fs.readFileSync(file('ABC 350 A.py'), 'utf8'),
            '# ABC 350 A AtCoder Beginner Contest 350 Python 3 1500 ms ' + task + '\n\t');
        assert.deepEqual(actions, [focus, new vscode.Range(1, 1, 1, 1)]);
    });

    test('imports Python, switches languages, runs the linked file and protects old browsers', async () => {
        settings.defaultLanguage = 'python';
        vscode.workspace.openTextDocument = async (file: string) =>
            fakeDocument('file', file, fs.readFileSync(file, 'utf8'));
        const view = fakeView();
        testcaseSidebar.resolveWebviewView(view.view);
        const action = (type: string, args = {}) => view.send({
            type, ...args, revision: view.view.webview.html.match(/data-revision="(\d+)"/)[1], problemUrl: task
        });
        const body = { url: task, title: 'A - Demo', samples: [sample('1', '2')] };
        assert.equal((await send('POST', '/', { body })).status, 200);
        const source = path.join(app.dir, 'ABC 350 A.py');
        const other = path.join(app.dir, 'ABC 350 A.cpp');
        assert.match(fs.readFileSync(source, 'utf8'), /def solve/);
        assert.ok(!fs.existsSync(other));
        const code = 'print(int(input()) + 1)';
        fs.writeFileSync(source, code);
        await action('switch_language', { language: 'cpp' });
        assert.match(fs.readFileSync(other, 'utf8'), /int main/);
        assert.match(view.view.webview.html, /id="onlineJudgeBtn"/);
        await action('samples_updated', { samples: [sample('7', '8')] });
        await action('switch_language', { language: 'python' });
        assert.match(view.view.webview.html, /value="python" selected/);
        assert.doesNotMatch(view.view.webview.html, /id="onlineJudgeBtn"/);
        assert.deepEqual((testcaseSidebar as any)._samples, body.samples);
        await action('run', { input: '1', expected: '2', index: 0, runId: 1 });
        assert.equal(view.posted.at(-1).ok, true);
        assert.equal(view.posted.at(-1).autoCollapse, true);
        settings.autoCollapsePassedTestCases = false;
        await action('run', { input: '1', expected: '2', index: 0, runId: 2 });
        assert.equal(view.posted.at(-1).autoCollapse, false, 'the next run uses the new setting without reloading');
        let page = '';
        vscode.env.openExternal = async (uri: any) => { page = uri.toString(); return true; };
        const claim = async (supportsPython: boolean) => {
            await action('submit');
            const token = page.split('#companion-')[1];
            return (await send('POST', '/claim', { body: { token, url: page, supportsPython } })).body;
        };
        assert.deepEqual(await claim(false), { type: 'none' });
        assert.equal(view.posted.at(-1).verdict.status, 'update_browser');
        assert.deepEqual(await claim(true), { type: 'submit', code, language: 'python', url: task });
    });

    test('only the browser extension, through localhost, may call it', async () => {
        assert.equal((await send('GET', '/')).status, 200);
        for (const origin of [null, 'https://atcoder.jp', 'https://evil.example', 'chrome-extension://abc',
            ORIGIN + '.evil.example', 'chrome-extension://' + 'q'.repeat(32), 'null']) {
            assert.equal((await send('GET', '/', { origin })).status, 403, 'origin ' + origin);
            assert.equal((await send('POST', '/claim', { origin, body: {} })).status, 403, 'claim from ' + origin);
            assert.equal((await send('OPTIONS', '/', { origin })).status, 403, 'preflight from ' + origin);
        }
        for (const host of ['127.0.0.1:' + port, 'evil.example:' + port, 'localhost', 'localhost:1']) {
            assert.equal((await send('GET', '/', { host })).status, 403, 'host ' + host);
        }
        const allowed = await send('POST', '/claim', { body: { token: 'x', url: 'y' } });
        assert.equal(allowed.status, 200);
        assert.equal(allowed.headers['access-control-allow-origin'], undefined, 'no CORS headers are needed');
    });

    test('the unused session list is gone', async () => {
        const reply = await send('GET', '/sessions');
        assert.equal(reply.status, 404);
        assert.equal(typeof reply.body.error, 'string');
    });

    test('import accepts only an array of string samples', async () => {
        for (const samples of [undefined, null, 'x', {}, [null], [1], [{ input: '1' }], [{ input: 1, output: '2' }],
            [{ input: '1', output: ['2'] }], [sample('1', '2'), { output: '3' }]]) {
            const reply = await send('POST', '/', { body: { url: task, title: 'A - Demo', samples } });
            assert.equal(reply.status, 400, JSON.stringify(samples));
            assert.match(reply.body.error, /sample/i);
        }
        assert.ok(!fs.existsSync(path.join(app.dir, 'ABC 350 A.cpp')), 'nothing is created for a bad import');
        const reply = await send('POST', '/', { body: { url: task, title: 'A - Demo', samples: [sample('1\n', '2\n')] } });
        assert.equal(reply.status, 200);
        assert.ok(fs.existsSync(path.join(app.dir, 'ABC 350 A.cpp')));
    });

    test('reimport refreshes unedited samples and Reset Samples restores the import', async () => {
        const shown = () => (testcaseSidebar as any)._samples;
        const importTask = (samples: object[]) => send('POST', '/', { body: { url: task, title: 'A - Demo', samples } });
        const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '../../package.json'), 'utf8'));
        assert.ok(manifest.contributes.commands.some((c: any) => c.command === 'looptoac.resetSamples'));

        await importTask([sample('1', '2')]);
        await importTask([sample('1', '3')]);
        assert.deepEqual(shown(), [sample('1', '3')]);
        (testcaseSidebar as any)._meta.onSamplesChanged([sample('9', '9')]);
        await importTask([sample('1', '4')]);
        assert.deepEqual(shown(), [sample('9', '9')], 'edits are kept');
        const prompts: string[] = [];
        vscode.window.showWarningMessage = async (text: string, options: any, choice: string) => {
            prompts.push(text);
            assert.equal(options.modal, true);
            return prompts.length === 1 ? undefined : choice;
        };
        await commands.get('looptoac.resetSamples')!();
        assert.deepEqual(shown(), [sample('9', '9')], 'dismissing the prompt keeps the edits');
        await commands.get('looptoac.resetSamples')!();
        assert.deepEqual(shown(), [sample('1', '4')]);
        assert.equal(prompts.length, 2);
    });

    test('import passes the task time limit to the sidebar', async () => {
        const meta = () => (testcaseSidebar as any)._meta;
        const body = (timeLimitMs: unknown) => ({ body: { url: task, title: 'A - Demo', samples: [], timeLimitMs } });
        assert.equal((await send('POST', '/', body(3000))).status, 200);
        assert.equal(meta().importedTimeLimitMs, 3000);
        assert.equal((await send('POST', '/', body('fast'))).status, 200, 'a bad limit does not block the import');
        assert.equal(meta().importedTimeLimitMs, 3000);
    });

    test('large imports fit and every error is JSON', async () => {
        const big = 'x'.repeat(1024 * 1024);
        const samples = [sample(big, big), sample(big, big), sample(big, big)];
        assert.equal((await send('POST', '/', { body: { url: task, title: 'A - Demo', samples } })).status, 200);

        const malformed = await send('POST', '/', { raw: '{"url":' });
        assert.equal(malformed.status, 400);
        assert.equal(typeof malformed.body.error, 'string');

        const huge = 'x'.repeat(11 * 1024 * 1024);
        const tooLarge = await send('POST', '/', { body: { url: task, samples: [sample(huge, '')] } });
        assert.equal(tooLarge.status, 413);
        assert.match(tooLarge.body.error, /large/i);

        const badUrl = await send('POST', '/', { body: { url: 'https://evil.example/', samples: [] } });
        assert.equal(badUrl.status, 400);
        assert.equal(typeof badUrl.body.error, 'string');
    });
});

suite('Local server port', function () {
    this.timeout(10000);
    setup(resetVscode);

    test('waits for a busy port and takes over when it is freed, without an error popup', async () => {
        const blocker = await blockPort();
        const app = start();
        try {
            const item = () => statusItems.find(i => /localhost:\d+/.test(String(i.tooltip)));
            await waitFor(() => !!item()?.visible && /another VS Code window/i.test(String(item()!.tooltip)),
                'the status bar reports the busy port');
            assert.deepEqual(messages.filter(m => m.startsWith('error')), []);
            await new Promise(resolve => blocker.close(resolve));
            await waitFor(listening, 'this window takes over the port');
            await waitFor(() => /listening/i.test(String(item()!.tooltip)), 'the status bar reports the server');
        } finally {
            if (blocker.listening) {
                await new Promise(resolve => blocker.close(resolve));
            }
            await app.stop();
        }
        assert.equal(await listening(), false, 'dispose closes the server');
        assert.ok(statusItems.every(i => i.disposed), 'dispose removes the status bar items');
    });

    test('dispose while waiting cancels the retry', async () => {
        const blocker = await blockPort();
        const app = start();
        await new Promise(resolve => setTimeout(resolve, serverConfig.retryMs * 2));
        await app.stop();
        await new Promise(resolve => blocker.close(resolve));
        await new Promise(resolve => setTimeout(resolve, serverConfig.retryMs * 5));
        assert.equal(await listening(), false, 'no retry after dispose');
    });

    test('activates after startup, not on every event', () => {
        const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '../../package.json'), 'utf8'));
        assert.deepEqual(manifest.activationEvents, ['onStartupFinished']);
    });
});
