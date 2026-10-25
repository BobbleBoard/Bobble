/**
 * ON A MAC, AN EMPTY `DISPLAY` IS NOT "NO SCREEN".
 *
 * X11's DISPLAY and Wayland's WAYLAND_DISPLAY are how a Linux program finds a
 * screen. macOS draws windows without either, so they are never set — and a
 * model trained on Linux habits reads the empty variable as "this machine is
 * headless". MEASURED, corp run 5 of 2026-10-25: the engineer ran
 * `echo DISPLAY=$DISPLAY` (empty), then `tkinter.Tk()` — which SUCCEEDED — and
 * still gated its window on DISPLAY. The "desktop tool" printed a report and
 * never opened a window on this Mac, or any Mac; the tester then signed it off
 * as "degrades gracefully on this headless machine".
 *
 * Said at the moment it matters: when a command reads the variable, and every
 * time a script that gates its window on it is run. Pure: the platform and the
 * file read are parameters.
 */
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

/** A GUI toolkit in the file — the window the check is about. */
const GUI =
  /\bimport\s+tkinter\b|\bfrom\s+tkinter\b|\bPyQt[56]\b|\bPySide[26]?\b|\bimport\s+pygame\b|\bimport\s+wx\b/;
/** The file deciding about the screen from the variables. */
const GATES_ON_DISPLAY =
  /environ\.get\(\s*["'](?:WAYLAND_)?DISPLAY["']|getenv\(\s*["'](?:WAYLAND_)?DISPLAY["']|["'](?:WAYLAND_)?DISPLAY["']\s+(?:not\s+)?in\s+os\.environ|environ\[\s*["'](?:WAYLAND_)?DISPLAY["']\s*\]/;

export function macDisplayNote(
  command: string,
  cwd: string,
  platform: string = process.platform,
  read: (file: string) => string = (f) => readFileSync(f, 'utf8'),
): string | null {
  if (platform !== 'darwin') return null;
  const script = /(?:^|[\s;&|(])python3?\s+(\S+\.py)(?:\s|$)/.exec(command)?.[1];
  if (script !== undefined) {
    const expanded = script.replace(/^~(?=\/)/, homedir());
    const file = path.isAbsolute(expanded) ? expanded : path.resolve(cwd, expanded);
    let body = '';
    try {
      body = read(file);
    } catch {
      body = '';
    }
    if (GUI.test(body) && GATES_ON_DISPLAY.test(body)) {
      return (
        `${script} decides whether there is a screen from DISPLAY / WAYLAND_DISPLAY. ` +
        'This is a Mac: those are never set here, because macOS opens windows without ' +
        'them, so this check turns the window OFF for every Mac user — the window you ' +
        'wrote never opens. There is a screen; `tkinter.Tk()` succeeding is the test. ' +
        'Take the DISPLAY check out and let the window open.'
      );
    }
  }
  if (/\$\{?(?:WAYLAND_)?DISPLAY\b|\benv\b[^|;&]*\|\s*grep\b[^|;&]*display/i.test(command)) {
    return (
      'On macOS DISPLAY and WAYLAND_DISPLAY are always empty — windows open without ' +
      'them — so an empty DISPLAY does not mean there is no screen. This Mac has one.'
    );
  }
  return null;
}
