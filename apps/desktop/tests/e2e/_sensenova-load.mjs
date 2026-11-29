/**
 * Diagnostic (D64, the user 2026-11-29: "sensenova would not load dispite being
 * clearly downloaded"): load SenseNova-Loop 9B the way the app does, from the
 * real model library, and print what main says while it tries. A model run, so
 * headed, under `with-lock heavy`.
 *
 *   node scripts/with-lock.mjs heavy -- node apps/desktop/tests/e2e/_sensenova-load.mjs
 */
import { launchApp } from './harness.mjs';

const { app, page, finish } = await launchApp('sensenova-load', {
  realCache: true,
  timeout: 60_000,
  waitFor: 'body',
});
await page.waitForFunction(() => typeof window.piDesktop?.invoke === 'function', undefined, {
  timeout: 60_000,
});
console.log(
  'on screen:',
  (await page.evaluate(() => document.body.innerText)).slice(0, 300).replace(/\n+/g, ' | '),
);
const lines = [];
const keep = (tag) => (d) => {
  for (const line of String(d).split('\n')) {
    if (/mlx|uv |sensenova|error|Error|Traceback|offline|trust|health|model/i.test(line)) {
      lines.push(`${tag} ${line.slice(0, 400)}`);
      process.stdout.write(`${tag} ${line.slice(0, 400)}\n`);
    }
  }
};
app.process().stdout?.on('data', keep('[main]'));
app.process().stderr?.on('data', keep('[err ]'));
try {
  const r = await page.evaluate(async () => {
    const t0 = Date.now();
    const res = await window.piDesktop.invoke('llm:start-server', { modelId: 'sensenova-loop-9b' });
    return { res, ms: Date.now() - t0 };
  });
  console.log('start-server →', JSON.stringify(r));
  console.log(
    'status:',
    JSON.stringify(await page.evaluate(() => window.__llm_store?.().getState().status ?? null)),
  );
  const entry = await page.evaluate(async () => {
    const cat = await window.piDesktop.invoke('llm:list-catalog', undefined);
    const list = Array.isArray(cat) ? cat : (cat?.models ?? cat?.catalog ?? []);
    const m = list.find((x) => x.id === 'sensenova-loop-9b');
    return m === undefined ? null : { downloaded: m.downloaded, fits: m.fits, quant: m.quant };
  });
  console.log('catalog entry:', JSON.stringify(entry));
} catch (e) {
  console.log('threw:', e instanceof Error ? e.message : String(e));
} finally {
  await page
    .evaluate(() => window.piDesktop.invoke('llm:stop-server', undefined))
    .catch(() => undefined);
  await finish();
}
