/**
 * A FENCE WITH NO LANGUAGE (the user, 2026-10-25: "there's no header on the
 * coding block here for the language, it should indicate godotscript").
 *
 * A chat whose reply holds the user's own project.godot in a bare ``` fence,
 * and a GDScript one, opened in the real app; checks each block's header names
 * its language, and shoots the reply. Hidden window, no model.
 *
 *   TAG=before|after node tests/e2e/fence-language-look.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const OUT = path.join(
  process.env.OUT ?? path.join(REPO_ROOT, 'deliverables', 'fence-language-2026-10-25'),
  process.env.TAG ?? 'after',
);
mkdirSync(OUT, { recursive: true });
const home = probeHome('fence-language-look');
const dir = path.join(home, '.pi', 'agent', 'sessions', 'proj');
mkdirSync(dir, { recursive: true });
const FENCE = '```';
const reply = [
  'project.godot (Godot 4):',
  '',
  FENCE,
  'config_version=5',
  '',
  '[application]',
  'config/name="Sample Godot Demo"',
  'run/main_scene="res://scenes/main.tscn"',
  'config/features=PackedStringArray("4.2", "Forward Compatibility")',
  '',
  '[display]',
  'window/size/viewport_width=1024',
  'window/size/viewport_height=768',
  FENCE,
  '',
  'And the script it runs:',
  '',
  FENCE,
  'extends Node2D',
  '',
  'func _ready() -> void:',
  '\tprint("ready")',
  FENCE,
].join('\n');
const l = (o) => JSON.stringify(o);
writeFileSync(
  path.join(dir, 'fence.jsonl'),
  [
    l({ type: 'session', version: 3, id: 'sess-fence', timestamp: 't', cwd: '/tmp' }),
    l({
      type: 'message',
      id: 'u1',
      parentId: null,
      timestamp: 't',
      message: { role: 'user', content: 'show me the project file', timestamp: 1 },
    }),
    l({
      type: 'message',
      id: 'a1',
      parentId: 'u1',
      timestamp: 't',
      message: { role: 'assistant', content: [{ type: 'text', text: reply }], timestamp: 2 },
    }),
  ].join('\n'),
);

const { page, check, finish } = await launchApp('fence-language-look', {
  env: { HOME: home },
  colorScheme: 'dark',
});
try {
  await page.evaluate(() => window.__pi_theme?.().setMode('dark'));
  await page.click('text=show me the project file');
  await page.waitForSelector('.pd-code-block', { timeout: 15_000 });
  await page.waitForTimeout(800);
  const heads = await page.$$eval('.pd-code-block', (els) =>
    els.map((e) => ({
      lang: e.querySelector('.pd-code-block-lang')?.textContent ?? '',
      data: e.getAttribute('data-language'),
    })),
  );
  console.log(JSON.stringify(heads));
  check(
    heads[0]?.lang === 'godot',
    `the project.godot block is named: ${JSON.stringify(heads[0])}`,
  );
  check(heads[1]?.lang === 'gdscript', `the script block is named: ${JSON.stringify(heads[1])}`);
  const first = await page.$('.pd-code-block');
  await first?.screenshot({ path: path.join(OUT, 'project-godot-block.png') });
  await page.screenshot({ path: path.join(OUT, 'reply.png') });
} finally {
  await finish();
}
