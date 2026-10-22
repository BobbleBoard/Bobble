/**
 * A CPU PROFILE OF MAIN'S FIRST SECONDS, on request (the user, 2026-10-22:
 * "opening the app causes some initial unresponsiveness").
 *
 * `PI_PROFILE_STARTUP=<file.cpuprofile>` starts V8's profiler as the first
 * thing main does (this module is imported first) and writes the profile after
 * `PI_PROFILE_MS` (default 8000). Open it in Chrome DevTools' Performance tab,
 * or read it with tests/e2e/cpuprofile-top.mjs. Off — and free — otherwise.
 */
import { writeFileSync } from 'node:fs';
import { Session } from 'node:inspector';

const target = process.env.PI_PROFILE_STARTUP;
if (target !== undefined && target !== '') {
  const session = new Session();
  session.connect();
  session.post('Profiler.enable', () => {
    session.post('Profiler.setSamplingInterval', { interval: 500 }, () => {
      session.post('Profiler.start', () => {
        setTimeout(
          () => {
            session.post('Profiler.stop', (err, res) => {
              if (err === null) writeFileSync(target, JSON.stringify(res.profile));
              session.disconnect();
            });
          },
          Number(process.env.PI_PROFILE_MS ?? 8000),
        ).unref();
      });
    });
  });
}
