import { describe, expect, it } from 'vitest';
import {
  binaryReadNote,
  commandAsPathNote,
  folderReadNote,
  leadingPath,
  looksBinary,
} from './binary-read.js';

describe('looksBinary', () => {
  it('a Mach-O read as text is binary', () => {
    const noise = `��\u0000\u0001${'�'.repeat(200)}__TEXT${'\u0000'.repeat(100)}`;
    expect(looksBinary(noise)).toBe(true);
  });

  it('source code, prose and a log are not', () => {
    expect(looksBinary('function f() {\n  return 1;\n}\n'.repeat(20))).toBe(false);
    expect(looksBinary('Godot Engine v4.7.1.stable — https://godotengine.org\n'.repeat(10))).toBe(
      false,
    );
    // Accents and symbols are text, not noise.
    expect(looksBinary('Café — naïve résumé ✓ ünïcödé\n'.repeat(20))).toBe(false);
  });

  it('a short result is never called binary', () => {
    expect(looksBinary('��')).toBe(false);
  });
});

describe('binaryReadNote', () => {
  it('names the file and the way to learn what it is', () => {
    const note = binaryReadNote('/Applications/Godot.app/Contents/MacOS/Godot', 49_812);
    expect(note).toContain('/Applications/Godot.app/Contents/MacOS/Godot is a binary file');
    expect(note).toContain('49,812 characters');
    expect(note).toContain('`file /Applications/Godot.app/Contents/MacOS/Godot`');
  });
});

describe('commandAsPathNote', () => {
  const none = (): boolean => false;
  it('answers the command lines run 1 sent to read', () => {
    for (const p of [
      '/usr/local/bin/godot 2>/dev/null | head -5',
      '/Applications/Godot.app/Contents/MacOS/Godot --help 2>&1 | head -5',
      '/apps 2>/dev/null; true',
    ]) {
      expect(commandAsPathNote(p, none)).toContain('does not run commands');
    }
  });
  it('lets real paths through, even odd ones that exist', () => {
    expect(commandAsPathNote('src/main.gd', none)).toBeNull();
    expect(commandAsPathNote('/Users/x/My Files/notes - draft.txt', none)).toBeNull();
    expect(commandAsPathNote('weird; name.txt', () => true)).toBeNull();
  });
  it('answers run 7’s ls, and says the folder it started with is there', () => {
    const line = '~/Desktop/sales-data 2>/dev/null; echo "---"; ls -la ~/Desktop 2>/dev/null';
    const note = commandAsPathNote(line, (p) => p === '~/Desktop/sales-data', 'ls') ?? '';
    expect(note).toContain('`ls` lists one folder by its path');
    expect(note).toContain('`~/Desktop/sales-data` itself IS there');
    // Not claimed when it is not there.
    expect(commandAsPathNote(line, none, 'ls')).not.toContain('IS there');
  });
});

describe('leadingPath', () => {
  it('is the path before the shell starts', () => {
    expect(leadingPath('~/data 2>/dev/null; echo')).toBe('~/data');
    expect(leadingPath('/usr/local/bin/godot --help | head -5')).toBe('/usr/local/bin/godot');
  });
  it('is null for a line that starts with the shell, or with more than one word', () => {
    expect(leadingPath('$(which godot)')).toBeNull();
    expect(leadingPath('cat notes.txt | head')).toBeNull();
  });
});

describe('folderReadNote', () => {
  it('is the listing run 7’s manager went to get next', () => {
    const note = folderReadNote('.scratch/testrun', ['capture_header_only.txt', 'report.md']);
    expect(note).toContain('.scratch/testrun is a folder, not a file');
    expect(note).toContain('capture_header_only.txt\nreport.md');
    expect(note).toContain('(.scratch/testrun/<name>)');
  });
});
