
// Read the next normalized character without splitting large output into lines.
// CR is ignored, blank lines disappear and spaces within a line collapse.
class OutputCursor {
    private offset = 0;

    constructor(private readonly text: string) {}

    next() {
        let separator = 0;
        const leading = this.offset === 0;
        while (this.offset < this.text.length) {
            const code = this.text.charCodeAt(this.offset);
            if (code === 13) {
                this.offset++;
                continue;
            }
            if (code === 32 || (code >= 9 && code <= 12) ||
                (code >= 160 && /\s/.test(this.text[this.offset]))) {
                if (!leading) {
                    separator = code === 10 ? 10 : separator || 32;
                }
                this.offset++;
                continue;
            }
            if (separator) {
                return separator;
            }
            this.offset++;
            return code;
        }
        return -1;
    }
}

/** Empty on acceptance. The webview can display the reason without a second comparison. */
export function mismatch(expected: string, actual: string) {
    if (expected === actual) {
        return '';
    }
    const left = new OutputCursor(String(expected ?? ''));
    const right = new OutputCursor(String(actual ?? ''));
    let line = 1;
    for (let first = true; ; first = false) {
        const a = left.next();
        const b = right.next();
        if (a !== b) {
            if (first && b === -1) { return 'No output received'; }
            if (first && a === -1) { return 'Expected empty output'; }
            // When one output ends after a matching line, the missing line is the next one.
            if ((a === -1 && b === 10) || (b === -1 && a === 10)) {
                line++;
            }
            return 'First mismatch on non-empty line ' + line;
        }
        if (a === -1) { return ''; }
        if (a === 10) { line++; }
    }
}

export function judge(expected: string, actual: string) {
    return !mismatch(expected, actual);
}
