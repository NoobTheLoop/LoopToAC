import { messages, resetVscode, settings, vscode } from './vscodeStub';
import * as assert from 'node:assert/strict';
import { BrowserUpdates, browserRelease, newer } from '../browserUpdates';

const repo = 'https://github.com/NoobTheLoop/LoopToAC/releases';
const release = (version: string) => ({
    tag_name: 'v0.6.0', draft: false, prerelease: false,
    assets: [
        { state: 'uploaded', name: 'looptoac-0.6.0.vsix' },
        { state: 'uploaded', name: 'looptoac-web-' + version + '.zip', browser_download_url: 'https://example.org/untrusted' }
    ]
});
const settle = () => new Promise<void>(resolve => setImmediate(resolve));

suite('Browser companion updates', () => {
    const originalFetch = globalThis.fetch;
    const saved = new Map<string, any>();
    const state = {
        get: (key: string) => saved.get(key),
        update: async (key: string, value: unknown) => { saved.set(key, value); }
    };
    let updates: BrowserUpdates;
    let requests: number;
    let version: string;
    let links: string[];
    setup(() => {
        resetVscode();
        saved.clear();
        requests = 0;
        version = '1.10.0';
        links = [];
        vscode.env.openExternal = async (uri: {toString(): string}) => { links.push(uri.toString()); return true; };
        globalThis.fetch = async () => {
            requests++;
            return Response.json(release(version));
        };
        updates = new BrowserUpdates(state, () => {});
    });
    teardown(() => {
        updates.dispose();
        globalThis.fetch = originalFetch;
        resetVscode();
    });

    test('compares browser version components numerically, independently of the VSIX tag', () => {
        assert.ok(newer('1.10.0', '1.9.99'));
        assert.ok(newer('2.0.0', '1.20.0'));
        assert.ok(newer('1.7.10', '1.7.9'));
        assert.ok(!newer('1.7.1', '1.7.1'));
        assert.ok(!newer('1.9.0', '1.10.0'));
        assert.deepEqual(browserRelease(release(version)), { tag: 'v0.6.0', version });
    });

    test('rejects untrusted tags, previews, malformed or ambiguous assets', () => {
        const good = release(version);
        for (const item of [undefined, {}, { ...good, prerelease: true }, { ...good, draft: true },
            { ...good, tag_name: 'v0.5.0/../../bad' }, { ...good, assets: [] },
            { ...good, assets: good.assets.concat(release('1.8.1').assets) },
            { ...good, assets: [{ ...good.assets[1], state: 'starter' }] },
            release('1.7.1-beta'), release('1.7.100000'), release('../2.0.0'), release('1.07.1')]) {
            assert.equal(browserRelease(item), undefined);
        }
    });

    test('checks after contact, shares concurrent reads and remembers a dismissed update across restarts', async () => {
        assert.equal(requests, 0);
        updates.connected('1.9.0');
        updates.connected('1.9.0');
        await settle();
        assert.equal(requests, 1);
        assert.match(messages[0], /1\.9\.0 → 1\.10\.0/);
        assert.deepEqual(links, []);
        updates.dispose();
        updates = new BrowserUpdates(state, () => {});
        updates.connected('1.9.0');
        await settle();
        assert.equal(requests, 1);
        assert.equal(messages.length, 1);
        assert.equal(updates.available, version);
        const cache = saved.get('looptoac.browserRelease.v1');
        cache.checkedAt -= 86400001;
        version = '1.11.0';
        updates.connected('1.9.0');
        await settle();
        assert.equal(requests, 2);
        assert.equal(messages.length, 2);
        assert.match(messages[1], /1\.11\.0/);
        updates.connected('1.11.0');
        assert.equal(updates.available, undefined);
    });

    test('an explicit check bypasses the cache and opens only the official ZIP after a click', async () => {
        updates.connected('1.9.0');
        await settle();
        vscode.window.showInformationMessage = async () => 'Download ZIP';
        await updates.check();
        await settle();
        assert.equal(requests, 2);
        assert.deepEqual(links, [repo + '/download/v0.6.0/looptoac-web-1.10.0.zip']);
    });

    test('silent offline failure has a cooldown and a manual check can retry', async () => {
        globalThis.fetch = async () => { requests++; throw new Error('offline'); };
        updates.connected('1.9.0');
        await settle();
        updates.connected('1.9.0');
        await settle();
        assert.equal(requests, 1);
        assert.deepEqual(messages, []);
        await updates.check();
        assert.equal(requests, 2);
        assert.match(messages[0], /Could not check/);
        assert.deepEqual(links, []);
    });

    test('current and development builds never get a downgrade prompt', async () => {
        updates.connected(version);
        await settle();
        assert.deepEqual(messages, []);
        await updates.check();
        assert.match(messages[0], /up to date/);
        updates.connected('2.0.0');
        await settle();
        assert.equal(messages.length, 1);
        await updates.check();
        assert.match(messages[1], /newer than/);
    });

    test('distinguishes no connection from an older companion without inventing its version', async () => {
        updates.connected('malformed');
        assert.equal(requests, 0);
        await updates.check();
        assert.match(messages[0], /Import a problem/);
        updates.connected();
        await settle();
        assert.match(messages[1], /did not report/);
        assert.equal(updates.available, undefined);
        assert.deepEqual(links, []);
    });

    test('the automatic opt-out keeps manual checks available', async () => {
        settings.autoCheckBrowserUpdates = false;
        updates.connected('1.8.0');
        await settle();
        assert.equal(requests, 0);
        vscode.window.showInformationMessage = async () => 'View Release';
        await updates.check();
        await settle();
        assert.equal(requests, 1);
        assert.deepEqual(links, [repo + '/tag/v0.6.0']);
    });

    test('a newer connection during a request prevents a stale prompt', async () => {
        let finish!: (response: Response) => void;
        globalThis.fetch = () => new Promise(resolve => { finish = resolve; });
        updates.connected('1.8.0');
        updates.connected(version);
        finish(Response.json(release(version)));
        await settle();
        assert.deepEqual(messages, []);
        assert.equal(updates.available, undefined);
    });
});
