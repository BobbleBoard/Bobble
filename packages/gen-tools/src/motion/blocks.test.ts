import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { describeBlock, loadBlocks, prepareBlockProject, searchBlocks } from './blocks.js';

function registry(): { reg: string; vendor: string } {
  const root = mkdtempSync(path.join(tmpdir(), 'motion-blocks-'));
  const reg = path.join(root, 'registry');
  const mk = (name: string, item: object, html: string) => {
    const d = path.join(reg, 'blocks', name);
    mkdirSync(d, { recursive: true });
    writeFileSync(path.join(d, 'registry-item.json'), JSON.stringify(item));
    writeFileSync(path.join(d, `${name}.html`), html);
  };
  mk(
    'weight-wave',
    {
      type: 'hyperframes:block',
      title: 'Weight Wave',
      description: 'A crest of thickness travels along a headline.',
      tags: ['typography', 'title', 'kinetic-type'],
      dimensions: { width: 1920, height: 1080 },
      duration: 6,
      variables: [
        { id: 'text', type: 'string', default: 'PRESSURE' },
        { id: 'sweepSpeed', type: 'number', default: 0.5 },
      ],
      files: [
        {
          path: 'weight-wave.html',
          target: 'compositions/weight-wave.html',
          type: 'hyperframes:composition',
        },
        {
          path: 'assets/fonts/Wave.woff2',
          target: 'compositions/assets/fonts/Wave.woff2',
          type: 'hyperframes:asset',
        },
      ],
    },
    `<script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script><div data-composition-variables='[{"id":"text","type":"string","default":"PRESSURE"},{"id":"sweepSpeed","type":"number","default":0.5}]'>wave</div>`,
  );
  mkdirSync(path.join(reg, 'blocks', 'weight-wave', 'assets', 'fonts'), { recursive: true });
  writeFileSync(path.join(reg, 'blocks', 'weight-wave', 'assets', 'fonts', 'Wave.woff2'), 'font');
  mk(
    'bar-chart-race',
    {
      type: 'hyperframes:block',
      title: 'Bar Chart Race',
      description: 'Bars race to the top.',
      tags: ['chart', 'data'],
      dimensions: { width: 1920, height: 1080 },
      duration: 10,
      files: [
        {
          path: 'bar-chart-race.html',
          target: 'compositions/bar-chart-race.html',
          type: 'hyperframes:composition',
        },
      ],
    },
    '<div>race</div>',
  );
  const vendor = path.join(root, 'node_modules');
  mkdirSync(path.join(vendor, 'gsap', 'dist'), { recursive: true });
  writeFileSync(path.join(vendor, 'gsap', 'dist', 'gsap.min.js'), '/* gsap */');
  return { reg, vendor };
}

describe('the registry, for a small model', () => {
  it('finds blocks by what they are, settable ones first', () => {
    const { reg } = registry();
    const blocks = loadBlocks(reg);
    expect(blocks.map((b) => b.name)).toEqual(['bar-chart-race', 'weight-wave']);
    expect(searchBlocks(blocks, 'kinetic title')[0]?.name).toBe('weight-wave');
    expect(searchBlocks(blocks, 'chart')[0]?.name).toBe('bar-chart-race');
    expect(searchBlocks(blocks, '')[0]?.name).toBe('weight-wave');
    expect(describeBlock(blocks[1] as never)).toContain('set: text (string, default "PRESSURE")');
  });

  it('sets a block up as a project: files, local GSAP, the root with its values', () => {
    const { reg, vendor } = registry();
    const block = loadBlocks(reg).find((b) => b.name === 'weight-wave');
    const dir = mkdtempSync(path.join(tmpdir(), 'motion-project-'));
    const p = prepareBlockProject({
      block: block as never,
      values: { text: 'TIDEWELL', sweepSpeed: '0.8', colour: 'teal' },
      dir,
      vendorDir: vendor,
    });
    // A whole-document block IS the project's page — where `snapshot` looks.
    expect(p.composition).toBe('index.html');
    expect(p.entry).toBe('index.html');
    expect(p.unknownVariables).toEqual(['colour']);
    const page = readFileSync(path.join(dir, 'index.html'), 'utf8');
    expect(page).toContain('assets/vendor/gsap@3.14.2/dist/gsap.min.js');
    expect(existsSync(path.join(dir, 'assets/vendor/gsap@3.14.2/dist/gsap.min.js'))).toBe(true);
    // Its files moved up with it, relative layout kept.
    expect(existsSync(path.join(dir, 'assets/fonts/Wave.woff2'))).toBe(true);
    expect(existsSync(path.join(dir, 'compositions'))).toBe(false);
    // The values are the page's own defaults now, so every command sees them.
    expect(page).toContain('"default":"TIDEWELL"');
    expect(page).toContain('"default":0.8');
    expect(p.variables).toEqual({ text: 'TIDEWELL', sweepSpeed: 0.8 });
  });
});
