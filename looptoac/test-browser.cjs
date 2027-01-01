// Runs the offline browser fixtures in headless Chrome, Edge or Chromium.
// Usage after npm run compile: node test-browser.cjs. Set CHROME_PATH to choose a browser.
// Without a browser the run is skipped locally and fails on CI.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const fixtures = ['samples.html', 'codeforces.html', 'codechef.html', 'cses.html', 'submit-form.html',
    'sidebar-cpp.html', 'sidebar-python.html', 'sidebar-codeforces.html', 'sidebar-codechef.html', 'sidebar-cses.html'];

function findBrowser() {
    if (process.env.CHROME_PATH) {
        return process.env.CHROME_PATH;
    }
    const candidates = {
        win32: [
            // Some Windows Edge builds exit successfully without returning the DOM.
            path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Google\\Chrome\\Application\\chrome.exe'),
            path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Microsoft\\Edge\\Application\\msedge.exe'),
            path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Microsoft\\Edge\\Application\\msedge.exe')
        ],
        darwin: [
            '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
            '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
            '/Applications/Chromium.app/Contents/MacOS/Chromium'
        ]
    }[process.platform] ?? ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge']
        .flatMap(name => (process.env.PATH || '').split(path.delimiter).map(dir => path.join(dir, name)));
    return candidates.find(file => fs.existsSync(file));
}

function run(browser, fixture) {
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'companion-browser-'));
    try {
        let page = path.join(__dirname, 'src', 'test', fixture);
        if (fixture.startsWith('sidebar-')) {
            // Exercise the actual rendered webview with a stand-in for the VS Code host.
            const { getHtml } = require('./out/ui/html');
            const language = fixture === 'sidebar-python.html' ? 'python' : 'cpp';
            const url = fixture === 'sidebar-codeforces.html' ? 'https://codeforces.com/contest/4/problem/A'
                : fixture === 'sidebar-codechef.html' ? 'https://www.codechef.com/problems/FLOW001'
                : fixture === 'sidebar-cses.html' ? 'https://cses.fi/problemset/task/1068/' : undefined;
            const samples = Array.from({ length: 3 }, () => ({ input: '2', output: '4' }));
            const checks = fs.readFileSync(path.join(__dirname, 'src', 'test', 'sidebar.js'), 'utf8');
            page = path.join(profile, fixture);
            fs.writeFileSync(page, getHtml(samples, { language, url }).replace('<script>',
                () => `<pre></pre><script>${checks}</script><script>`));
        }
        const args = ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
            '--user-data-dir=' + profile, '--virtual-time-budget=60000',
            '--dump-dom', pathToFileURL(page).href];
        if (process.platform === 'linux') {
            // Ubuntu runners restrict the user namespaces Chrome's sandbox needs.
            args.unshift('--no-sandbox');
        }
        const html = execFileSync(browser, args, { encoding: 'utf8', timeout: 120000, stdio: ['ignore', 'pipe', 'ignore'] });
        return (html.match(/<pre>([\s\S]*?)<\/pre>/)?.[1] ?? '').trim();
    } finally {
        fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
    }
}

const browser = findBrowser();
if (!browser) {
    console.log('Browser fixtures skipped: no Chrome, Edge or Chromium found. Set CHROME_PATH to run them.');
    process.exitCode = process.env.CI ? 1 : 0;
} else {
    for (const fixture of fixtures) {
        const lines = run(browser, fixture).split(/\r?\n/).filter(Boolean);
        // Each fixture ends with DONE, so a run cut short by the time budget cannot pass.
        const finished = lines.at(-1) === 'DONE';
        const cases = finished ? lines.slice(0, -1) : lines;
        const failed = cases.filter(line => !line.endsWith(' PASS'));
        if (!finished || !cases.length || failed.length) {
            console.error(fixture + ' failed:\n' + (failed.join('\n') || '') + (finished ? '' : '\n(did not finish)'));
            process.exitCode = 1;
        } else {
            console.log(fixture + ': ' + cases.length + ' cases passed');
        }
    }
}
