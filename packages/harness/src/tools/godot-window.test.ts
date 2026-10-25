import { describe, expect, it } from 'vitest';
import { godotWindowRefusal } from './godot-window.js';

describe('Godot from a shell runs headless', () => {
  it('answers run 4’s windowed editor, and other windowed runs', () => {
    expect(godotWindowRefusal('godot --editor --quit; echo "EXIT=$?"')).toContain('--headless');
    expect(godotWindowRefusal('ls; timeout 30 godot --path game')).toContain('--headless');
    expect(
      godotWindowRefusal('/Applications/Godot.app/Contents/MacOS/Godot --path . --quit-after 5'),
    ).toContain('--headless');
  });
  it('lets headless runs, version and help, and Bobble’s own commands through', () => {
    expect(godotWindowRefusal('timeout 60 godot --headless --path . --quit')).toBeNull();
    expect(godotWindowRefusal('godot --version')).toBeNull();
    expect(godotWindowRefusal('godot --help 2>&1 | head -60')).toBeNull();
    expect(godotWindowRefusal('godot run --project game')).toBeNull();
    expect(godotWindowRefusal('command -v godot')).toBeNull();
  });
});
