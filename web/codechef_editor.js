// Serialized by chrome.scripting into the CodeChef page. This function must be
// self-contained. Use the site's own editor, language menu and submit handler.
globalThis.companionChefEditor = async function (page, language, code, phase) {
    const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
    const normalize = value => value.replace(/\r\n?/g, '\n');
    const matches = value => (language === 'python' ? /^(?:PYTH(?:ON)?|CPYTHON|PYPY?)\s*3/i
        : /^(?:GNU\s*)?(?:C\+\+|CPP|G\+\+)/i).test(value.trim());
    const selector = () => document.getElementById('language-select');
    const editor = () => document.getElementById('submit-ide-v2')?.env?.editor;
    const button = () => document.getElementById('submit_btn');
    const allowed = ace => ace && !ace.getReadOnly() && !ace.commands?.commands?.disablePaste &&
        !document.querySelector('[class*="lockedLine"]');
    const enabled = btn => btn && !btn.disabled && btn.getAttribute('aria-disabled') !== 'true' &&
        btn.getClientRects().length && btn.textContent.trim() === 'Submit';
    const current = () => location.href === page && location.origin === 'https://www.codechef.com';
    const ready = () => current() && allowed(editor()) && matches(selector()?.textContent || '') &&
        enabled(button()) && !document.querySelector('[role="dialog"], [class*="ide-overlay__progress"]');
    const unchanged = () => ready() && normalize(editor().getValue()) === normalize(code);
    if (!current()) return 'changed';
    if (phase === 'submit') {
        if (!unchanged()) return 'changed';
        button().click();
        return 'clicked';
    }
    if (phase !== 'prepare') return 'blocked';
    // The SPA loads the saved language and source asynchronously. Wait for a
    // stable editor before filling it, including after a language change.
    const until = Date.now() + 20000;
    let opened = false, switched = false, previous, stableSince;
    while (Date.now() < until && current()) {
        await pause(200);
        if (!current()) return 'changed';
        const select = selector(), ace = editor();
        if (!select || !ace || !button() || !select.textContent.trim()) continue;
        if (!allowed(ace)) return 'blocked';
        if (!matches(select.textContent)) {
            if (!opened) {
                opened = true;
                select.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true }));
            }
            if (!switched) {
                const menu = document.getElementById(select.getAttribute('aria-controls')) ||
                    document.querySelector('[role="listbox"][aria-labelledby*="language-select"]');
                if (!menu) continue;
                const options = Array.from(menu.querySelectorAll('[role="option"][data-value]'))
                    .filter(o => o.getAttribute('aria-disabled') !== 'true' && matches(o.dataset.value));
                const choice = options.find(o => !/^PYP/i.test(o.dataset.value)) || options[0];
                if (!choice) return 'blocked';
                switched = true;
                choice.click();
            }
            continue;
        }
        if (!ready()) continue;
        if (previous !== ace.getValue()) {
            previous = ace.getValue();
            stableSince = Date.now();
        }
        if (Date.now() - stableSince < 600) continue;
        ace.setValue(normalize(code), -1);
        await pause(400);
        return unchanged() ? 'prepared' : 'changed';
    }
    return 'blocked';
};
