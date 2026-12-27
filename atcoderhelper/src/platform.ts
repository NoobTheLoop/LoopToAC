export function codeforcesContest(base: string) {
    const match = /^https:\/\/codeforces\.com\/(contest|gym|group\/[a-zA-Z0-9]+\/contest)\/([1-9]\d{0,9})$/.exec(base);
    if (match) {
        return (match[1] === 'gym' ? 'CF Gym ' : match[1] === 'contest' ? 'CF ' : 'CF Group ') + match[2];
    }
}

// Only these task URLs may create files, receive a solution or produce official links.
export function taskInfo(raw: string) {
    const url = raw.replace(/[?#].*$/, '').replace(/\/$/, '');
    const at = /^https:\/\/atcoder\.jp\/contests\/([\w-]+)\/tasks\/([\w-]+)$/.exec(url);
    if (at) {
        const base = 'https://atcoder.jp/contests/' + at[1];
        return {
            platform: 'AtCoder' as const, url, contest: at[1], index: at[2],
            submit: base + '/submit?taskScreenName=' + at[2],
            mine: base + '/submissions/me', detail: base + '/submissions/'
        };
    }

    // Codeforces lists the same task in the archive and in the round.
    const path = url.replace(/^(https:\/\/codeforces\.com)\/problemset\/problem\/([1-9]\d*)\//, '$1/contest/$2/problem/');
    const cf = /^(.*)\/problem\/([a-zA-Z][a-zA-Z0-9]{0,9})$/.exec(path);
    const contest = cf && codeforcesContest(cf[1]);
    if (!cf || !contest) {
        return;
    }
    const base = cf[1];
    const index = cf[2].toUpperCase();
    return {
        platform: 'Codeforces' as const, url: base + '/problem/' + index, contest, index,
        submit: base + '/submit', mine: base + '/my', detail: base + '/submission/'
    };
}
