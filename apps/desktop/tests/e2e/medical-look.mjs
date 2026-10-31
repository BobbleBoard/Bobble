/**
 * THE SAFETY NOTE UNDER A HEALTH QUESTION — the user, 2026-10-27: "a prominent popup
 * or banner that says all the 'this is not medical advice consult doctor...'". The
 * user's own research question, an emergency, and a question about something else,
 * in one chat. Reads which turns carry the note; shots light and dark. No model.
 *
 *   THEME=light|dark node tests/e2e/medical-look.mjs
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const THEME = process.env.THEME === 'dark' ? 'dark' : 'light';
const OUT = path.join(REPO_ROOT, 'deliverables', 'medical-2026-10-31');
mkdirSync(OUT, { recursive: true });
const { page, check, finish } = await launchApp('medical-look', {
  env: { HOME: probeHome('medical-look'), PI_E2E_NO_SERVER: '1' },
  colorScheme: THEME,
});
try {
  await page.setViewportSize({ width: 1180, height: 860 });
  await page.waitForFunction(() => typeof window.__pi_store === 'function', { timeout: 30_000 });
  await page.evaluate((t) => window.__pi_theme?.().setMode(t), THEME);
  await page.evaluate(() => {
    const pi = window.__pi_store().getState();
    pi.appendUser('Make the SVG icon stroke width 2 and round the stroke linecap.');
    pi.appendAssistantText('Done: the icon now has a 2 px stroke with round caps.');
    pi.appendUser('Can a compound system shorten an adult eye by 1.5 mm? I am a -5.00 D myope.');
    pi.appendAssistantText('No such system exists. What works is **refractive correction**.');
    pi.appendUser('I have crushing chest pain and my left arm is numb');
    pi.appendAssistantText('Call your local emergency number now.');
  });
  await new Promise((r) => setTimeout(r, 900));
  await page.screenshot({ path: path.join(OUT, `${THEME}.png`) });
  const notes = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="medical-notice"]')].map((n) => ({
      urgent: n.getAttribute('data-urgent') === 'true',
      title: n.querySelector('.pd-medical-notice-title')?.textContent,
    })),
  );
  console.log(JSON.stringify(notes));
  check(notes.length === 2, `two notes, none on the SVG question: ${notes.length}`);
  check(notes[0]?.urgent === false && notes[1]?.urgent === true, 'the second is the emergency one');
} finally {
  await finish();
}
