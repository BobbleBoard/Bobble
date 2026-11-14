/**
 * WHAT THE APP ITSELF HOLDS IN MEMORY, PART BY PART. The user (2026-11-08): "let's audit
 * how much memory our app uses when any components of it are active … would it be
 * possible to go for tauri". No model (PI_E2E_NO_SERVER), hidden window: every process
 * in the app's tree, by role, with macOS's own phys_footprint, at each stage —
 * the chat alone, a Word document open in the canvas (the office viewer), a deck too,
 * and the built-in browser on a page.
 *
 *   OUT=<dir> DOCX=<file> PPTX=<file> PAGE=<html file> node tests/e2e/memory-audit.mjs
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, probeHome } from './harness.mjs';

const OUT = process.env.OUT ?? '/tmp/memory-audit';
mkdirSync(OUT, { recursive: true });
const home = probeHome('memory-audit');
const work = path.join(home, 'Bobble', 'audit');
mkdirSync(work, { recursive: true });
const docx = path.join(work, 'report.docx');
const pptx = path.join(work, 'deck.pptx');
copyFileSync(process.env.DOCX, docx);
copyFileSync(process.env.PPTX, pptx);

const { app, page, finish } = await launchApp('memory-audit', {
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The footprint macOS charges a process, in MB (phys_footprint). */
function footprintMb(pid) {
  try {
    const out = execFileSync('/usr/bin/footprint', ['-p', String(pid)], {
      timeout: 15000,
    }).toString();
    const m = out.match(/phys_footprint:\s*([\d.]+)\s*([KMG])/i);
    if (m === null) return null;
    return Math.round(Number(m[1]) * { K: 1 / 1024, M: 1, G: 1024 }[m[2].toUpperCase()]);
  } catch {
    return null;
  }
}
function children(pid) {
  try {
    return execFileSync('/usr/bin/pgrep', ['-P', String(pid)])
      .toString()
      .trim()
      .split('\n')
      .filter(Boolean)
      .map(Number);
  } catch {
    return [];
  }
}
function role(pid) {
  const cmd = execFileSync('/bin/ps', ['-o', 'command=', '-p', String(pid)]).toString();
  const t = cmd.match(/--type=([a-z-]+)/)?.[1];
  const sub = cmd.match(/--utility-sub-type=([\w.]+)/)?.[1];
  if (t === 'utility') return `utility ${sub?.split('.').slice(-1)[0] ?? ''}`.trim();
  if (t !== undefined) return t;
  if (/Electron\.app\/Contents\/MacOS\/Electron/.test(cmd)) return 'main';
  return path.basename(cmd.split(' ')[0]);
}
function measure(stage) {
  const root = app.process().pid;
  const rows = [];
  const walk = (pid) => {
    rows.push({ pid, role: role(pid), mb: footprintMb(pid) });
    for (const c of children(pid)) walk(c);
  };
  walk(root);
  const total = rows.reduce((n, r) => n + (r.mb ?? 0), 0);
  console.log(`\n== ${stage}: ${total} MB in ${rows.length} processes`);
  for (const r of rows) console.log(`   ${String(r.mb).padStart(5)} MB  ${r.role}`);
  return { stage, total, rows };
}

const stages = [];
try {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForFunction(() => typeof window.__pi_store === 'function', { timeout: 30_000 });
  await page.evaluate(() => {
    window.__pi_store().setState({
      messages: [
        { kind: 'user', id: 'u1', timestamp: 1, text: 'Hello', images: [] },
        { kind: 'assistant', id: 'a1', timestamp: 2, blocks: [{ type: 'text', text: 'Hi.' }] },
      ],
    });
  });
  await sleep(6000);
  stages.push(measure('chat, idle'));

  // A Word document in the canvas: the office viewer's own view.
  const present = async (file, note) => {
    await page.evaluate(
      ({ file, note }) => {
        const pi = window.__pi_store().getState();
        window
          .__present_store?.()
          .getState()
          .add({
            path: file,
            note,
            chat: pi.session?.sessionFile ?? '',
            afterMessageId: pi.messages.at(-1)?.id,
          });
      },
      { file, note },
    );
    await sleep(1200);
    const cards = await page.$$('.pd-present-card');
    const card = cards.at(-1);
    const body = await card?.$('.pd-present-card-body, .pd-present-card-main');
    await (body ?? card)?.click({ position: { x: 40, y: 20 } }).catch(() => undefined);
    await sleep(9000);
  };
  await present(docx, 'Report');
  stages.push(measure('+ a Word document open (office viewer)'));
  await present(pptx, 'Deck');
  stages.push(measure('+ a deck open too'));
  // The Word document is hidden behind the deck: after BOBBLE_OFFICE_SLEEP_MS it sleeps.
  if (process.env.BOBBLE_OFFICE_SLEEP_MS !== undefined) {
    await sleep(Number(process.env.BOBBLE_OFFICE_SLEEP_MS) + 6000);
    stages.push(measure('the hidden document asleep'));
    const docTab = await page.evaluate(() => {
      const c = window.__pi_canvas?.();
      const t = c
        ?.getState()
        .tabs.find((x) => /report/i.test(`${x.title} ${x.path ?? ''} ${x.key ?? ''}`));
      if (t !== undefined) c.focusTab(t.id);
      return t?.id ?? null;
    });
    await sleep(9000);
    stages.push(measure(`the document shown again (tab ${docTab})`));
    // The editor is a native view above the page: a page screenshot cannot see it.
    const shot = await page.evaluate(
      (tabId) => window.piDesktop.invoke('office:capture', { tabId }),
      docTab,
    );
    const b64 = shot?.dataUrl?.split(',')[1];
    if (b64) writeFileSync(path.join(OUT, 'document-woken.png'), Buffer.from(b64, 'base64'));
    console.log(
      `woken capture: ${b64 ? `${Math.round((b64.length * 0.75) / 1024)} KB` : `none (${shot?.error ?? '?'})`}`,
    );
  }

  // The built-in browser on a page.
  await page.evaluate(
    (url) => window.__pi_canvas?.().openTab({ kind: 'browser', title: 'Page', url }),
    `file://${process.env.PAGE}`,
  );
  await sleep(8000);
  stages.push(measure('+ the built-in browser tab'));
  writeFileSync(path.join(OUT, 'memory-audit.json'), JSON.stringify(stages, null, 1));
  await page.screenshot({ path: path.join(OUT, 'last-stage.png') });
} finally {
  await finish();
}
