import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { moveSettingsFolder } from './settings-move';

const home = (): string => mkdtempSync(path.join(tmpdir(), 'pd-move-'));
const put = (p: string, text: string) => {
  mkdirSync(path.dirname(p), { recursive: true });
  writeFileSync(p, text);
};

describe('moving ~/.pi/desktop to ~/.bobble', () => {
  it('renames it whole when ~/.bobble is not there, and leaves a link behind', () => {
    const h = home();
    put(path.join(h, '.pi', 'desktop', 'settings.json'), '{"a":1}');
    put(path.join(h, '.pi', 'agent', 'keep.txt'), 'pi');
    expect(moveSettingsFolder(h)).toBe('moved');
    expect(readFileSync(path.join(h, '.bobble', 'settings.json'), 'utf8')).toBe('{"a":1}');
    expect(lstatSync(path.join(h, '.pi', 'desktop')).isSymbolicLink()).toBe(true);
    expect(readlinkSync(path.join(h, '.pi', 'desktop'))).toBe(path.join(h, '.bobble'));
    // Old paths still read through the link; pi's own folder is untouched.
    expect(readFileSync(path.join(h, '.pi', 'desktop', 'settings.json'), 'utf8')).toBe('{"a":1}');
    expect(existsSync(path.join(h, '.pi', 'agent', 'keep.txt'))).toBe(true);
  });

  it('merges into a ~/.bobble that already exists instead of skipping', () => {
    const h = home();
    put(path.join(h, '.pi', 'desktop', 'settings.json'), 'mine');
    put(path.join(h, '.pi', 'desktop', 'checkpoints', '0', 'a'), 'old');
    put(path.join(h, '.bobble', 'checkpoints', '0', 'b'), 'stray');
    expect(moveSettingsFolder(h)).toBe('moved');
    expect(readFileSync(path.join(h, '.bobble', 'settings.json'), 'utf8')).toBe('mine');
    expect(readFileSync(path.join(h, '.bobble', 'checkpoints', '0', 'a'), 'utf8')).toBe('old');
    expect(readFileSync(path.join(h, '.bobble', 'checkpoints', '0', 'b'), 'utf8')).toBe('stray');
    expect(lstatSync(path.join(h, '.pi', 'desktop')).isSymbolicLink()).toBe(true);
  });

  it("keeps the person's own file on a clash and sets the newer one aside, deleting nothing", () => {
    const h = home();
    put(path.join(h, '.pi', 'desktop', 'settings.json'), 'theirs');
    put(path.join(h, '.bobble', 'settings.json'), 'appeared later');
    moveSettingsFolder(h);
    expect(readFileSync(path.join(h, '.bobble', 'settings.json'), 'utf8')).toBe('theirs');
    expect(readFileSync(path.join(h, '.bobble', 'settings.json.after-rename'), 'utf8')).toBe(
      'appeared later',
    );
  });

  it('does nothing on later launches, and nothing when there is no old folder', () => {
    const h = home();
    put(path.join(h, '.pi', 'desktop', 'x'), '1');
    expect(moveSettingsFolder(h)).toBe('moved');
    expect(moveSettingsFolder(h)).toBe('already');
    expect(moveSettingsFolder(home())).toBe('none');
  });
});
