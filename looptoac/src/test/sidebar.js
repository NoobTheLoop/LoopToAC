// Loaded before the sidebar script by test-browser.cjs. Only local run messages need a reply.
const runs = [];
const links = [];
function acquireVsCodeApi() {
    return { postMessage(message) {
        if (message.type === 'run') {
            runs.push(message);
        } else if (message.type === 'open_url') {
            links.push(message.url);
        }
    } };
}

window.addEventListener('load', async () => {
    const log = document.querySelector('body > pre');
    const byId = id => document.getElementById(id);
    const card = i => byId('body' + i).closest('.card');
    const toggle = i => card(i).querySelector('.case-toggle');
    const open = i => toggle(i).getAttribute('aria-expanded') === 'true' && !byId('body' + i).inert;
    const closed = i => toggle(i).getAttribute('aria-expanded') === 'false' && byId('body' + i).inert;
    const check = (label, ok) => { log.textContent += label + (ok ? ' PASS\n' : ' FAIL\n'); };
    const pass = { type: 'result', ok: true, actual: '4', durationMs: 12 };
    function reply(index, result) {
        const request = runs[0];
        if (request?.index !== index) {
            throw new Error('Expected a run for case ' + index);
        }
        if (result.type !== 'stderr') {
            runs.shift();
        }
        window.dispatchEvent(new MessageEvent('message', { data: { revision: request.revision, index, ...result } }));
    }
    // Finish CSS transitions deterministically even under Chromium's virtual clock.
    async function settle() {
        await Promise.resolve();
        for (const animation of document.getAnimations()) {
            if (animation instanceof CSSTransition) {
                animation.finish();
            }
        }
        await new Promise(resolve => setTimeout(resolve, 0));
    }
    try {
        byId('runBtn0').click();
        reply(0, { type: 'stderr', text: 'trace' });
        check('running case stays open', open(0) && byId('stderr0').textContent === 'trace');
        reply(0, pass);
        await settle();
        check('AC with debug collapses', closed(0) && byId('body0').offsetHeight === 0 && byId('miniVerdict0').textContent === 'AC');
        toggle(0).click();
        await settle();
        check('reopening preserves output and debug', open(0) && byId('body0').offsetHeight > 0 &&
            byId('actual0').value === '4' && byId('stderr0').textContent === 'trace');
        byId('runBtn0').click();
        reply(0, { ...pass, autoCollapse: false });
        check('disabled setting preserves an open case', open(0));
        byId('runBtn1').click();
        reply(1, { type: 'stderr', text: 'trace' });
        check('debug keeps closed cases closed while running', closed(1));
        reply(1, { ...pass, autoCollapse: false });
        check('disabled setting preserves a closed case', closed(1));

        const scrolls = [];
        window.scrollBy = options => scrolls.push(options.top);
        byId('casesList').style.marginTop = '100vh';
        byId('runAllBtn').click();
        reply(0, pass);
        await Promise.resolve();
        reply(1, { type: 'result', ok: false, actual: '5' });
        await Promise.resolve();
        check('WA expands during Run All without scrolling', open(1) && closed(0) && closed(2) &&
            byId('actual1').value === '5' && scrolls.length === 0);
        reply(2, { type: 'runtime_error', error: 'crashed' });
        await settle();
        check('all failures show details', open(1) && open(2) && byId('errorPre2').textContent === 'crashed' &&
            byId('summaryFail').textContent === '2');
        const header = document.querySelector('.topbar');
        const offset = getComputedStyle(header).position === 'sticky' ? header.offsetHeight : 0;
        check('only the first failure is revealed', scrolls.length === 1 &&
            Math.abs(card(1).getBoundingClientRect().top - scrolls[0] - offset - 8) < 1);
        for (const type of ['tle', 'ole', 'compile_error']) {
            toggle(1).click();
            byId('runBtn1').click();
            reply(1, { type, timeLimitMs: 2000, limitMiB: 10, error: 'failed' });
            check(type + ' opens a closed case', open(1));
        }
        byId('runAllBtn').click();
        reply(0, { type: 'cancelled' });
        await settle();
        check('stop ignores old failures', scrolls.length === 1 && runs.length === 0);
        byId('runAllBtn').click();
        for (const index of [0, 1, 2]) {
            reply(index, pass);
            await Promise.resolve();
        }
        await settle();
        check('successful rerun collapses all without scrolling', [0, 1, 2].every(closed) && scrolls.length === 1);
        byId('toggleAllBtn').click();
        check('expand all still works', [0, 1, 2].every(open));
        byId('addBtn').click();
        const fields = [...card(3).querySelectorAll('textarea')];
        check('new case fields are blank and labeled', fields.length === 3 &&
            fields.every(field => !field.value && !field.placeholder && field.labels.length === 1 &&
                card(3).querySelector('[data-copy-target="' + field.id + '"]')) && byId('actual3').readOnly);
        const task = document.body.dataset.problemUrl;
        if (task.startsWith('https://codeforces.com/') || task.startsWith('https://www.codechef.com/')) {
            const revision = document.body.dataset.revision;
            const emit = message => window.dispatchEvent(new MessageEvent('message', { data: { revision, ...message } }));
            const chef = task.startsWith('https://www.codechef.com/');
            const site = chef ? 'CodeChef' : 'Codeforces';
            const link = chef ? 'https://www.codechef.com/viewsolution/456' : 'https://codeforces.com/contest/4/submission/456';
            const verdict = { language: 'cpp', link, id: '456', pending: true, status: chef ? 'Judging' : 'Pretests passed' };
            emit({ type: 'verdict', verdict });
            check('pending verdict keeps Submit disabled', byId('submitBtn').disabled && byId('official').dataset.tone === 'pending' &&
                byId('officialStatus').textContent === verdict.status);
            emit({ type: 'verdict', verdict: { ...verdict, pending: false, status: 'AC', time: '12 ms' } });
            check('final ' + site + ' verdict and time', !byId('submitBtn').disabled && byId('official').dataset.tone === 'pass' &&
                byId('officialHeading').textContent === site + ' · C++' && byId('officialNote').textContent === '12 ms');
            emit({ type: 'history', task, entries: [] });
            byId('openProblemBtn').click();
            byId('officialLink').click();
            byId('contestHistory').click();
            check('all links target the correct judge', links.length === 3 && links[0] === task && links[1] === link &&
                links[2] === (chef ? task + '?tab=submissions' : 'https://codeforces.com/contest/4/my'));
        }
        log.textContent += 'DONE';
    } catch (error) {
        log.textContent += error.message + ' FAIL';
    }
});
