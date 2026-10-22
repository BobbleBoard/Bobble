/**
 * GODOT AS A COMMAND, IN THE REAL APP (the user, 2026-10-22: "a godot command
 * that runs headless, nothing inside the editor").
 *
 * Real app, pi, harness, shell and shims; only the model is scripted
 * (_mock-openai). It types the lines a model would: make a project, build its
 * scene from a .gd file written in the same line, read the scene, check it,
 * run it, look a class up, render a picture. Each result is checked against
 * what Godot really did, each row photographed, and the picture looked at.
 *
 * `godot shot` opens a real Godot off-screen, and Godot's macOS app takes focus
 * for ~0.2-0.3 s whenever its window opens (MEASURED 2026-10-22; godot.ts
 * godotShot). So that step runs only with GODOT_SHOT=1: an ordinary probe run
 * must never touch the person's focus, and harness.mjs's focus guard would
 * rightly fail it.
 *
 *   OUT=… node tests/e2e/godot-cli-probe.mjs
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { startMockOpenAI, writeModelsJson } from './_mock-openai.mjs';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const OUT = path.resolve(
  process.env.OUT ?? path.join(REPO_ROOT, 'deliverables', 'godot-2026-10-22', 'probe'),
);
mkdirSync(OUT, { recursive: true });
const MODEL = 'mock-4b';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const locked = (() => {
  try {
    return execFileSync('ioreg', ['-n', 'Root', '-d1', '-a'], { encoding: 'utf8' }).includes(
      'CGSSessionScreenIsLocked',
    );
  } catch {
    return false;
  }
})();

const BUILD = [
  'var root := Node2D.new()',
  'root.name = "Main"',
  'var bg := ColorRect.new()',
  'bg.name = "Court"',
  'bg.color = Color(0.08, 0.09, 0.16)',
  'bg.size = Vector2(1280, 720)',
  'root.add_child(bg)',
  'bg.owner = root',
  'var paddle := ColorRect.new()',
  'paddle.name = "Paddle"',
  'paddle.color = Color(0.25, 0.32, 0.96)',
  'paddle.size = Vector2(24, 140)',
  'paddle.position = Vector2(60, 290)',
  'root.add_child(paddle)',
  'paddle.owner = root',
  'var ball := ColorRect.new()',
  'ball.name = "Ball"',
  'ball.color = Color.WHITE',
  'ball.size = Vector2(24, 24)',
  'ball.position = Vector2(628, 348)',
  'root.add_child(ball)',
  'ball.owner = root',
  'var packed := PackedScene.new()',
  'packed.pack(root)',
  'print("saved ", ResourceSaver.save(packed, "res://main.tscn"))',
  'root.free()',
].join('\n');

const STEPS = [
  {
    slug: 'new',
    command: 'godot new pong',
    result: /^Made pong in .*pong: project\.godot and main\.tscn/,
  },
  {
    slug: 'script-from-file',
    command: `cat > build.gd <<'EOF'\n${BUILD}\nEOF\ngodot script --project pong --file build.gd`,
    result: /saved 0/,
  },
  {
    slug: 'scene',
    command: 'godot scene --project pong',
    result: /Paddle \(ColorRect\) position=\(60(\.0)?, 290(\.0)?\)/,
  },
  {
    slug: 'check',
    command: 'godot check --project pong',
    result: /CHECKED 0 scripts, 1 scenes, 0 resources/,
  },
  { slug: 'run', command: 'godot run --project pong --frames 30', result: /it printed nothing/ },
  {
    slug: 'api',
    command: 'godot api CharacterBody2D --member move',
    result: /method move_and_slide\(\) -> bool/,
  },
  ...(process.env.GODOT_SHOT === '1'
    ? [
        {
          slug: 'shot',
          command: 'godot shot --project pong --out pong.png --width 640 --height 360',
          result: /^Saved .*pong\.png/,
        },
      ]
    : []),
];

const toolResultsSinceUser = (messages) => {
  let n = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === 'user') break;
    if (messages[i].role === 'tool') n++;
  }
  return n;
};
const mock = await startMockOpenAI({
  model: MODEL,
  rules: [
    {
      name: 'step',
      match: { stream: true, hasTools: true, when: (ctx) => /GODOT-PROBE/.test(ctx.lastUser) },
      reply: (ctx) => {
        const step = STEPS[toolResultsSinceUser(ctx.messages)];
        if (step === undefined)
          return { content: 'Done: pong is built, runs clean, and pong.png shows it.' };
        return {
          content: '\n\n',
          toolCalls: [{ name: 'bash', arguments: { command: step.command } }],
        };
      },
    },
  ],
  defaultReply: { content: 'OK.' },
});

const home = probeHome('godot-cli');
writeModelsJson(home, { provider: 'mock', baseUrl: mock.baseUrl, model: MODEL, name: 'Mock 4B' });
const { page, check, finish } = await launchApp('godot-cli', {
  env: { HOME: home, PI_BIN: undefined, PI_E2E_NO_SERVER: '1' },
  timeout: 60_000,
});

const report = { locked, steps: [] };
try {
  await page.waitForFunction(() => typeof window.__pi_store === 'function', { timeout: 30_000 });
  await page.setViewportSize({ width: 1440, height: 900 });
  const started = await page.evaluate(() => window.piDesktop.invoke('pi:start', {}));
  check(started.pid > 0, 'pi did not start');
  await page.evaluate(
    (m) => window.piDesktop.invoke('pi:set-model', { provider: 'mock', modelId: m }),
    MODEL,
  );
  await page.waitForFunction((m) => window.__pi_store().getState().agent.model?.id === m, MODEL, {
    timeout: 20_000,
  });
  await page.click('[data-testid="composer-input"]');
  await page.keyboard.insertText('GODOT-PROBE: make a little pong in Godot and show me');
  await page.keyboard.press('Enter');

  let root = null;
  for (let i = 0; i < STEPS.length; i++) {
    await page.waitForFunction(
      (n) =>
        window
          .__pi_store()
          .getState()
          .messages.filter((m) => m.kind === 'toolResult').length >= n,
      i + 1,
      { timeout: 180_000 },
    );
    const results = await page.evaluate(() =>
      window
        .__pi_store()
        .getState()
        .messages.filter((m) => m.kind === 'toolResult')
        .map((m) => ({ isError: m.isError === true, text: m.text ?? '' })),
    );
    const r = results.at(-1);
    const ok = r !== undefined && !r.isError && STEPS[i].result.test(r.text);
    if (i === 0) root = r?.text.match(/^Made pong in (.*)\/pong:/)?.[1] ?? null;
    report.steps.push({
      step: STEPS[i].slug,
      ok,
      isError: r?.isError,
      text: r?.text.slice(0, 500),
    });
    console.log(
      `${i + 1} ${STEPS[i].slug.padEnd(18)} ${ok ? 'ok' : 'FAILED'}  ${(r?.text ?? '').split('\n')[0].slice(0, 110)}`,
    );
    check(ok, `${STEPS[i].slug}: ${JSON.stringify(r?.text.slice(0, 300))}`);
  }
  await sleep(1500);
  await page
    .click('.pd-chain-summary[aria-expanded="false"]', { timeout: 1500 })
    .then(() => sleep(500))
    .catch(() => undefined);
  writeFileSync(path.join(OUT, 'thread.png'), await page.screenshot());
  const rows = await page.evaluate(() =>
    [...document.querySelectorAll('.pd-chain-step:not(.pd-chain-step--prefill)')]
      .map((el) => `${el.getAttribute('data-kind')}: ${(el.textContent ?? '').trim().slice(0, 80)}`)
      .filter((t) => !t.startsWith('thinking')),
  );
  report.rows = rows;
  console.log('rows:\n  ' + rows.join('\n  '));
  check(!rows.some((r) => r.startsWith('bash:')), 'a godot line was shown as a terminal row');
  if (process.env.GODOT_SHOT === '1') {
    const picture = root === null ? null : path.join(root, 'pong.png');
    report.picture = picture;
    check(picture !== null && existsSync(picture), `no picture at ${picture}`);
    if (picture !== null && existsSync(picture)) {
      execFileSync('cp', [picture, path.join(OUT, 'pong.png')]);
    }
  }
  console.log(
    `screen ${locked ? 'LOCKED: the focus guard could not see focus changes' : 'unlocked: the focus guard watched'}`,
  );
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
} finally {
  writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 1));
  await mock.close?.();
  await finish();
}
