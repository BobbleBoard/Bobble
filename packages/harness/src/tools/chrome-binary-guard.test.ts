import { describe, expect, it } from 'vitest';
import { browserAppRefusal } from './chrome-binary-guard.js';

const SHOT = `#!/bin/bash\n"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --screenshot=frames/t$1.png "file://$PWD/index.html"\n`;
const files: Record<string, string> = { '/w/tools/shot.sh': SHOT, '/w/build.sh': 'echo hi\n' };
const read = (abs: string) => files[abs] ?? null;

describe("the person's own Chrome is not a renderer (2026-11-22)", () => {
  it('refuses the measured direct call and the script that hid it', () => {
    expect(browserAppRefusal(SHOT, '/w', read)).toContain('Not run');
    expect(browserAppRefusal('bash tools/shot.sh 3.5', '/w', read)).toContain('motion look');
    expect(browserAppRefusal('chmod +x tools/shot.sh && ./tools/shot.sh 2', '/w', read)).toContain(
      'Not run',
    );
    expect(
      browserAppRefusal('open -a "Google Chrome" --args --headless --screenshot', '/w', read),
    ).toContain('Not run');
  });

  it('lets everything else run, the app’s own renderers included', () => {
    expect(browserAppRefusal('bash build.sh', '/w', read)).toBeNull();
    expect(browserAppRefusal('open index.html', '/w', read)).toBeNull();
    expect(browserAppRefusal('motion look --at 3', '/w', read)).toBeNull();
    expect(
      browserAppRefusal(
        '~/.cache/puppeteer/chrome-headless-shell/x/chrome-headless-shell --version',
        '/w',
        read,
      ),
    ).toBeNull();
  });
});
