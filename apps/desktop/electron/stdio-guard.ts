/**
 * A LOG LINE NEVER CRASHES THE APP.
 *
 * When whatever launched Bobble goes away first (a probe runner that exited, a
 * terminal that was closed), main's stdout and stderr become pipes with no
 * reader. The next `console.info` then fails with EPIPE, the stream emits
 * 'error' with nobody listening, and Electron shows "A JavaScript error
 * occurred in the main process" on the person's screen (seen 2026-10-19 from
 * a probe's orphaned app). Writing a log is never worth stopping for, so an
 * error on either stream is absorbed: the line is lost, the app runs on.
 *
 * main.ts imports this before anything else, so it covers every logger.
 */
for (const stream of [process.stdout, process.stderr]) {
  stream.on('error', () => {
    /* the reader is gone; drop the line */
  });
}
