import { describe, expect, it } from 'vitest';
import { binaryReadNote, looksBinary } from './binary-read.js';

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
