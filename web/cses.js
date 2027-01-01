// Shared by the toolbar, the submission tab and the background verdict reader.
globalThis.companionCses = (() => {
    const origin = 'https://cses.fi';
    const upload = origin + '/course/send.php';
    const resultUrl = id => origin + '/problemset/result/' + id + '/';
    const text = node => node?.textContent.replace(/\s+/g, ' ').trim() || '';

    function page(url) {
        const match = /^https:\/\/cses\.fi\/problemset\/(task|submit|result)\/([1-9]\d{0,15})\/?(?:[?#].*)?$/.exec(url);
        if (!match) return;
        const [, route, number] = match;
        if (route === 'result') return { route, id: number };
        if (number.length <= 10) return { route, number, task: '/problemset/task/' + number + '/' };
    }

    function problem(doc) {
        const title = text(doc.querySelector('.title-block h1'));
        const statement = doc.querySelector('.content .md');
        if (!title || !statement) throw new Error('Could not read this CSES problem statement.');
        const limit = text(doc.querySelector('.content .task-constraints')).match(/Time limit:\s*(\d+(?:\.\d+)?)\s*s\b/i);
        const samples = [];
        let input;
        for (const pre of statement.querySelectorAll('pre')) {
            const label = text(pre.previousElementSibling);
            const value = pre.textContent.replace(/\r\n?/g, '\n').replace(/\n$/, '');
            if (/^Input\s*:?$/i.test(label)) {
                input = value;
            } else if (/^Output\s*:?$/i.test(label) && input !== undefined) {
                samples.push({ input, output: value });
                input = undefined;
            }
        }
        return { title, samples, timeLimitMs: limit ? Math.round(Number(limit[1]) * 1000) : undefined };
    }

    // Let the site's own change handler populate the compiler/interpreter list.
    // Revalidate the page and controls after the last round trip to VS Code.
    function prepare(doc, info, language) {
        const form = doc.querySelector('input[type=file][name=file]')?.form;
        const lang = form?.querySelector('select[name=lang]');
        const cpp = language === 'cpp';
        const expected = cpp ? 'C++' : 'Python3';
        const version = cpp ? 'C++20' : 'CPython3';
        const valid = () => form?.isConnected && form.action === upload && form.method === 'post' &&
            form.enctype === 'multipart/form-data' && form.elements.namedItem('task')?.value === info.number &&
            form.elements.namedItem('file')?.files?.length === 0 &&
            form.querySelector('input[type=submit]:enabled, button[type=submit]:enabled');
        if ((!cpp && language !== 'python') || !valid() || !lang) return;
        lang.value = expected;
        lang.dispatchEvent(new Event('change', { bubbles: true }));
        const option = form.querySelector('select[name=option]');
        if (!option) return;
        option.value = version;
        const ready = () => valid() && lang.value === expected && option.value === version &&
            lang.selectedOptions[0]?.matches(':enabled') && option.selectedOptions[0]?.matches(':enabled');
        if (!ready()) return;
        return code => {
            if (!ready()) return;
            // Preserve CSES's hidden fields. Never place solution text in the DOM or storage.
            const body = new FormData(form);
            for (const [name, value] of [['task', info.number], ['lang', expected], ['option', version]]) {
                if (body.getAll(name).length !== 1 || body.get(name) !== value) return;
            }
            body.set('file', new File([code], 'solution.' + (cpp ? 'cpp' : 'py'), { type: 'text/plain' }));
            return body;
        };
    }

    // A redirect can lead straight to the result, or the receipt can contain
    // CSES's polling script. Neither a sidebar link nor a previous result is proof.
    async function receipt(response) {
        if (!response.ok) return;
        const target = page(response.url);
        if (target?.route === 'result') return target.id;
        if (response.url !== upload) return;
        const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
        const ids = new Set();
        for (const script of doc.querySelectorAll('script:not([src])')) {
            for (const match of script.textContent.matchAll(/\/ajax\/get_status\.php\?entry=([1-9]\d{0,15})["']/g)) {
                ids.add(match[1]);
            }
        }
        if (ids.size === 1) return [...ids][0];
    }

    const verdicts = new Map([
        ['ACCEPTED', 'AC'], ['WRONG ANSWER', 'WA'], ['TIME LIMIT EXCEEDED', 'TLE'],
        ['MEMORY LIMIT EXCEEDED', 'MLE'], ['OUTPUT LIMIT EXCEEDED', 'OLE'],
        ['RUNTIME ERROR', 'RE'], ['COMPILE ERROR', 'CE'], ['COMPILATION ERROR', 'CE'],
        ['INTERNAL ERROR', 'IE']
    ]);

    function summary(doc, id) {
        const fields = new Map();
        for (const row of doc.querySelectorAll('.content table.summary-table tr')) {
            fields.set(text(row.cells[0]).replace(/:$/, '').toLowerCase(), row.cells[1]);
        }
        const href = fields.get('task')?.querySelector('a[href]')?.getAttribute('href');
        const task = href && page(new URL(href, origin).href);
        const lang = text(fields.get('language'));
        const language = /^C\+\+(?:\s|$)/.test(lang) ? 'cpp' : /^(?:Python|CPython|PyPy)/i.test(lang) ? 'python' : undefined;
        if (task?.route !== 'task' || !language) return;
        const state = text(fields.get('status')).toUpperCase();
        const result = text(fields.get('result')).toUpperCase();
        // Individual tests may already say ACCEPTED while the solution is still being judged.
        const status = state === 'READY' ? verdicts.get(result) : verdicts.get(state) ||
            (state === 'PENDING' ? 'WJ' : /^(TESTING|JUDGING|COMPILING)\b/.test(state) ? 'Judging' : undefined);
        if (!status) return;
        let peak;
        if (state === 'READY') {
            for (const row of doc.querySelectorAll('.content table.narrow.closeable tr')) {
                const time = text(row.cells[2]).match(/^(\d+(?:\.\d+)?)\s*s$/);
                if (time && /^#\d+$/.test(text(row.cells[0]))) peak = Math.max(peak ?? 0, Math.round(Number(time[1]) * 1000));
            }
        }
        return { id, task: task.task, language, status, time: peak === undefined ? undefined : peak + ' ms' };
    }

    async function results(id) {
        const response = await fetch(resultUrl(id), {
            credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(10000)
        });
        if (!response.ok || page(response.url)?.id !== id) throw new Error('Cannot open CSES result');
        const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
        const row = summary(doc, id);
        return row ? [row] : [];
    }

    return { origin, upload, resultUrl, page, problem, prepare, receipt, summary, results };
})();
