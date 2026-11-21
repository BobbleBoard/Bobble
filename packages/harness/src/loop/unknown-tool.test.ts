import { describe, expect, it } from 'vitest';
import { unknownToolEnd, unknownToolNudge } from './unknown-tool.js';

const COMMANDS = ['tools', 'coordinate', 'media', 'machine', 'file'];
const asked = { role: 'user', content: 'make a sorted linked list in python' };

describe('unknownToolEnd', () => {
  it('names the command behind the plain-words error (MEASURED: Inkling-2-Mini, `coordinate`)', () => {
    const end = unknownToolEnd(
      [
        asked,
        {
          role: 'assistant',
          stopReason: 'error',
          errorMessage:
            'The model asked for a tool that does not exist ("coordinate"), and the server stopped the reply. Please try again.',
        },
      ],
      COMMANDS,
    );
    expect(end).toEqual({ name: 'coordinate', command: 'coordinate' });
    expect(unknownToolNudge(end ?? { name: '', command: null })).toMatch(
      /`coordinate` is a command — run it with your bash tool/,
    );
  });

  it('reads the raw server words too, and a token piece that starts a command', () => {
    const end = unknownToolEnd(
      [
        asked,
        {
          role: 'assistant',
          stopReason: 'error',
          errorMessage:
            'got exception: Unexpected empty grammar stack after accepting piece: coord (86912)',
        },
      ],
      COMMANDS,
    );
    expect(end).toEqual({ name: 'coord', command: 'coordinate' });
  });

  it('says there is no such tool when the name is not one of ours', () => {
    const end = unknownToolEnd(
      [
        asked,
        {
          role: 'assistant',
          stopReason: 'error',
          errorMessage: 'Unexpected empty grammar stack after accepting piece: python',
        },
      ],
      COMMANDS,
    );
    expect(end).toEqual({ name: 'python', command: null });
    expect(unknownToolNudge(end ?? { name: '', command: null })).toMatch(
      /a tool named `python`, and there is none/,
    );
  });

  it('leaves every other ending alone, a stopped turn included', () => {
    const errorTurn = (stopReason: string, errorMessage: string) => [
      asked,
      { role: 'assistant', stopReason, errorMessage },
    ];
    expect(unknownToolEnd(errorTurn('error', 'fetch failed'), COMMANDS)).toBeNull();
    expect(
      unknownToolEnd(
        errorTurn('aborted', 'empty grammar stack after accepting piece: coordinate'),
        COMMANDS,
      ),
    ).toBeNull();
    expect(unknownToolEnd([asked, { role: 'assistant', stopReason: 'stop' }], COMMANDS)).toBeNull();
  });
});
