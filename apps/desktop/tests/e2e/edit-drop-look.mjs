/**
 * EDITING A MESSAGE, AND WHERE A DROPPED FILE LANDS (D33, the user 2026-11-26: "the
 * 'edit' button should have a blue save button, taller and larger, and there should
 * be a sub drag and drop area there allowing drag and drop into specifically that
 * box if desired, additionally add sub drag and drop areas (highlighted the same
 * way, but border specifically the chat area for the chat inputs now, the edited
 * message box for drops in there, pastes, files and such appear all the same as the
 * regular composer in there by the way, and then drag and drops into other sessions
 * on the left sidebar highlight them and put them in their respective composers").
 *
 * Two chats on disk (no model; the mock pi). "Write the release notes" is opened
 * and its message is edited. Files are dragged in as the OS would (a DataTransfer
 * with Files, dispatched at a point) and dropped. Read and shot:
 *   1-edit         — the edit box: Save blue and a size up;
 *   2-over-edit    — a file held over the box: the glow round the box only;
 *   3-over-chat    — held over the thread: the glow round the chat area;
 *   4-over-row     — held over the other chat in the sidebar: the glow round its row;
 *   5-dropped      — dropped on the box (a card in the edit, the composer's own),
 *                    on the thread (a card in the composer), on the other chat's
 *                    row (its draft has the file, nothing opened);
 *   6-paste        — a large paste into the edit: the composer's paste card.
 * Light, plus 2 in dark. Hidden window.
 *
 *   TAG=before|after OUT=… node tests/e2e/edit-drop-look.mjs
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const TAG = process.env.TAG ?? 'after';
const OUT = path.join(
  process.env.OUT ?? path.join(REPO_ROOT, 'deliverables', 'session-2026-11-25', 'd33-edit-drop'),
  TAG,
);
mkdirSync(OUT, { recursive: true });
const AFTER = TAG === 'after';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Not ending in a six-letter word: that reads as a throwaway home and is deleted.
// A clean home each run: a run's chats, drafts and chat folders would change the next one's sidebar.
rmSync(probeHome('editdropzones', { stable: true }), { recursive: true, force: true });
const home = probeHome('editdropzones', { stable: true });
const sessions = path.join(home, '.pi', 'agent', 'sessions', 'proj');
rmSync(sessions, { recursive: true, force: true });
mkdirSync(sessions, { recursive: true });
const row = (o) => JSON.stringify(o);
const chat = (id, ask, answer, t) =>
  [
    row({ type: 'session', version: 3, id, timestamp: 't', cwd: home }),
    row({
      type: 'message',
      id: `${id}-u`,
      parentId: null,
      timestamp: 't',
      message: { role: 'user', content: ask, timestamp: t },
    }),
    row({
      type: 'message',
      id: `${id}-a`,
      parentId: `${id}-u`,
      timestamp: 't',
      message: {
        role: 'assistant',
        content: [{ type: 'text', text: answer }],
        stopReason: 'stop',
        timestamp: t + 1,
      },
    }),
  ].join('\n');
const notesFile = path.join(sessions, 'release-notes.jsonl');
const tripFile = path.join(sessions, 'plan-the-trip.jsonl');
writeFileSync(notesFile, chat('release-notes', 'Write the release notes', 'Here they are.', 1));
writeFileSync(tripFile, chat('plan-the-trip', 'Plan the trip', 'Three days in the hills.', 2));

const { page, check, finish } = await launchApp('edit-drop-look', {
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
  args: ['--', '--piE2E=1'],
  waitFor: '[data-testid="composer-input"]',
});
const cdp = await page.context().newCDPSession(page);

async function clipShot(name, box, pad = 24, scale = 2) {
  if (box == null) return;
  const { data } = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    clip: {
      x: Math.max(0, box.x - pad),
      y: Math.max(0, box.y - pad),
      width: box.width + pad * 2,
      height: box.height + pad * 2,
      scale,
    },
  });
  writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(data, 'base64'));
}

/** Drag a file in at the centre of `sel` (or a point), the way the OS hands one over. */
const dragTo = (target, phase) =>
  page.evaluate(
    ({ target, phase }) => {
      const el = typeof target === 'string' ? document.querySelector(target) : null;
      const r = el?.getBoundingClientRect();
      const x = r ? r.left + r.width / 2 : target.x;
      const y = r ? r.top + r.height / 2 : target.y;
      const dt = new DataTransfer();
      dt.items.add(new File(['the notes for this release\n'], 'notes.txt', { type: 'text/plain' }));
      const fire = (type) =>
        window.dispatchEvent(
          new DragEvent(type, {
            dataTransfer: dt,
            clientX: x,
            clientY: y,
            bubbles: true,
            cancelable: true,
          }),
        );
      if (phase === 'enter') {
        fire('dragenter');
        fire('dragover');
      } else if (phase === 'over') fire('dragover');
      else fire('drop');
      return { x, y };
    },
    { target, phase },
  );

/** The glow and what it is drawn round. */
const readGlow = () =>
  page.evaluate(() => {
    const g = document.querySelector('[data-testid="window-drop-overlay"]');
    if (g === null) return null;
    const r = g.getBoundingClientRect();
    return {
      zone: g.getAttribute('data-zone'),
      box: {
        x: Math.round(r.x),
        y: Math.round(r.y),
        w: Math.round(r.width),
        h: Math.round(r.height),
      },
    };
  });
const boxOf = (sel) =>
  page.evaluate((s) => {
    const r = document.querySelector(s)?.getBoundingClientRect();
    return r
      ? { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }
      : null;
  }, sel);
const near = (a, b) =>
  a !== null && b !== null && ['x', 'y', 'w', 'h'].every((k) => Math.abs(a[k] - b[k]) <= 2);

try {
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-flavor', 'bobble');
    document.documentElement.setAttribute('data-mode', 'light');
  });
  await page.waitForFunction(() => typeof window.__pi_store === 'function', undefined, {
    timeout: 15_000,
  });
  await page.click('[data-testid="chat-row-Write the release notes"]', { timeout: 15_000 });
  // Its thread on screen. (Not its session file: the mock pi does not switch to a
  // file it did not make, so the store's file is the mock's own.)
  await page.waitForFunction(
    () =>
      (document.querySelector('[data-testid="chat-scroll"]')?.textContent ?? '').includes(
        'Here they are.',
      ),
    undefined,
    { timeout: 10_000 },
  );
  await sleep(600);

  // 1. Edit the message.
  await page.locator('[data-user-turn] .pd-msg--user').first().hover();
  await sleep(200);
  await page.locator('[aria-label="Edit message"]').first().click();
  await page.waitForSelector('[data-testid="editing-message"]', { timeout: 5000 });
  await sleep(400);
  const save = await page.evaluate(() => {
    const b =
      document.querySelector('[data-testid="editing-save"]') ??
      [...document.querySelectorAll('.pd-editable-actions button')].pop();
    const c = [...document.querySelectorAll('.pd-editable-actions button')].find(
      (x) => x.textContent === 'Cancel',
    );
    if (!b) return null;
    const r = b.getBoundingClientRect();
    const cr = c?.getBoundingClientRect();
    return {
      bg:
        getComputedStyle(b).getPropertyValue('--pd-btn-bg').trim() ||
        getComputedStyle(b).backgroundColor,
      fill: getComputedStyle(b).backgroundColor,
      h: Math.round(r.height),
      w: Math.round(r.width),
      cancelH: cr ? Math.round(cr.height) : null,
      accent: b.classList.contains('pd-btn--accent'),
    };
  });
  console.log('save', JSON.stringify(save));
  const editBox = await page.locator('.pd-editable-box').boundingBox();
  await clipShot('1-edit', editBox);

  // 2–4. Held over the box, the thread, the other chat.
  await dragTo('.pd-editable-box', 'enter');
  await sleep(250);
  const overEdit = await readGlow();
  // Each zone's box read while the glow is on it (a drop later grows the edit box).
  const editAt = await boxOf('.pd-editable-box');
  await clipShot('2-over-edit', editBox, 32);
  await page.evaluate(() => document.documentElement.setAttribute('data-mode', 'dark'));
  await sleep(200);
  await clipShot('2-over-edit-dark', editBox, 32);
  await page.evaluate(() => document.documentElement.setAttribute('data-mode', 'light'));
  console.log('over edit', JSON.stringify(overEdit), 'box', JSON.stringify(editAt));

  const threadPoint = await page.evaluate(() => {
    const r = document.querySelector('[data-testid="chat-scroll"]')?.getBoundingClientRect();
    return r ? { x: r.left + 40, y: r.top + 30 } : { x: 600, y: 120 };
  });
  await dragTo(threadPoint, 'over');
  await sleep(250);
  const overChat = await readGlow();
  const chatAt = await boxOf('[data-drop-zone="chat"]');
  console.log('over chat', JSON.stringify(overChat), 'area', JSON.stringify(chatAt));
  await page.screenshot({ path: path.join(OUT, '3-over-chat.png') });

  await dragTo('[data-testid="chat-row-Plan the trip"]', 'over');
  await sleep(250);
  const overRow = await readGlow();
  const rowAt = await boxOf('[data-testid="chat-row-Plan the trip"]');
  console.log('over row', JSON.stringify(overRow), 'row', JSON.stringify(rowAt));
  const rowBox = await page.locator('[data-testid="chat-row-Plan the trip"]').boundingBox();
  await clipShot('4-over-row', rowBox, 20, 3);

  // 5. Dropped: on the other chat (before its spring opens it), on the box, on the thread.
  await dragTo('[data-testid="chat-row-Plan the trip"]', 'drop');
  await sleep(1200);
  const tripDraft = await page.evaluate((f) => {
    const all = JSON.parse(localStorage.getItem('bobble.composer.drafts.v1') ?? '{}');
    return (all[f]?.attachments ?? []).map((a) => a.name);
  }, tripFile);
  const stillHere = await page.evaluate(() => {
    const t = document.querySelector('[data-testid="chat-scroll"]')?.textContent ?? '';
    return t.includes('Here they are.') && !t.includes('Three days in the hills.');
  });
  console.log('trip draft', JSON.stringify(tripDraft), 'on screen', stillHere);

  await dragTo('.pd-editable-box', 'enter');
  await dragTo('.pd-editable-box', 'drop');
  await sleep(900);
  await dragTo(threadPoint, 'enter');
  await dragTo(threadPoint, 'drop');
  await sleep(900);
  const landed = await page.evaluate(() => ({
    edit: [
      ...document.querySelectorAll(
        '[data-testid="editing-attachments"] [data-testid="attach-chip"], [data-testid="editing-attachments"] .pd-pasted',
      ),
    ].length,
    editNames: [
      ...document.querySelectorAll(
        '[data-testid="editing-attachments"] [data-testid="attach-chip"]',
      ),
    ].map((c) => c.textContent),
    composer: document.querySelectorAll(
      '[data-testid="composer-attachments"] [data-testid="attach-chip"]',
    ).length,
  }));
  console.log('landed', JSON.stringify(landed));
  const editBox2 = await page.locator('.pd-editable-box').boundingBox();
  await clipShot('5-dropped-edit', editBox2);
  const composerBox = await page.locator('.pd-composer').first().boundingBox();
  await clipShot('5-dropped-composer', composerBox);

  // 6. A large paste into the edit.
  await page.locator('.pd-editable-input').click();
  const pasted = await page.evaluate(() => {
    const field = document.querySelector('.pd-editable-input');
    const dt = new DataTransfer();
    dt.setData('text/plain', 'A long paste. '.repeat(120));
    const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
    field?.dispatchEvent(ev);
    return { prevented: ev.defaultPrevented, text: field?.value.length ?? null };
  });
  await sleep(400);
  const pasteCard = await page.evaluate(
    () => document.querySelectorAll('[data-testid="editing-attachments"] .pd-pasted').length,
  );
  console.log('paste', JSON.stringify(pasted), 'cards', pasteCard);
  await clipShot('6-paste', await page.locator('.pd-editable-box').boundingBox());

  if (AFTER) {
    check(save?.accent === true, 'Save is the blue (accent) key');
    check(
      save !== null && save.cancelH !== null && save.h >= 30 && save.h >= save.cancelH,
      `Save is a size up (${save?.h}px tall, ${save?.w}px wide)`,
    );
    check(
      overEdit?.zone === 'edit' && near(overEdit.box, editAt),
      'held over the edit box, the glow is round the box',
    );
    check(
      overChat?.zone === 'chat' && near(overChat.box, chatAt),
      'held over the thread, the glow is round the chat area',
    );
    check(
      overRow?.zone === 'row' && near(overRow.box, rowAt),
      "held over another chat, the glow is round that chat's row",
    );
    check(
      tripDraft.includes('notes.txt') && stillHere === true,
      "dropped on the other chat, the file is in that chat's composer and nothing opened",
    );
    check(landed.edit >= 1, 'dropped on the edit box, the edit has the file as a composer card');
    check(landed.composer >= 1, 'dropped on the thread, the composer has it, edit or not');
    check(pasted.prevented && pasteCard >= 1, 'a large paste into the edit is a paste card');
  }
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
  await page.screenshot({ path: path.join(OUT, 'failure.png') }).catch(() => undefined);
} finally {
  await finish();
}
