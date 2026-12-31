(async function () {
    const chef = globalThis.companionCodechef;
    const tracker = globalThis.loopToACVerdicts;
    const page = location.href;
    const info = chef.page(page);
    const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

    // A solution page's breadcrumb identifies the problem. Re-read only the
    // signed-in user's result list and reconcile a known, unresolved ID.
    if (info?.id) {
        const until = Date.now() + tracker.TRACK_WINDOW_MS;
        while (location.href === page && Date.now() < until) {
            const problem = Array.from(document.querySelectorAll('a[href*="/problems/"]'), a => chef.page(a.href))
                .find(p => p?.route === 'problems');
            if (problem) {
                try {
                    const row = (await chef.list(problem)).find(r => r.id === info.id);
                    if (!row) return;
                    if (tracker.finals.test(row.status)) {
                        await chrome.runtime.sendMessage({ type: 'companionDetail', ...row });
                        return;
                    }
                } catch { return; }
            }
            await pause(problem ? 4000 : 1000);
        }
        return;
    }

    const token = location.hash.match(/^#companion-([\da-f-]{36})$/)?.[1];
    if (!token || info?.route !== 'submit') return;
    const data = await chrome.runtime.sendMessage({ type: 'companionClaim', page, token, supportsPython: true });
    if (data?.type !== 'submit' || data.url !== chef.origin + info.task) return;
    const job = { token, url: data.url, task: info.task, language: data.language };
    const report = (status, row) => tracker.report(job, status, row).catch(() => 'offline');
    const editor = phase => chrome.runtime.sendMessage({
        type: 'companionChefEditor', page, code: data.code, language: data.language, phase
    });
    let interrupted = false, clicking = false;
    const leave = () => {
        interrupted = true;
        if (!clicking) void report('blocked');
    };
    const manual = event => {
        if (event.target.closest?.('#submit_btn') ||
            (event.key === 'Enter' && (event.ctrlKey || event.metaKey))) interrupted = true;
    };
    window.addEventListener('pagehide', leave, { once: true });
    window.addEventListener('click', manual, true);
    window.addEventListener('keydown', manual, true);
    try {
        const problem = await chef.problemData(info);
        if (!problem.is_verified || problem.submit_error || problem.disableCopyPaste) return report('blocked');
        const rows = await chef.list(info);
        job.before = Math.max(0, ...rows.map(row => Number(row.id)));
        if (interrupted || location.href !== page) return report('changed');
        const prepared = await editor('prepare');
        if (prepared !== 'prepared') return report(prepared === 'changed' ? 'changed' : 'blocked');
        if (interrupted || location.href !== page) return report('changed');
        // Check that VS Code still wants this attempt just before the one click.
        if (await report('submitting') !== 'ok') return;
        if (interrupted || location.href !== page) return report('changed');
        clicking = true;
        job.sent = Date.now();
        const result = await editor('submit');
        if (result !== 'clicked') return report(result === 'changed' ? 'changed' : 'unknown');
    } catch {
        return report(clicking ? 'unknown' : 'blocked');
    } finally {
        window.removeEventListener('click', manual, true);
        window.removeEventListener('keydown', manual, true);
        window.removeEventListener('pagehide', leave);
    }

    // CodeChef stays on its React page after a submission. Hand off immediately
    // to the offscreen reader. Older browsers can poll in this tab instead.
    let response = await report('confirming');
    if (response === 'tracking') {
        // A visible result can arrive before the next background poll. Use the
        // solution link as a hint only, and verify it against My Submissions.
        while (location.href === page && Date.now() - job.sent < 30000) {
            await pause(1500);
            const ids = Array.from(document.querySelectorAll('a[href*="/viewsolution/"]'), a => chef.page(a.href)?.id)
                .filter(id => Number(id) > job.before);
            if (!ids.length) continue;
            try {
                const row = tracker.select(await chef.list(info), job);
                if (row && ids.includes(row.id) && tracker.finals.test(row.status)) await report(row.status, row);
            } catch { /* The background reader still owns retries and timeouts. */ }
            return;
        }
        return;
    }
    const until = job.sent + tracker.TRACK_WINDOW_MS;
    let last;
    while (response !== 'tracking' && response !== 'expired' && Date.now() < until) {
        await pause(4000);
        if (!job.id && Date.now() - job.sent >= 30000) break;
        try {
            const row = tracker.select(await chef.list(info), job);
            if (!row) continue;
            job.id = row.id;
            if (row.status === last) continue;
            response = await report(row.status, row);
            if (response === 'ok') {
                if (tracker.finals.test(row.status)) return;
                last = row.status;
            }
        } catch (error) {
            if (error.message === 'Ambiguous submission') break;
        }
    }
    if (response !== 'tracking' && response !== 'expired') await report(job.id ? 'timeout' : 'unknown');
})();
