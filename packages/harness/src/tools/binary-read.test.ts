import { describe, expect, it } from 'vitest';
import { binaryReadNote, commandAsPathNote, looksBinary } from './binary-read.js';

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
});
