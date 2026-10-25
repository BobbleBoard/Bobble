import { describe, expect, it } from 'vitest';
import { newGodotProjectRefusal } from './handmade-godot.js';

describe('a new Godot project is started with godot_new', () => {
  const base = { exists: false, godotNew: true, command: 'godot new' };
  it('answers a hand-written project.godot with the command', () => {
    expect(newGodotProjectRefusal({ ...base, path: 'project.godot' })).toContain(
      '`godot new` (folder: .)',
    );
    expect(newGodotProjectRefusal({ ...base, path: 'game/project.godot' })).toContain(
      '(folder: game)',
    );
  });
  it('lets an edit of an existing project, other files, and Mac without Godot through', () => {
    expect(newGodotProjectRefusal({ ...base, path: 'project.godot', exists: true })).toBeNull();
    expect(newGodotProjectRefusal({ ...base, path: 'main.gd' })).toBeNull();
    expect(newGodotProjectRefusal({ ...base, path: 'project.godot', godotNew: false })).toBeNull();
  });
});
