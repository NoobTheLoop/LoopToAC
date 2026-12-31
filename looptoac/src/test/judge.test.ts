import * as assert from 'node:assert/strict';
import { judge, mismatch } from '../judge';

suite('Output comparison', () => {
    test('preserves whitespace and line rules for mixed line endings and Unicode', () => {
        const normalize = (s: string) => s.replace(/\r/g, '').trim().split(/\n+/)
            .map(line => line.trim().replace(/\s+/g, ' ')).filter(Boolean).join('\n');
        const tokens = ['a', 'b', '🐈', ' ', '\t', '\n', '\r', '\u00a0', '\ufeff', '\u2028'];
        let seed = 451;
        function sample() {
            let s = '';
            for (let i = 0; i < 30; i++) {
                seed = (seed * 16807) % 2147483647;
                s += tokens[seed % tokens.length];
            }
            return s;
        }
        for (let i = 0; i < 500; i++) {
            const a = sample();
            const b = sample();
            assert.ok(judge(a, normalize(a)), JSON.stringify(a));
            assert.equal(judge(a, b), normalize(a) === normalize(b));
        }
    });

    test('reports a missing, extra or changed non-empty line', () => {
        assert.equal(mismatch('x', ' \r\n'), 'No output received');
        assert.equal(mismatch('', 'x'), 'Expected empty output');
        for (const other of ['a', 'a\nc', 'a b']) {
            const reason = other === 'a b' ? 'First mismatch on non-empty line 1' : 'First mismatch on non-empty line 2';
            assert.equal(mismatch('a\n \nb', other), reason);
            assert.equal(mismatch(other, 'a\n \nb'), reason);
        }
        const prefix = '1 2\n'.repeat(100000);
        assert.equal(mismatch(prefix + '3', prefix + '4'), 'First mismatch on non-empty line 100001');
    });
});
