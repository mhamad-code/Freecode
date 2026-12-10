import { describe, expect, it } from 'vitest';
import {
  buildIndex,
  findSymbols,
  importersOf,
  removeFromIndex,
  updateIndex,
} from '../projectIndex';

const files = {
  'src/a.ts': [
    "import { helper } from './b';",
    'export function alpha() {',
    '  return helper();',
    '}',
    'interface Local { id: string }',
  ].join('\n'),
  'src/b.ts': ['export const helper = () => 1;', 'export class Beta {}'].join('\n'),
  'README.md': '# alpha',
};

describe('project index', () => {
  it('indexes declarations with their line numbers', () => {
    const index = buildIndex(files);
    expect(index.files['src/a.ts'].symbols).toEqual([
      { name: 'alpha', kind: 'function', line: 2 },
      { name: 'Local', kind: 'interface', line: 5 },
    ]);
    expect(index.files['src/b.ts'].symbols.map((s) => s.name)).toEqual(['helper', 'Beta']);
  });

  it('records imports', () => {
    const index = buildIndex(files);
    expect(index.files['src/a.ts'].imports).toEqual(['./b']);
  });

  it('ranks exact, prefix and substring matches', () => {
    const hits = findSymbols(buildIndex(files), 'alpha');
    expect(hits[0]).toEqual({ path: 'src/a.ts', name: 'alpha', kind: 'function', line: 2 });
  });

  it('updates and removes a single file without rebuilding the rest', () => {
    const first = buildIndex(files);
    const updated = updateIndex(first, 'src/b.ts', 'export const gamma = 2;');
    expect(updated.files['src/b.ts'].symbols).toEqual([{ name: 'gamma', kind: 'const', line: 1 }]);
    expect(updated.files['src/a.ts']).toBe(first.files['src/a.ts']);
    expect(removeFromIndex(updated, 'src/b.ts').files['src/b.ts']).toBeUndefined();
  });

  it('finds the files that import a module', () => {
    expect(importersOf(buildIndex(files), 'src/b.ts')).toEqual(['src/a.ts']);
  });

  it('returns nothing for an empty query', () => {
    expect(findSymbols(buildIndex(files), '  ')).toEqual([]);
  });
});
