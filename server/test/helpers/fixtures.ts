import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));

/**
 * Respostas reais do RCC (consultadas em 2026-12-12) com dados pessoais substituídos por valores sintéticos.
 * Ver tools/mock-rcc/fixtures/real/LEIA-ME.md.
 */
export const fixture = (name: string): string => readFileSync(`${root}tools/mock-rcc/fixtures/real/${name}`, 'utf8');

export const repoFile = (relativePath: string): string => readFileSync(`${root}${relativePath}`, 'utf8');
