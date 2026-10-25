import { describe, expect, it } from 'vitest';
import { diskWalkRefusal, wouldWalkDisk } from './disk-walk.js';

describe('wouldWalkDisk', () => {
  it('catches a find rooted at the disk or at home', () => {
    expect(wouldWalkDisk('find / -name "*.glb" 2>/dev/null')).toEqual({
      root: '/',
      pattern: '*.glb',
    });
    expect(wouldWalkDisk('find ~ -name mug.glb')).toEqual({ root: '~', pattern: 'mug.glb' });
    expect(wouldWalkDisk('cd /tmp && find $HOME -type f -name "*.pptx"')).toEqual({
      root: '$HOME',
      pattern: '*.pptx',
    });
    expect(wouldWalkDisk('find /Users/user -iname "beat.flac"')?.pattern).toBe('beat.flac');
  });
  it('judges each find on its own — a bounded one does not excuse a walk', () => {
    // Corp run 1 of 2026-10-25, verbatim shape.
    expect(
      wouldWalkDisk(
        `echo "HOME=$HOME"; find / -name 'sample-godot-demo-contract.txt' 2>/dev/null; find "$HOME/Desktop/godot-demo" -maxdepth 3 | head -50`,
      ),
    ).toEqual({ root: '/', pattern: 'sample-godot-demo-contract.txt' });
    expect(wouldWalkDisk('ls; find / -maxdepth 6 -name "godot*" -type f | head -20')).toBeNull();
  });
  it('lets an ordinary find through', () => {
    expect(wouldWalkDisk('find . -name "*.ts"')).toBeNull();
    expect(wouldWalkDisk('find src -type f')).toBeNull();
    expect(wouldWalkDisk('find / -maxdepth 2 -name etc')).toBeNull();
    expect(wouldWalkDisk('find /tmp/proj -name x')).toBeNull();
  });
  it('names Spotlight when it is there, and a narrower search when it is not', () => {
    expect(diskWalkRefusal({ root: '/', pattern: '*.glb' }, 'machine search')).toContain(
      'machine search ".glb"',
    );
    expect(diskWalkRefusal({ root: '/', pattern: null }, null)).toContain('-maxdepth 3');
  });
});
