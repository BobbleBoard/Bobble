import { describe, expect, it } from 'vitest';
import { roleResultContent } from './role-agent';

describe('roleResultContent — what a corp role reads back', () => {
  it('a binary read becomes one line saying so', () => {
    const noise = `�\u0000${'�'.repeat(4000)}`;
    const out = roleResultContent(
      'read',
      { path: '/Applications/Godot.app/Contents/MacOS/Godot' },
      [{ type: 'text', text: noise }],
      false,
    );
    expect(out?.content).toHaveLength(1);
    expect(out?.content[0]?.text).toContain('Godot is a binary file');
    expect(out?.content[0]?.text?.length ?? 0).toBeLessThan(400);
  });

  it('a command typed into read is answered as one (corp run 3: the manager has no shell)', () => {
    const out = roleResultContent(
      'read',
      { path: 'command -v godot' },
      [{ type: 'text', text: "ENOENT: no such file or directory, access '…/command -v godot'" }],
      true,
    );
    expect(out?.content[0]?.text).toContain('does not run commands');
    // A plain missing file keeps its own error.
    expect(
      roleResultContent('read', { path: 'main.gd' }, [{ type: 'text', text: 'ENOENT' }], true),
    ).toBeUndefined();
  });

  it('a text read is left alone', () => {
    expect(
      roleResultContent(
        'read',
        { path: 'a.gd' },
        [{ type: 'text', text: 'extends Node\n' }],
        false,
      ),
    ).toBeUndefined();
  });

  it('a long shell dump is cut to head and tail; a short one is left alone', () => {
    const long = Array.from({ length: 4000 }, (_, i) => `line ${i}`).join('\n');
    const out = roleResultContent(
      'bash',
      { command: 'ls -R' },
      [{ type: 'text', text: long }],
      false,
    );
    expect((out?.content[0]?.text ?? '').length).toBeLessThan(long.length / 2);
    expect(out?.content[0]?.text).toContain('line 0');
    expect(out?.content[0]?.text).toContain('line 3999');
    expect(roleResultContent('bash', {}, [{ type: 'text', text: 'ok' }], false)).toBeUndefined();
  });
});
