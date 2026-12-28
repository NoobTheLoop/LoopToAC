export type Language = 'cpp' | 'python';

export const languages = {
    cpp: { label: 'C++', extension: '.cpp' },
    python: { label: 'Python 3', extension: '.py' }
} as const;

export function isSolution(file: string) {
    return /\.(cpp|py)$/i.test(file);
}

export function languageOf(file: string): Language {
    return /\.py$/i.test(file) ? 'python' : 'cpp';
}
