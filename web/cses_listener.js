globalThis.companionCses.listen = async function (doc, current) {
    const cses = globalThis.companionCses;
    const tracker = globalThis.loopToACVerdicts;
    const page = current.href;
    const info = cses.page(page);
    const pause = () => new Promise(resolve => setTimeout(resolve, 4000));

    // CSES refreshes the result page as judging finishes. This also lets an
    // opened result repair a known pending history entry after a restart.
    if (info?.route === 'result') {
        const row = cses.summary(doc, info.id);
        if (row && tracker.finals.test(row.status)) {
            await chrome.runtime.sendMessage({ type: 'companionDetail', ...row });
        }
        return;
    }

    const token = current.hash.match(/^#companion-([\da-f-]{36})$/)?.[1];
    if (info?.route !== 'submit' || !token) return;
    let interrupted = false;
    const interrupt = () => { interrupted = true; };
    const changed = () => interrupted || current.href !== page;
    const job = { token, task: info.task, url: cses.origin + info.task, before: 0 };
    const report = (status, row) => tracker.report(job, status, row).catch(() => 'offline');
    const leave = () => {
        interrupt();
        // A closed tab can no longer confirm the receipt. Unlock the sidebar
        // and distinguish an interrupted upload from an abandoned form.
        if (job.language) void report(job.sent ? 'unknown' : 'changed');
    };
    doc.addEventListener('submit', interrupt, true);
    doc.addEventListener('change', interrupt, true);
    window.addEventListener('pagehide', leave);
    try {
        const data = await chrome.runtime.sendMessage({ type: 'companionClaim', page, token, supportsPython: true });
        if (data?.type !== 'submit' || data.url !== job.url) return;
        job.language = data.language;
        if (changed()) return report('changed');
        // The site's language selector also emits a change during preparation.
        doc.removeEventListener('change', interrupt, true);
        const prepareFile = cses.prepare(doc, info, data.language);
        doc.addEventListener('change', interrupt, true);
        if (!prepareFile || typeof data.code !== 'string' || !data.code.trim()) return report('blocked');
        const existing = new Set(Array.from(doc.querySelectorAll('a[href*="/problemset/result/"]'),
            link => cses.page(link.href)?.id));
        if (await report('submitting') !== 'ok') return;
        if (changed()) return report('changed');
        const body = prepareFile(data.code);
        if (!body || changed()) return report('changed');

        // Only this request uploads source. An uncertain response must never
        // trigger a second upload, even if the connection to VS Code drops.
        job.sent = Date.now();
        const response = await fetch(cses.upload, {
            method: 'POST', body, mode: 'same-origin', credentials: 'same-origin', signal: AbortSignal.timeout(20000)
        });
        job.id = await cses.receipt(response);
        if (!job.id || existing.has(job.id)) return report('unknown');
    } catch {
        return report(job.sent ? 'unknown' : 'blocked');
    } finally {
        doc.removeEventListener('submit', interrupt, true);
        doc.removeEventListener('change', interrupt, true);
        window.removeEventListener('pagehide', leave);
    }

    let reply = await report('WJ', { id: job.id });
    // In browsers without offscreen documents, keep polling from this tab.
    while (reply !== 'tracking' && reply !== 'expired') {
        if (Date.now() - job.sent >= tracker.TRACK_WINDOW_MS) {
            await report('timeout');
            break;
        }
        await pause();
        try {
            const row = tracker.select(await cses.results(job.id), job);
            if (!row) continue;
            reply = await report(row.status, row);
            if (reply === 'ok' && tracker.finals.test(row.status)) break;
        } catch { /* Retry only the result lookup. */ }
    }
    if (!changed()) current.replace(cses.resultUrl(job.id));
};

void globalThis.companionCses.listen(document, location);
