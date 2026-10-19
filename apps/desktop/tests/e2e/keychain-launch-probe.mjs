/**
 * A LAUNCH NEVER TOUCHES THE KEYCHAIN.
 *
 * The user (2026-10-17): macOS asked "Bobble wants to access key '… Safe
 * Storage' in your keychain" on every launch (the key was named after the
 * workspace package before the app named itself Bobble). The
 * Google sheet is mounted at the app's root and reads Google's status on
 * mount; that status asked safeStorage whether encryption is available, which
 * on macOS reads the Keychain key. Bobble has no Apple team ID, so the
 * keychain pins "Always Allow" to the build's hash, and every update asked
 * again.
 *
 * Under `PI_E2E_SAFE_STORAGE_SPY=1` main hands the secret box a stand-in that
 * answers like a working Keychain and records every call
 * (`globalThis.__piSafeStorageCalls`). This asserts:
 *   - launch, and a few seconds after: no call;
 *   - Settings → Extensions (the Google and Apple rows read status): no call;
 *   - adding a Google key (a real secret to seal) DOES call it, so the
 *     zeros above are not a spy that is never wired.
 *
 *   node tests/e2e/keychain-launch-probe.mjs
 */
import { launchApp } from './harness.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** A FAKE Google client — never a real key. */
const FAKE_DESKTOP_KEY = JSON.stringify({
  installed: {
    client_id: 'fake-client-id.apps.googleusercontent.com',
    client_secret: 'fake-client-secret',
    project_id: 'demo-project',
    redirect_uris: ['http://localhost'],
  },
});

const { app, page, check, finish } = await launchApp('keychain-launch', {
  env: { PI_E2E_NO_SERVER: '1', PI_E2E_SAFE_STORAGE_SPY: '1' },
});
const calls = () => app.evaluate(() => [...(globalThis.__piSafeStorageCalls ?? [])]);
try {
  await page.waitForSelector('[data-testid="profile-button"]', { timeout: 20_000 });
  await sleep(4000);
  const atLaunch = await calls();
  console.log('  at launch:', JSON.stringify(atLaunch));
  check(atLaunch.length === 0, `a launch reached the Keychain: ${atLaunch.join(', ')}`);

  await page.click('[data-testid="profile-button"]');
  await sleep(400);
  await page.click('[data-testid="open-settings"]');
  await page.click('[data-testid="settings-nav-connectors"]', { timeout: 5000 });
  await sleep(2500);
  const inSettings = await calls();
  console.log('  Settings → Extensions:', JSON.stringify(inSettings));
  check(
    inSettings.length === 0,
    `reading the connectors' status reached the Keychain: ${inSettings.join(', ')}`,
  );

  // A real secret to keep: the spy must see it sealed.
  const res = await page.evaluate(
    (json) => window.piDesktop.invoke('google:set-client', { json }),
    FAKE_DESKTOP_KEY,
  );
  const afterKey = await calls();
  console.log('  after adding a key:', JSON.stringify(afterKey), 'ok:', res?.ok);
  check(res?.ok === true, 'adding the sample key failed');
  check(
    afterKey.some((c) => c.startsWith('encrypt')),
    'the key was not sealed through safeStorage (is the spy wired?)',
  );
  await page.evaluate(() => window.piDesktop.invoke('google:clear-client', undefined));
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
} finally {
  await finish();
}
