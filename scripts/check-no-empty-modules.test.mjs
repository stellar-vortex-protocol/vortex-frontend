import { describe, expect, it } from 'vitest';
import { findProblems, parseAllowlist } from './check-no-empty-modules.mjs';

const root = 'scripts/fixtures/no-empty-modules';
const files = ['src/empty.ts', 'src/noexport.ts', 'src/valid.ts'];

describe('check-no-empty-modules', () => {
  it('flags empty and no-export files only', () => {
    const problems = findProblems(files, root, new Set());
    expect(problems).toEqual(['src/empty.ts: zero-byte module', 'src/noexport.ts: no export statement']);
  });
  it('honours the allowlist', () => {
    expect(findProblems(files, root, new Set(['src/empty.ts', 'src/noexport.ts']))).toEqual([]);
  });
  it('accepts entries with a path and a reason', () => {
    const { paths, problems } = parseAllowlist([{ path: 'src/empty.ts', reason: 'Placeholder.' }]);
    expect([...paths]).toEqual(['src/empty.ts']);
    expect(problems).toEqual([]);
  });
  it('names each entry that has no reason, including the old string form', () => {
    const { problems } = parseAllowlist([{ path: 'src/a.ts' }, { path: 'src/b.ts', reason: ' ' }, 'src/c.ts']);
    expect(problems).toEqual([
      'src/a.ts: missing "reason"',
      'src/b.ts: missing "reason"',
      'src/c.ts: missing "reason"',
    ]);
  });
  it('reports an entry that has no path', () => {
    expect(parseAllowlist([{ reason: 'Placeholder.' }]).problems).toEqual(['entry 0: missing "path"']);
  });
});
