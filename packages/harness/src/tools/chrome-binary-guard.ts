/**
 * THE PERSON'S OWN CHROME IS NOT A RENDERER.
 *
 * MEASURED 2026-11-22 (a reconstruction run, Flash-Next): to take frames of its page it
 * wrote `tools/shot.sh`, which ran `"/Applications/Google Chrome.app/Contents/MacOS/Google
 * Chrome" --headless=new --screenshot=…` — the user's browser, started in the background
 * again and again. Under a test app's throwaway HOME every start raised macOS's "A keychain
 * cannot be found to store 'Chrome'" dialog, over and over, on the user's screen; in the
 * real app it starts their browser against their own profile. Either way it goes around
 * the app's own ways to look at a page, which is what the work (and a training example made
 * from it) should show.
 *
 * So a bash line that starts Chrome's (or Chromium's) app binary — written out, or inside a
 * script the line runs — is not run, and the answer names those ways. The app's own
 * renderers (HyperFrames' headless shell, the built-in browser) are untouched.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

/** The app binaries a person browses with. */
const BROWSER_APP =
  /(?:Google Chrome(?: Canary| Beta| Dev)?|Chromium|Brave Browser|Microsoft Edge)\.app\/Contents\/MacOS\//;
/** `open -a "Google Chrome" --args --headless …` starts it the same way. */
const OPEN_HEADLESS = /\bopen\b[^\n;&|]*-a\s*["']?(?:Google Chrome|Chromium)[^\n;&|]*--headless/;

/** Script files a line runs: `bash a.sh`, `sh a.sh`, `zsh a.sh`, `./a.sh`, `source a.sh`. */
function scriptsRun(command: string): string[] {
  const out: string[] = [];
  const re = /(?:^|[\s;&|(])(?:(?:bash|sh|zsh|source|\.)\s+([^\s;&|<>]+)|(\.\/[^\s;&|<>]+))/g;
  for (const m of command.matchAll(re)) {
    const f = m[1] ?? m[2];
    if (f !== undefined && !f.startsWith('-')) out.push(f);
  }
  return out;
}

/** The refusal for a bash line that starts the person's browser app, or null. */
export function browserAppRefusal(
  command: string,
  root: string,
  read: (abs: string) => string | null = (abs) => {
    try {
      return readFileSync(abs, 'utf8');
    } catch {
      return null;
    }
  },
): string | null {
  const direct = BROWSER_APP.test(command) || OPEN_HEADLESS.test(command);
  const viaScript =
    !direct &&
    scriptsRun(command).some((f) => {
      const text = read(path.resolve(root, f));
      return text !== null && (BROWSER_APP.test(text) || OPEN_HEADLESS.test(text));
    });
  if (!direct && !viaScript) return null;
  return (
    "Not run: that starts the person's own Chrome app in the background. To see a page or a " +
    "frame, use the app's own: `motion look --at <seconds>` for a motion project, `browser " +
    'navigate <file>` then `browser snapshot --screenshot` for a page that runs scripts, or ' +
    '`qlmanage -t -s 1280 -o . <file>` for a static one.'
  );
}
