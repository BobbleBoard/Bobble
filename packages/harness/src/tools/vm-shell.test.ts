import { describe, expect, it } from 'vitest';
import { alsoFoldersSentence } from '../prompt/capability-prompt.js';
import { compactPrompt, minimalPrompt } from '../prompt/compact-prompt.js';
import { inVm, vmPromptSentence, vmShellConfig, withVmRoots } from './vm-shell.js';

const VM = { BOBBLE_VM_SHELL: '/x/bobble-vm', BOBBLE_VM_CONTROL: '/Users/x/.bobble/vm.sock' };

describe('commands in the sandbox computer (vm-shell)', () => {
  it('only when the app handed over both the shell and the control line', () => {
    expect(inVm(VM)).toBe(true);
    expect(inVm({ BOBBLE_VM_SHELL: '/x/bobble-vm' })).toBe(false);
    expect(inVm({})).toBe(false);
  });
  it('the shell becomes `bobble-vm exec -c`', () => {
    expect(vmShellConfig(VM)).toEqual({ shell: '/x/bobble-vm', args: ['exec', '-c'] });
    expect(vmShellConfig({})).toBeNull();
  });
  it('each command carries its folders, absolute and once', () => {
    const env = withVmRoots({ PATH: '/bin' }, ['/Users/x/site', '/Users/x/site', 'rel'], VM);
    expect(JSON.parse(env.BOBBLE_VM_ROOTS ?? '[]')).toEqual(['/Users/x/site']);
    expect(env.BOBBLE_VM_CONTROL).toBe(VM.BOBBLE_VM_CONTROL);
    expect(withVmRoots({ PATH: '/bin' }, ['/a'], {})).toEqual({ PATH: '/bin' });
  });
  it('the prompt says where commands run, only when they do', () => {
    expect(vmPromptSentence(VM)).toMatch(/Linux computer of their own/);
    expect(vmPromptSentence({})).toBe('');
  });
  it('in the VM the added folders are named by their whole path (its ~ is not the Mac’s)', () => {
    expect(alsoFoldersSentence(['/Users/x/site'], '/Users/x', true)).toContain('`~/site`');
    expect(alsoFoldersSentence(['/Users/x/site'], '/Users/x', false)).toContain('`/Users/x/site`');
  });
  it('the compact prompt keeps the sentence', () => {
    const full = `Current date: today\nthe chat's working folder \`site\`. Every path…${vmPromptSentence(VM)}\n`;
    expect(compactPrompt(full)).toContain('Commands run in a Linux computer of their own');
    expect(compactPrompt(full)).toContain('sandbox-desktop group.');
    expect(compactPrompt('Current date: today\n')).not.toContain('Linux');
  });
  it('the minimal prompt (the default) keeps it too, with the screen as its own command', () => {
    const cmds = '  browser — drive a browser\n  sandbox — its desktop\n';
    const full = `Current date: today\n${cmds}the chat's working folder \`site\`. Every path…${vmPromptSentence(VM).replace('`sandbox_screen`', '`sandbox screen`')}\n`;
    const p = minimalPrompt(full);
    expect(p).toContain('Commands run in a Linux computer of their own');
    expect(p).toContain("sandbox (the sandbox computer's own Linux desktop, with Firefox)");
    expect(p).toContain("anything on the sandbox computer's screen");
    const off = minimalPrompt(`Current date: today\n  browser — drive a browser\n`);
    expect(off).not.toContain('Linux');
    expect(off).not.toContain('sandbox');
  });
});
