import { describe, expect, it } from 'vitest';
import { NO_VIDEO_HELPER_REASON } from './editor-files';
import { encodeCut, type RunHelper } from './video-cut';

const req = {
  segments: [{ path: '/v/a.mp4', start: 0.4, end: 3.2 }],
  out: '/g/video-edits/cut.mp4',
  sound: true,
};

const fake =
  (answer: Awaited<ReturnType<RunHelper>>, seen: string[][] = []): RunHelper =>
  async (_helper, args) => {
    seen.push([...args]);
    return answer;
  };

describe('encodeCut', () => {
  it('hands the helper the cut and reads back the file it made', async () => {
    const seen: string[][] = [];
    const res = await encodeCut(
      '/h/pi-mac',
      req,
      fake(
        {
          code: 0,
          stdout:
            '{"ok":true,"result":{"audio":true,"duration":2.8,"path":"\\/g\\/video-edits\\/cut.mp4","width":768,"height":432}}\n',
        },
        seen,
      ),
    );
    expect(res).toEqual({ ok: true, path: '/g/video-edits/cut.mp4', duration: 2.8 });
    expect(seen[0]?.[0]).toBe('--video-export');
    expect(JSON.parse(seen[0]?.[1] ?? '{}')).toEqual(req);
  });

  it("says the helper's own sentence when it refuses", async () => {
    const res = await encodeCut(
      '/h/pi-mac',
      req,
      fake({
        code: 1,
        stdout:
          '{"error":"The shots are different sizes, so they can\'t be joined into one file yet.","ok":false}\n',
      }),
    );
    expect(res).toEqual({
      ok: false,
      reason: "The shots are different sizes, so they can't be joined into one file yet.",
    });
  });

  it('knows a helper from before video export, and never shows a raw error', async () => {
    expect(await encodeCut('/h/pi-mac', req, fake({ code: 2, stdout: '' }))).toEqual({
      ok: false,
      reason: NO_VIDEO_HELPER_REASON,
    });
    const crashed = await encodeCut('/h/pi-mac', req, fake({ code: -1, stdout: 'Segmentation' }));
    expect(crashed.ok).toBe(false);
    expect(crashed.ok === false && crashed.reason).toMatch(/didn't finish/);
    const slow = await encodeCut('/h/pi-mac', req, fake({ code: -1, stdout: '', timedOut: true }));
    expect(slow.ok === false && slow.reason).toMatch(/didn't finish/);
  });
});
