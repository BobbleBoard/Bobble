import { describe, expect, it } from 'vitest';
import { macDisplayNote } from './mac-display';

/* The engineer's own gate, from corp run 5's sales_data_viewer.py. */
const GATED = `import os, sys
def run_gui():
    display = (
        os.environ.get("DISPLAY")
        or os.environ.get("WAYLAND_DISPLAY")
    )
    if display is None:
        print("No display available; degrading to --report output.")
        return
    import tkinter as tk
    tk.Tk().mainloop()
`;
const PLAIN = 'import tkinter as tk\ntk.Tk().mainloop()\n';
const read = (body: string) => () => body;

describe('macDisplayNote', () => {
  it('names the gate every time the script is run on a Mac', () => {
    const note = macDisplayNote('timeout 15 python3 viewer.py', '/p', 'darwin', read(GATED));
    expect(note).toContain('viewer.py');
    expect(note).toContain('never opens');
  });

  it('answers an empty DISPLAY read straight off the shell', () => {
    expect(macDisplayNote('echo "DISPLAY=$DISPLAY"', '/p', 'darwin', read(''))).toContain(
      'does not mean there is no screen',
    );
    expect(macDisplayNote("env | grep -iE 'display|wayland'", '/p', 'darwin', read(''))).toContain(
      'This Mac has one',
    );
  });

  it('says nothing about a window that is not gated, or on Linux', () => {
    expect(macDisplayNote('python3 viewer.py', '/p', 'darwin', read(PLAIN))).toBeNull();
    expect(macDisplayNote('python3 viewer.py', '/p', 'linux', read(GATED))).toBeNull();
    expect(macDisplayNote('echo $DISPLAY', '/p', 'linux', read(''))).toBeNull();
    expect(macDisplayNote('ls -la', '/p', 'darwin', read(GATED))).toBeNull();
  });

  it('a script it cannot read is not a reason to speak', () => {
    const missing = () => {
      throw new Error('ENOENT');
    };
    expect(macDisplayNote('python3 gone.py', '/p', 'darwin', missing)).toBeNull();
  });
});
