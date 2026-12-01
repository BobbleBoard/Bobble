/**
 * THE SANDBOX COMPUTER'S SETUP, AS A PERSON MEETS IT (2026-11-30). Headless, mock pi.
 *
 * The user (2026-11-28): "real sandbox, VM that everything runs in by default …
 * really smooth setup where they say 'allocate <slider> storage, <slider> memory,
 * OS <dropdown win/linux>, w/ reccomended already put, and then a download button".
 *
 *   1  the folder chip's menu offers "Set up a sandbox computer…"
 *   2  the sheet: System (Linux; Windows listed, not choosable, with why), three
 *      sliders at this Mac's recommended values, what will happen, Download
 *   3  Settings › Sandbox, not set up: what it is and Set up…
 *   With INSTALLED=<a set-up VM folder> it is copied in as ~/Bobble/Sandbox:
 *   4  the panel: on, asleep, sizes, storage used, Remove…
 *   5  the chip wears the sandbox computer's icon; its menu row says it is asleep
 *
 *   OUT=<dir> [INSTALLED=<dir>] node apps/desktop/tests/e2e/sandbox-vm-look.mjs
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { launchApp, probeHome } from './harness.mjs';

const OUT = process.env.OUT ?? path.join(tmpdir(), 'sandbox-vm-look');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const home = probeHome('sandbox-vm');
const installed = process.env.INSTALLED;
if (installed !== undefined) {
  const dest = path.join(home, 'Bobble', 'Sandbox');
  mkdirSync(path.dirname(dest), { recursive: true });
  // A clone on APFS (copy-on-write): the disk is not duplicated.
  // An APFS clone: the disk stays sparse (a plain copy writes every byte).
  execFileSync('cp', ['-c', '-R', installed, dest]);
  const rec = JSON.parse(readFileSync(path.join(dest, 'sandbox.json'), 'utf8'));
  writeFileSync(path.join(dest, 'sandbox.json'), JSON.stringify({ ...rec, setUp: true }));
}

const { page, check, finish } = await launchApp('sandbox-vm', {
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
});
const shot = (name) => page.screenshot({ path: path.join(OUT, `${name}.png`) });

try {
  await page.waitForSelector('[data-testid="composer-input"]', { timeout: 30_000 });
  await sleep(800);

  if (installed === undefined) {
    // ── 1: the chip offers it ──
    await page.click('[data-testid="composer-folders"]');
    await sleep(400);
    await shot('1-chip-menu');
    check(
      (await page.$('[data-testid="composer-folders-vm-setup"]')) !== null,
      'the folder menu offers "Set up a sandbox computer…"',
    );
    await page.click('[data-testid="composer-folders-vm-setup"]');
    await page.waitForSelector('[data-testid="sandbox-form"]', { timeout: 10_000 });
    await sleep(500);
    await shot('2-sheet');

    // ── 2: the sheet ──
    const sheet = await page.evaluate(() => {
      const val = (id) =>
        document.querySelector(`[data-testid="${id}"]`)?.getAttribute('aria-valuenow') ??
        document.querySelector(`[data-testid="${id}"]`)?.value;
      return {
        system: document.querySelector('[data-testid="sandbox-system"]')?.textContent?.trim(),
        disk: val('sandbox-disk'),
        memory: val('sandbox-memory'),
        cpus: val('sandbox-cpus'),
        summary: document.querySelector('[data-testid="sandbox-summary"]')?.textContent?.trim(),
        download: document.querySelector('[data-testid="sandbox-download"]')?.textContent?.trim(),
        enabled: !document.querySelector('[data-testid="sandbox-download"]')?.disabled,
      };
    });
    const info = await page.evaluate(() => window.__pi_vm().getState().info);
    check(sheet.system === 'Linux (Debian 13)', `the system is Linux (${sheet.system})`);
    check(
      Number(sheet.memory) === info.recommended.memoryMiB &&
        Number(sheet.cpus) === info.recommended.cpus &&
        Number(sheet.disk) === info.recommended.diskGiB,
      `the sliders start at the recommendation (${sheet.memory} MiB, ${sheet.cpus} cpus, ${sheet.disk} GB)`,
    );
    check(/about 220 MB/.test(sheet.summary ?? ''), `it says what it downloads (${sheet.summary})`);
    check(sheet.download === 'Download' && sheet.enabled, 'Download is there and ready');
    await page.click('[data-testid="sandbox-system"]');
    await sleep(400);
    await shot('3-system-menu');
    const win = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="sandbox-system-windows"]');
      return {
        there: el !== null,
        disabled: el?.getAttribute('aria-disabled') === 'true' || el?.hasAttribute('data-disabled'),
        text: el?.textContent?.trim(),
      };
    });
    check(
      win.there && win.disabled && /Linux and macOS only/.test(win.text ?? ''),
      `Windows is listed, not choosable, with why (${win.text})`,
    );
    await page.keyboard.press('Escape');
    await sleep(200);
    // Drag memory one step: the hint stops saying "Recommended".
    await page.focus('[data-testid="sandbox-memory"]');
    await page.keyboard.press('ArrowRight');
    await sleep(200);
    const after = await page.evaluate(
      () => document.querySelector('[data-testid="sandbox-sliders"]')?.textContent ?? '',
    );
    check(/Recommended: \d+ GB/.test(after), 'moved off the recommendation, it says what it was');
    await shot('4-sheet-moved');
    await page.click('[data-testid="sandbox-cancel"]');
    await sleep(300);

    // ── 3: the panel, not set up ──
    await page.evaluate(() => window.__app_nav().getState().navigate('settings:sandbox'));
    await page.waitForSelector('[data-testid="sandbox-panel-setup"]', { timeout: 10_000 });
    await sleep(400);
    await shot('5-panel-absent');
    check(true, 'Settings › Sandbox offers Set up…');
  } else {
    // ── 4: the panel, set up ──
    await page.evaluate(() => window.__app_nav().getState().navigate('settings:sandbox'));
    await page.waitForSelector('[data-testid="sandbox-panel"]', { timeout: 10_000 });
    await sleep(600);
    await shot('6-panel-installed');
    const panel = await page.evaluate(() => ({
      line: document.querySelector('[data-testid="sandbox-panel-line"]')?.textContent?.trim(),
      on: document
        .querySelector('[data-testid="sandbox-panel-enabled"]')
        ?.getAttribute('aria-checked'),
      disk: document.querySelector('[data-testid="sandbox-panel-disk"]')?.textContent?.trim(),
    }));
    check(/Asleep/.test(panel.line ?? '') && panel.on === 'true', `on and asleep (${panel.line})`);
    check(
      /GB used of \d+ GB/.test(panel.disk ?? ''),
      `it says what its disk really takes (${panel.disk})`,
    );
    await page.keyboard.press('Escape');
    await sleep(400);
    // ── 5: the chip ──
    const chip = await page.evaluate(() =>
      document.querySelector('[data-testid="composer-folders"]')?.getAttribute('data-vm'),
    );
    check(chip === 'true', 'the chip wears the sandbox computer');
    await page.click('[data-testid="composer-folders"]');
    await sleep(400);
    await shot('7-chip-installed');
    const row = await page.evaluate(
      () =>
        document.querySelector('[data-testid="composer-folders-vm"]')?.textContent?.trim() ?? '',
    );
    check(/Sandbox computer.*Asleep/.test(row), `its menu row says asleep (${row})`);
    await page.keyboard.press('Escape');
    await sleep(300);
    // ── 6: the sheet says Ready, and stays when focus goes to the composer
    // (the live run of 2026-11-30: it vanished as the chat restarted onto the VM).
    await page.evaluate(() => window.__pi_vm().getState().openSheet());
    await page.waitForSelector('[data-testid="sandbox-ready"]', { timeout: 5000 });
    await page.evaluate(() => document.querySelector('[data-testid="composer-input"]')?.focus());
    await sleep(600);
    check(
      (await page.$('[data-testid="sandbox-ready"]')) !== null,
      'the sheet stays on Ready when focus moves to the composer',
    );
    await shot('8-ready');
  }
} catch (e) {
  check(false, `ran to the end — ${String(e).slice(0, 300)}`);
}
await finish();
