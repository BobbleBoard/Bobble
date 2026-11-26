import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { describeRuntime, runtimeFindings } from './tools.js';

/* HyperFrames `check --json` on the 9-second ad's first page (2026-11-26): a script that
   threw before its timeline registered, and 37 tweens left without a target. */
const broken = readFileSync(
  path.join(import.meta.dirname, '__fixtures__', 'check-runtime-error.json'),
  'utf8',
);

describe("the page's script, run in the renderer", () => {
  it('names the error first, groups the repeats, and says what it does to the frames', () => {
    const findings = runtimeFindings(`[hyperframes] check: overlap 8/8\n${broken}`);
    expect(findings).not.toBeNull();
    const said = describeRuntime(findings ?? []);
    expect(said?.errors).toBe(1);
    const lines = said?.text.split('\n') ?? [];
    expect(lines[1]).toBe("- error: Cannot read properties of null (reading 'getTotalLength')");
    expect(lines[2]).toBe('- warning ×37: GSAP target null not found. https://gsap.com (line 42)');
    expect(said?.text).toContain('frames come out blank or still');
  });

  it('says nothing for a page that runs clean', () => {
    expect(
      describeRuntime(runtimeFindings('{"ok":true,"runtime":{"ok":true,"findings":[]}}') ?? []),
    ).toBeNull();
  });

  it('leaves out warnings that are not breakage', () => {
    expect(
      describeRuntime([{ severity: 'warning', message: 'Font Inter loaded from the bundle' }]),
    ).toBeNull();
  });

  it('reads nothing into output that is not JSON', () => {
    expect(runtimeFindings('Render blocked by 1 correctness warning')).toBeNull();
  });
});
