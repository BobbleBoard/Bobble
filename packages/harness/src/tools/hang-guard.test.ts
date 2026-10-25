import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { wouldHang } from './hang-guard.js';

describe('the launcher blocklist is deliberately NOT here', () => {
  /*
   * A list of names — electron, npm start, yarn dev — lived here for one commit
   * (82082d1) after `electron .` killed run 7. The user removed it: "the
   * deterministic guard here is again something we need to let go of, how can
   * you make this general and reliable."
   *
   * The user is right. A blocklist catches only what somebody already thought of, and
   * refuses commands that might have been fine. The general answer is a default
   * TIMEOUT on every bash command (withDefaultTimeout in ../index.ts): a clock
   * does not care what the command is, and control comes back either way.
   *
   * This test exists so the list does not grow back by reflex.
   */
  it('does not refuse a launcher on its name — the timeout handles it', () => {
    expect(wouldHang('electron .')).toBeNull();
    expect(wouldHang('npm start')).toBeNull();
    expect(wouldHang('yarn dev')).toBeNull();
  });

  /* What DOES stay: a refusal earned by reading the file and finding the loop.
     That is evidence, not a name. */
  it('still refuses a script it has read and found a blocking loop in', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'hang-'));
    try {
      const f = path.join(dir, 'app.py');
      writeFileSync(f, 'import tkinter\nroot = tkinter.Tk()\nroot.mainloop()\n');
      expect(wouldHang(`python3 ${f}`)).toMatch(/never returns/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  /* Corp run 5: `python3 sales_data_viewer.py --report` refused for its mainloop. */
  it("lets a script's own headless flag through, and only one it handles", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'hang-'));
    try {
      const f = path.join(dir, 'viewer.py');
      writeFileSync(
        f,
        'import sys, tkinter\nif "--report" in sys.argv:\n    print("rows")\nelse:\n    tkinter.Tk().mainloop()\n',
      );
      expect(wouldHang(`python3 ${f} --report`)).toBeNull();
      // Corp run 6: `main.py --info`, a flag the script read, was refused.
      writeFileSync(
        f,
        'import sys, tkinter\nif "--info" in sys.argv:\n    print("rows")\nelse:\n    tkinter.Tk().mainloop()\n',
      );
      expect(wouldHang(`python3 ${f} --info`)).toBeNull();
      writeFileSync(
        f,
        'import sys, tkinter\nif "--report" in sys.argv:\n    print("rows")\nelse:\n    tkinter.Tk().mainloop()\n',
      );
      expect(wouldHang(`cd ${dir} && python3 viewer.py --report > out.txt`, dir)).toBeNull();
      // A flag it never reads would still open the window.
      expect(wouldHang(`python3 ${f} --json`)).toMatch(/never returns/);
      // A flag that is not about running without a window changes nothing.
      expect(wouldHang(`python3 ${f} --fullscreen`)).toMatch(/never returns/);
      expect(wouldHang(`python3 ${f}`)).toMatch(/never returns/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("Bobble's own godot command is not the Godot binary", () => {
  const own = [
    'godot new',
    'godot scene',
    'godot script',
    'godot run',
    'godot check',
    'godot shot',
    'godot api',
  ];
  it('lets every own subcommand through, chained or not', () => {
    expect(wouldHang('godot new pong', undefined, own)).toBeNull();
    expect(wouldHang('cd x && godot run --frames 30', undefined, own)).toBeNull();
    expect(
      wouldHang("cat > b.gd <<'EOF'\nprint(1)\nEOF\ngodot script --file b.gd", undefined, own),
    ).toBeNull();
    expect(wouldHang('godot --help', undefined, own)).toBeNull();
  });
  it('still refuses the binary: without the command, or a raw form beside it', () => {
    expect(wouldHang('godot --path .', undefined, [])).toMatch(/never returns/);
    expect(wouldHang('godot new pong', undefined, [])).toMatch(/never returns/);
    expect(wouldHang('godot check && godot -e --path .', undefined, own)).toMatch(/never returns/);
  });
});
