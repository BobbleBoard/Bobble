import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { findGodot } from '@bobble/mac-connectors/godot';
import { describe, expect, it } from 'vitest';
import { godotProjectOf, godotWriteCheck } from './godot-write-check.js';

describe('the project a Godot file belongs to', () => {
  it('walks up to project.godot', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'gwc-'));
    writeFileSync(path.join(dir, 'project.godot'), 'config_version=5\n');
    mkdirSync(path.join(dir, 'src'));
    expect(godotProjectOf(path.join(dir, 'src', 'demo.tscn'))).toBe(dir);
    expect(godotProjectOf(path.join(tmpdir(), 'nowhere', 'a.tscn'))).toBeNull();
  });
});

describe.skipIf(findGodot() === undefined)(
  'a Godot file loaded as it is written (real Godot)',
  () => {
    const project = () => {
      const dir = mkdtempSync(path.join(tmpdir(), 'gwc-live-'));
      writeFileSync(
        path.join(dir, 'project.godot'),
        'config_version=5\n\n[application]\n\nrun/main_scene="res://src/demo.tscn"\n',
      );
      mkdirSync(path.join(dir, 'src'));
      writeFileSync(path.join(dir, 'src', 'demo.gd'), 'extends Node2D\n');
      return dir;
    };
    it("answers run 4's scene with Godot's own parse error and its line", async () => {
      const dir = project();
      const scene = path.join(dir, 'src', 'demo.tscn');
      writeFileSync(
        scene,
        '[gd_scene format=3]\n\n[ext_resource type="Script" path="demo.gd" id="1"]\n\n' +
          '[node name="DemoWorld" type="Node2D"]\nscript = ExtResource("1")\n\n' +
          '[node name="Player", parent="DemoWorld" type="KinematicBody2D"]\nposition = Vector2(0,0)\n',
      );
      const note = await godotWriteCheck(scene);
      expect(note).toContain('Godot cannot load src/demo.tscn as written');
      expect(note).toMatch(/demo\.tscn:8/);
    }, 60_000);
    it('says nothing about a scene that loads and runs its script', async () => {
      const dir = project();
      const scene = path.join(dir, 'src', 'demo.tscn');
      writeFileSync(
        scene,
        '[gd_scene load_steps=2 format=3]\n\n[ext_resource type="Script" path="res://src/demo.gd" id="1"]\n\n' +
          '[node name="Main" type="Node2D"]\nscript = ExtResource("1")\n',
      );
      expect(await godotWriteCheck(scene)).toBeNull();
    }, 60_000);
  },
);
