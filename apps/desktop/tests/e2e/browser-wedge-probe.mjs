/**
 * A FROZEN PAGE MUST NOT WEDGE THE BROWSER TOOL.
 *
 * The user (2026-10-19): Nanbeige, playing today's Wordle, got "browser bridge
 * 'navigate' timed out (30000ms)" on EVERY call after one page, even
 * example.com. The chat's record showed the browser fine until a click on the
 * NYT page; from then on nothing answered. This drives the browser agent's own
 * socket (as the model's `browser` command does) through a page that freezes
 * its renderer on a click, once with an alert and once with a busy loop, then
 * asks for the next navigation. It asserts the next navigate answers in time,
 * and the one after reaches example-like local pages.
 *
 *   node tests/e2e/browser-wedge-probe.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { launchApp, probeHome } from './harness.mjs';

const home = probeHome('browser-wedge');
const dir = path.join(home, 'pages');
mkdirSync(dir, { recursive: true });
const page = (name, body) => {
  const p = path.join(dir, name);
  writeFileSync(p, `<!doctype html><title>${name}</title><body>${body}</body>`);
  return `file://${p}`;
};
const ALERT = page(
  'alert.html',
  `<button id="b" style="position:fixed;left:0;top:0;width:400px;height:200px" onclick="alert('stop')">go</button>`,
);
const LOOP = page(
  'loop.html',
  `<button id="b" style="position:fixed;left:0;top:0;width:400px;height:200px" onclick="for(;;){}">go</button>`,
);
const PLAIN = page('plain.html', '<h1>plain</h1>');

const { app, check, finish } = await launchApp('browser-wedge', {
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  // The agent's socket: started lazily with pi; give it a moment, then read it.
  let sock = null;
  let token = null;
  for (let i = 0; i < 40 && sock === null; i++) {
    const env = await app.evaluate(() => ({
      sock: process.env.PI_BROWSER_AGENT_SOCK ?? null,
      token: process.env.PI_BROWSER_AGENT_TOKEN ?? null,
    }));
    sock = env.sock;
    token = env.token;
    if (sock === null) await sleep(500);
  }
  check(sock !== null, 'no browser agent socket');
  const conn = net.createConnection(sock);
  await new Promise((r, j) => {
    conn.once('connect', r);
    conn.once('error', j);
  });
  let buf = '';
  const waiting = new Map();
  conn.setEncoding('utf8');
  conn.on('data', (c) => {
    buf += c;
    let nl = buf.indexOf('\n');
    while (nl >= 0) {
      const line = buf.slice(0, nl);
      buf = buf.slice(nl + 1);
      const msg = JSON.parse(line);
      waiting.get(msg.id)?.(msg);
      waiting.delete(msg.id);
      nl = buf.indexOf('\n');
    }
  });
  let next = 1;
  const call = (method, params = {}, ms = 35_000) =>
    new Promise((resolve) => {
      const id = next++;
      const t0 = Date.now();
      const timer = setTimeout(() => {
        waiting.delete(id);
        resolve({ timedOut: true, ms: Date.now() - t0 });
      }, ms);
      waiting.set(id, (msg) => {
        clearTimeout(timer);
        resolve({ ...msg, ms: Date.now() - t0 });
      });
      conn.write(`${JSON.stringify({ id, token, method, params })}\n`);
    });
  const brief = (r) =>
    r.timedOut
      ? `TIMED OUT after ${r.ms} ms`
      : `${r.ok === false ? `error: ${r.error}` : `ok: ${JSON.stringify(r.result).slice(0, 120)}`} (${r.ms} ms)`;

  for (const [name, url] of [
    ['alert', ALERT],
    ['busy loop', LOOP],
  ]) {
    const a = await call('navigate', { url });
    console.log(`  ${name}: open → ${brief(a)}`);
    const c = await call('click', { x: 100, y: 100 }, 10_000);
    console.log(`  ${name}: click → ${brief(c)}`);
    await sleep(800);
    const n = await call('navigate', { url: PLAIN });
    console.log(`  ${name}: next navigate → ${brief(n)}`);
    check(!n.timedOut && n.ms < 25_000, `${name}: the next navigate never answered (${n.ms} ms)`);
    const m = await call('navigate', { url: PLAIN });
    console.log(`  ${name}: the one after → ${brief(m)}`);
    check(
      !m.timedOut && m.ok !== false && JSON.stringify(m.result ?? {}).includes('plain'),
      `${name}: the tab did not recover`,
    );
  }
  conn.end();
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
} finally {
  await finish();
}
