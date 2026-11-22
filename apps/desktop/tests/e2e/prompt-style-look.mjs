/**
 * prompt-style-look.mjs — Settings → Harness → System prompt: the row is there,
 * reads Minimal by default, and switching it saves. Headless (harness.mjs).
 */
import { launchApp } from './harness.mjs';

const { page, shot, check, finish } = await launchApp('prompt-style', {
  waitFor: '[data-testid="composer-input"]',
});
try {
  const before = await page.evaluate(() => window.piDesktop.invoke('settings:get', undefined));
  check(before.promptStyle === 'minimal', `the default is minimal (got ${before.promptStyle})`);
  await page.click('[data-testid="profile-button"]');
  await page.click('[data-testid="open-settings"]');
  await page.click('[data-testid="settings-nav-harness"]');
  await page.waitForSelector('[data-testid="settings-prompt-style"]', { timeout: 8000 });
  await page.locator('[data-testid="settings-prompt-style"]').scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await shot('1-harness-prompt-row');
  await page.click('[data-testid="settings-prompt-style"] >> text=Full');
  await page.waitForTimeout(400);
  const after = await page.evaluate(() => window.piDesktop.invoke('settings:get', undefined));
  check(after.promptStyle === 'full', `the switch saves Full (got ${after.promptStyle})`);
  await shot('2-switched-full');
} catch (err) {
  check(false, `probe threw: ${err?.message ?? err}`);
}
await finish();
