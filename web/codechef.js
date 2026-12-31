// Shared by the toolbar import, CodeChef tabs and the offscreen verdict reader.
globalThis.companionCodechef = (() => {
    const origin = 'https://www.codechef.com';
    function page(url) {
        if (typeof url !== 'string' || !url.startsWith(origin + '/')) return;
        const path = url.slice(origin.length).split(/[?#]/, 1)[0].replace(/\/$/, '');
        const detail = /^\/viewsolution\/([1-9]\d{0,15})$/.exec(path);
        if (detail) return { route: 'detail', id: detail[1] };
        const match = /^(?:\/([A-Z0-9][A-Z0-9_-]{0,39}))?(?:\/(problems|submit)\/([A-Z0-9][A-Z0-9_-]{0,39}))?$/.exec(path);
        if (!match || !path || match[1] === 'PRACTICE') return;
        const [, contest, route, index] = match;
        const prefix = contest ? '/' + contest : '';
        return { contest: contest || 'PRACTICE', route: route || 'contest', index,
            task: index && prefix + '/problems/' + index };
    }

    async function json(path) {
        const url = origin + '/api/' + path;
        const response = await fetch(url, {
            credentials: 'include', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10000)
        });
        if (!response.ok || response.url !== url) throw new Error('Cannot read CodeChef. Check your sign-in and page access.');
        const data = await response.json();
        if (!data || data.status === 'error') throw new Error('CodeChef did not return the requested data.');
        return data;
    }

    function schedule(start, end) {
        start = Number(start) * 1000;
        end = Number(end) * 1000;
        if (Number.isSafeInteger(start) && Number.isSafeInteger(end) && start > 0 && end > start) {
            return { start, end };
        }
    }

    async function contestTimes(info) {
        const data = await json('contests/' + info.contest);
        const times = data.code === info.contest && schedule(data.time?.start, data.time?.end);
        if (!times) throw new Error('No schedule available for this CodeChef contest.');
        return times;
    }

    async function problemData(info) {
        const data = await json('contests/' + info.contest + '/problems/' + info.index);
        if (data.status !== 'success' || data.problem_code !== info.index ||
            (data.contest_code || 'PRACTICE') !== info.contest) {
            throw new Error('Could not verify the CodeChef problem and contest.');
        }
        return data;
    }

    function problem(info, data) {
        const cases = data.problemComponents?.sampleTestCases;
        if (!Array.isArray(cases)) throw new Error('CodeChef did not provide a readable sample list.');
        const samples = [];
        for (const entry of cases) {
            if (entry?.isDeleted === true || Number(entry?.isDeleted) === 1) continue;
            if (typeof entry?.input !== 'string' || typeof entry.output !== 'string') {
                throw new Error('Incomplete CodeChef sample. Reload the problem and try again.');
            }
            samples.push({ input: entry.input.replace(/\r\n?/g, '\n'), output: entry.output.replace(/\r\n?/g, '\n') });
        }
        const ms = Math.round(Number(data.max_timelimit) * 1000);
        const practice = info.contest === 'PRACTICE';
        return {
            title: data.problem_name || info.index, group: practice ? 'CodeChef Practice' : data.contest_name,
            samples, timeLimitMs: ms >= 1 && ms <= 600000 ? ms : undefined,
            schedule: practice ? undefined : schedule(data.time?.submit_start_date, data.time?.end_date)
        };
    }

    // My Submissions uses numeric result codes, seconds and KiB. A running
    // submission can have a null result. Unrecognized results stay provisional.
    const statuses = new Map([
        [1, 'AC'], [2, 'PARTIAL'], [3, 'WA'], [4, 'TLE'], [5, 'RE'], [6, 'CE'],
        [7, 'MLE'], [8, 'RE'], [9, 'IE'], [10, 'FAIL'], [30, 'REJECTED']
    ]);
    function language(label) {
        const name = String(label || '').trim();
        if (/^(?:GNU\s*)?(?:C\+\+|CPP|G\+\+)/i.test(name)) return 'cpp';
        if (/^(?:PYTH(?:ON)?|CPYTHON|PYPY?)\s*3/i.test(name)) return 'python';
    }
    function readRows(info, data) {
        if (!Array.isArray(data.submissions)) throw new Error('Cannot read CodeChef My Submissions.');
        return data.submissions.map(item => {
            const id = String(item?.id ?? '');
            if (!/^[1-9]\d{0,15}$/.test(id) || !Number.isSafeInteger(Number(id))) {
                throw new Error('Unrecognized CodeChef submission ID.');
            }
            const status = statuses.get(/^\d+$/.test(item.result_code) ? Number(item.result_code) : 0) || 'Judging';
            const time = /^\d+(?:\.\d+)?$/.test(item.time) ? Math.round(Number(item.time) * 1000) + ' ms' : undefined;
            const memory = /^\d+$/.test(item.memory) ? item.memory + ' KiB' : undefined;
            return { id, task: info.task, language: language(item.language), status, time, memory };
        });
    }

    async function list(info) {
        return readRows(info, await json('problems/my-submissions/' + info.contest + '/' + info.index));
    }
    return { origin, page, contestTimes, problemData, problem, list, readRows, language };
})();
