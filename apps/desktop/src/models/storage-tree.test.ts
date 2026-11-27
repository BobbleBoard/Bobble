import { describe, expect, it } from 'vitest';
import type { StorageNode } from '../../electron/storage/storage-contract';
import { breadcrumb, foldSamePath } from './StorageView';

const LIB = '/Users/user/Bobble/Models';
const n = (name: string, path: string, kind: StorageNode['kind'], children?: StorageNode[]) =>
  ({ name, path, bytes: 1, kind, ...(children ? { children } : {}) }) as StorageNode;

describe('the power tree', () => {
  // Main lists the chat models as Models › LLM › "GGUF", where "GGUF" IS the LLM folder.
  const llm = n('LLM', `${LIB}/LLM`, 'modality', [
    n('GGUF', `${LIB}/LLM`, 'shelf', [n('sensenova', `${LIB}/LLM/sensenova`, 'model')]),
    n('MLX', `${LIB}/LLM/MLX`, 'shelf', [n('qwen', `${LIB}/LLM/MLX/qwen`, 'model')]),
  ]);

  it('shows a folder once: a child at its parent path is the parent', () => {
    const [folded] = foldSamePath([llm]);
    expect(folded?.children?.map((c) => c.name)).toEqual(['sensenova', 'MLX']);
    expect(folded?.children?.[1]?.children?.map((c) => c.name)).toEqual(['qwen']);
  });

  it('names the folder a model is really in', () => {
    const names = new Map<string, string>();
    const walk = (x: StorageNode) => {
      names.set(x.path, x.name);
      for (const c of x.children ?? []) walk(c);
    };
    for (const r of foldSamePath([llm])) walk(r);
    expect(
      breadcrumb(`${LIB}/LLM/sensenova`, { library: LIB, support: '/x' }, names).join(' › '),
    ).toBe('Models › LLM › sensenova');
  });

  it('leaves every other tree as it was', () => {
    const image = n('Image', `${LIB}/Image`, 'modality', [
      n('Generation', `${LIB}/Image/Generation`, 'shelf', [
        n('flux', `${LIB}/Image/Generation/flux`, 'model'),
      ]),
    ]);
    expect(foldSamePath([image])).toEqual([image]);
  });
});
