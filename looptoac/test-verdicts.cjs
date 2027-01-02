// Offline contract test. Run after npm run compile with node test-verdicts.cjs.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { VerdictTracker } = require('./out/verdicts');

const task = '/contests/demo/tasks/demo_a';
const url = 'https://atcoder.jp' + task;
const contest = '/contests/demo';
const script = file => fs.readFileSync(path.join(__dirname, '../web', file), 'utf8');
const row = (id, result, name = task, language = 'C++ 23 (GCC)') => ({
    querySelectorAll: () => [name, contest + '/submissions/' + id].map(pathname => ({ getAttribute: () => pathname })),
    cells: ['date', 'task', 'user', language, '100', '80 Byte', result, '15 ms', '4516 KiB', 'Detail']
        .map((textContent, i) => ({ textContent, querySelector: () => i === 1 }))
});

async function run() {
    const events = [];
    const tracker = new VerdictTracker((_, value) => events.push(value.status));
    try {
        const { token, page } = tracker.begin(url, 'example source');
        let saved, previousAttempt, submit, injected, waiting, mismatch, requestClick;
        const dispatched = [];
        let pagehide = [];
        const leave = () => pagehide.forEach(fn => fn({ persisted: false }));
        const previous = row('100', 'AC');
        const doc = {
            querySelectorAll: () => [previous],
            querySelector: () => true,
            removeEventListener() {},
            createElement: () => ({ dataset: {} }),
            addEventListener(name, fn) {
                if (name === 'submit') submit = fn;
                if (name === 'companion-waiting') waiting = fn;
                if (name === 'companion-mismatch') mismatch = fn;
                if (name === 'companion-request-click') requestClick = fn;
            },
            dispatchEvent(event) { dispatched.push(event.type); },
            head: { appendChild(el) { injected = el; } }
        };
        let onMessage;
        const worker = vm.createContext({
            importScripts: file => vm.runInContext(script(file), worker),
            URL,
            chrome: {
                action: { onClicked: { addListener() {} } },
                runtime: { id: 'local', getManifest: () => require('../web/manifest.json'),
                    onMessage: { addListener(handler) { onMessage = handler; } } }
            },
            AbortSignal,
            fetch: async (endpoint, options) => {
                const data = JSON.parse(options.body);
                if (endpoint.endsWith('/claim')) {
                    return { json: () => tracker.claim(data.token, data.url, data.supportsPython) };
                }
                if (endpoint.endsWith('/verdict/detail')) {
                    return { ok: tracker.reconcile(data.url, tracker.get(data.url), data) };
                }
                assert.equal(endpoint, 'http://localhost:10043/verdict');
                return { ok: tracker.report(data) };
            }
        });
        vm.runInContext(script('background.js'), worker);
        const context = vm.createContext({
            window: { addEventListener(name, fn) { if (name === 'pagehide') pagehide.push(fn); } }, document: doc, location: new URL(page), URL, URLSearchParams, AbortSignal, Event,
            DOMParser: class { parseFromString() { return doc; } },
            fetch: async () => ({ ok: true, url: 'https://atcoder.jp' + contest + '/submissions/me', text: async () => '' }),
            sessionStorage: {
                getItem: key => key === 'looptoac:attempt' ? saved : previousAttempt,
                setItem: (key, value) => { assert.equal(key, 'looptoac:attempt'); saved = value; },
                removeItem: key => {
                    if (key === 'looptoac:attempt') saved = undefined;
                    else previousAttempt = undefined;
                }
            },
            clearTimeout,
            setTimeout: (fn, delay) => { if (delay === 1500) fn(); },
            chrome: { runtime: {
                getURL: name => name,
                sendMessage: data => new Promise(resolve => {
                    assert.equal(onMessage(data, { id: 'local', url: context.location.href }, resolve), true);
                })
            } }
        });
        vm.runInContext(script('verdict.js'), context);
        await vm.runInContext(script('submit_listener.js'), context);
        assert.equal(injected.dataset.code, 'example source');
        waiting();
        // inject.js asks before its automatic click; VS Code still has the attempt, so the click is allowed.
        await requestClick();
        assert.deepEqual(dispatched, ['companion-click']);
        submit({ target: { querySelector: () => ({ value: 'demo_a' }) } });
        leave(); // the click navigates away; that must not cancel tracking
        assert.ok(saved && !saved.includes('example source'));
        // Simulate reloading the extension after submitting through the previous version.
        previousAttempt = saved;
        saved = undefined;
        context.location = new URL('https://atcoder.jp' + contest + '/submissions/me');
        const states = ['WJ', '2 / 8 WA', 'WA'];
        doc.querySelectorAll = () => {
            assert.ok(states.length, 'expected a terminal status');
            const rows = [previous, row('101', 'AC', task + 'b'), row('102', 'AC', task, 'Python'),
                row('103', states.shift())];
            if (states.length < 2) rows.unshift(row('104', 'AC'));
            return rows;
        };
        await vm.runInContext(script('submit_listener.js'), context);
        assert.deepEqual(events, ['queued', 'preparing', 'waiting', 'submitting', 'confirming', 'WJ', '2 / 8', 'WA']);
        assert.equal(tracker.get(url).id, '103');
        assert.equal(tracker.get(url).time, '15 ms');
        assert.equal(tracker.get(url).memory, '4516 KiB');
        assert.equal(saved, undefined);
        assert.equal(previousAttempt, undefined);
        assert.throws(() => context.loopToACVerdicts.select([
            { id: '1', language: 'cpp', task }, { id: '2', language: 'cpp', task }
        ], { task, before: 0 }), /Ambiguous/);
        const next = tracker.begin(url, 'next solution');
        tracker.claim(next.token, next.page);
        tracker.report({ token: next.token, url, status: 'WJ', id: '104' });
        context.location = new URL('https://atcoder.jp' + contest + '/submissions/104');
        const table = {
            querySelector: () => ({ getAttribute: () => task }),
            querySelectorAll: () => ['1 ms', '3524 KiB'].map(textContent => ({ textContent }))
        };
        const status = { textContent: '1 / 15 WA', closest: () => table };
        doc.querySelector = selector => selector === '#judge-status' ? status : null;
        assert.equal(context.loopToACVerdicts.readDetail(doc, contest, '104'), undefined);
        status.textContent = 'AC';
        await vm.runInContext(script('submit_listener.js'), context);
        assert.equal(tracker.get(url).status, 'AC');
        assert.equal(tracker.get(url).memory, '3524 KiB');
        assert.equal(tracker.get(url).pending, false);
        // A click after the form was edited, or before it was filled, is not tracked as ours.
        // Closing the tab without clicking frees Submit at once.
        for (const [action, expected] of [['edit', 'changed'], ['early', 'blocked'], ['close', 'blocked']]) {
            const attempt = tracker.begin(url, 'another solution');
            context.location = new URL(attempt.page);
            doc.querySelectorAll = () => [previous];
            pagehide = [];
            await vm.runInContext(script('submit_listener.js'), context);
            if (action !== 'early') waiting();
            if (action === 'edit') mismatch();
            if (action === 'close') leave();
            else submit({ target: { querySelector: () => ({ value: 'demo_a' }) } });
            await new Promise(resolve => setImmediate(resolve));
            assert.equal(tracker.get(url).status, expected, action);
            assert.equal(tracker.get(url).pending, false);
        }
        // After Cancel tracking in VS Code, the page is never told to click.
        {
            const attempt = tracker.begin(url, 'cancelled solution');
            context.location = new URL(attempt.page);
            doc.querySelectorAll = () => [previous];
            pagehide = [];
            dispatched.length = 0;
            await vm.runInContext(script('submit_listener.js'), context);
            waiting();
            tracker.cancel(url);
            await requestClick();
            assert.deepEqual(dispatched, []);
            assert.equal(tracker.get(url).status, 'cancelled');
        }
        const python = tracker.begin(url, 'print(42)', 'python');
        context.location = new URL(python.page);
        await vm.runInContext(script('submit_listener.js'), context);
        assert.equal(injected.dataset.language, 'python');
        assert.equal(injected.dataset.code, 'print(42)');
        waiting();
        await requestClick();
        submit({ target: { querySelector: () => ({ value: 'demo_a' }) } });
        assert.equal(JSON.parse(saved).language, 'python');
        context.location = new URL(url.replace('/tasks/demo_a', '/submissions/me'));
        doc.querySelectorAll = () => [row('110', 'WA'), row('111', 'AC', task, 'Python (CPython 3.13.7)')];
        await vm.runInContext(script('submit_listener.js'), context);
        assert.equal(tracker.get(url).id, '111');
        assert.equal(tracker.get(url).language, 'python');
        const cf = 'https://codeforces.com/contest/4';
        const problem = cf + '/problem/A';
        const cfAttempt = tracker.begin(problem, 'int main() {}');
        context.location = new URL(cfAttempt.page);
        context.fetch = async address => {
            assert.equal(address, cf + '/my?locale=en');
            return { ok: true, url: address, text: async () => '' };
        };
        doc.querySelector = selector => selector.includes('table.status-frame-datatable');
        doc.querySelectorAll = () => [];
        pagehide = [];
        dispatched.length = 0;
        const manifest = JSON.parse(script('manifest.json'));
        const cfScripts = manifest.content_scripts.find(item => item.matches.includes('https://codeforces.com/contest/*/submit*'));
        for (const file of cfScripts.js) await vm.runInContext(script(file), context);
        assert.equal(injected.dataset.url, problem);
        assert.equal(injected.dataset.code, 'int main() {}');
        waiting();
        await requestClick();
        assert.deepEqual(dispatched, ['companion-click']);
        submit({ target: { querySelector: selector => selector.includes('submittedProblemIndex') ? { value: 'A' } : null } });
        leave();
        assert.equal(JSON.parse(saved).before, 0);
        assert.ok(!saved.includes('int main'));
        context.location = new URL(cf + '/my');
        doc.querySelectorAll = () => [{
            getAttribute: () => '456', cells: [{}, { textContent: 'GNU G++20' }],
            querySelector(selector) {
                if (selector.startsWith('a[')) return {
                    getAttribute: () => '/contest/4/problem/A', closest: () => ({ cellIndex: 0 })
                };
                if (selector.startsWith('[submissionVerdict]')) return { getAttribute: () => 'OK' };
                return null;
            }
        }];
        await vm.runInContext(script('submit_listener.js'), context);
        assert.equal(tracker.get(problem).status, 'AC');
        assert.equal(tracker.get(problem).link, cf + '/submission/456');
        assert.equal(saved, undefined);
        console.log('Codeforces submit, navigation and verdict handoff passed');

        // CodeChef is an SPA. Use the manifest's real scripts and the worker
        // without offscreen support to exercise the in-tab fallback.
        const chef = 'https://www.codechef.com';
        const chefTask = chef + '/problems/FLOW001';
        const chefScripts = manifest.content_scripts.find(item => item.matches.includes(chef + '/submit/*'));
        const runChef = async () => {
            for (const file of chefScripts.js) await vm.runInContext(script(file), context);
        };
        const chefCode = 'print(123)';
        const phases = [];
        let mode = 'normal', reads = 0;
        context.window.removeEventListener = () => {};
        context.setTimeout = (fn, delay) => { assert.equal(delay, mode === 'fast' ? 1500 : 4000); fn(); };
        context.chrome.runtime.sendMessage = data => new Promise(resolve => {
            if (data.type === 'companionVerdict') assert.equal(data.code, undefined);
            const sender = { id: 'local', url: context.location.href, documentId: 'doc', tab: { id: 12 } };
            assert.equal(onMessage(data, sender, response => {
                if (mode === 'fast' && data.status === 'confirming') resolve('tracking');
                else resolve(response);
            }), true);
        });
        worker.chrome.scripting = { async executeScript({ target, world, args }) {
            assert.equal(world, 'MAIN');
            assert.equal(target.documentIds[0], 'doc');
            assert.equal(target.tabId, 12);
            assert.equal(args[0], context.location.href);
            assert.equal(args[1], 'python');
            assert.equal(args[2], chefCode);
            phases.push(args[3]);
            if (mode === 'cancel') tracker.cancel(chefTask);
            return [{ result: args[3] === 'prepare' ? 'prepared' : 'clicked' }];
        } };
        context.fetch = async (address, options) => {
            assert.equal(options.credentials, 'include');
            if (address === chef + '/api/contests/PRACTICE/problems/FLOW001') {
                return { ok: true, url: address, json: async () => ({
                    status: 'success', problem_code: 'FLOW001', is_verified: true, disableCopyPaste: mode === 'restricted'
                }) };
            }
            assert.equal(address, chef + '/api/problems/my-submissions/PRACTICE/FLOW001');
            const submissions = [{ id: 300, language: 'PYTH 3', result_code: 3 }];
            if (reads++) submissions.push({ id: 301, language: 'PYTH 3', result_code: mode === 'normal' && reads === 2 ? 0 : 1 });
            return { ok: mode !== 'loggedOut', url: address, json: async () => ({ submissions }) };
        };
        doc.querySelectorAll = () => [{ href: chef + '/viewsolution/301' }];
        for (mode of ['normal', 'fast', 'cancel', 'restricted', 'loggedOut']) {
            reads = 0;
            phases.length = 0;
            const attempt = tracker.begin(chefTask, chefCode, 'python');
            context.location = new URL(attempt.page);
            await runChef();
            const success = mode === 'normal' || mode === 'fast';
            assert.deepEqual(phases, success ? ['prepare', 'submit'] : mode === 'cancel' ? ['prepare'] : []);
            const result = tracker.get(chefTask);
            assert.equal(result.status, success ? 'AC' : mode === 'cancel' ? 'cancelled' : 'blocked');
            if (mode === 'fast') assert.equal(reads, 2);
            if (mode === 'normal') {
                assert.equal(result.link, chef + '/viewsolution/301');
                assert.deepEqual(events.slice(-4), ['submitting', 'confirming', 'Judging', 'AC']);
            }
        }
        mode = 'normal';
        const late = tracker.begin(chefTask, chefCode, 'python');
        tracker.claim(late.token, late.page, true);
        tracker.report({ token: late.token, url: chefTask, id: '301', status: 'Judging' });
        tracker.stop(late.token, 'timeout');
        context.location = new URL(chef + '/viewsolution/301');
        doc.querySelectorAll = () => [{ href: chefTask }];
        reads = 2;
        await runChef();
        assert.equal(tracker.get(chefTask).status, 'AC');
        console.log('CodeChef submit, cancellation, restrictions, tab polling and recovery passed');
        console.log('C++ and Python submission checks passed');
        console.log('Browser handoff, row selection, progress, final verdict and fresh-tab recovery passed');
    } finally {
        tracker.dispose();
    }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
