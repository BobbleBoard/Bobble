// @vitest-environment jsdom
/**
 * ONE "Activity" tab — the decision, and the persistence.
 *
 * Three things are worth a test here and they are exactly the three the user named:
 *
 *  1. WHAT THE TAB BECOMES. The newest tool call decides, across kinds, so a
 *     file written after a command shows the file and a command run after that
 *     shows the terminal again. Deciding "file, else terminal" pins the tab to
 *     whichever came first, which is the bug this replaces.
 *  2. WHICH BASH IS BASH. `ls -la` is a terminal; `mac snapshot` is the mac tool
 *     wearing a command and must never open one.
 *  3. THAT NOTHING IS LOST. The terminal is every command the thread has run, so
 *     `ls -la` and its output stay above the next command as that one is typed —
 *     and the mirror text only ever GROWS, which is what lets the xterm append
 *     instead of resetting (native-surfaces' #writeMirror).
 *
 * Driven against a REAL CanvasController, so "it morphs in place" is checked as
 * the tab count and the tab id rather than as an intention.
 */
import { CanvasController } from '@bobble/canvas';
import type { ChatMsg, ContentBlock, ToolResultMsg } from '@bobble/engine';
import { describe, expect, it } from 'vitest';
import {
  ACTIVITY_TAB_KEY,
  ACTIVITY_TITLE,
  activityMirrorText,
  activitySpec,
  detectActivity,
  morphActivityTab,
  SANDBOX_DESKTOP_LABEL,
} from './activity-routing';
import { plainMirrorText } from './agent-surfaces';

type ToolCall = Extract<ContentBlock, { type: 'toolCall' }>;

const call = (id: string, name: string, args: Record<string, unknown>): ToolCall => ({
  type: 'toolCall',
  id,
  name,
  arguments: args,
});
const streamingCall = (id: string, name: string, argsText: string): ToolCall => ({
  type: 'toolCall',
  id,
  name,
  arguments: {},
  argsText,
});
const assistant = (id: string, blocks: ContentBlock[]): ChatMsg =>
  ({ kind: 'assistant', id, blocks, timestamp: 0, isStreaming: false }) as ChatMsg;
const result = (id: string, text: string): ToolResultMsg => ({
  kind: 'toolResult',
  id: `tr-${id}`,
  toolCallId: id,
  toolName: 'bash',
  text,
  isError: false,
  timestamp: 0,
});
const user = (id: string): ChatMsg =>
  ({ kind: 'user', id, text: 'go', timestamp: 0 }) as unknown as ChatMsg;

const CWD = '/Users/user/proj';

describe('detectActivity — which bash is bash', () => {
  it('collects a real shell command', () => {
    const stream = detectActivity(
      [assistant('a1', [call('c1', 'bash', { command: 'ls -la' })]), result('c1', 'total 8')],
      {},
      CWD,
    );
    expect(stream.commands).toEqual([
      {
        callId: 'c1',
        command: 'ls -la',
        output: 'total 8',
        running: false,
        failed: false,
        executing: false,
      },
    ]);
    expect(stream.focus?.kind).toBe('terminal');
  });

  it('ignores a registered CLI tool invoked as a command', () => {
    const stream = detectActivity(
      [
        assistant('a1', [call('c1', 'bash', { command: 'media generate image "a fox"' })]),
        result('c1', 'wrote /tmp/fox.png'),
      ],
      {},
      CWD,
    );
    expect(stream.commands).toEqual([]);
    expect(stream.focus).toBeUndefined();
  });

  it('marks a command with no result yet as running, and shows partial output', () => {
    const stream = detectActivity(
      [assistant('a1', [call('c1', 'bash', { command: 'npm run build' })])],
      { c1: 'vite v7…' },
      CWD,
    );
    expect(stream.commands[0]).toEqual({
      callId: 'c1',
      command: 'npm run build',
      output: 'vite v7…',
      running: true,
      failed: false,
      executing: false,
    });
  });

  it('knows when a running command is executing (its Enter has been pressed)', () => {
    const msgs = [assistant('a1', [call('c1', 'bash', { command: 'npm run build' })])];
    expect(detectActivity(msgs, {}, CWD).commands[0]?.executing).toBe(false);
    expect(detectActivity(msgs, {}, CWD, { executing: ['c1'] }).commands[0]?.executing).toBe(true);
    // The mirror text closes the line the moment it is executing.
    const typing = activityMirrorText(detectActivity(msgs, {}, CWD).commands, CWD);
    const entered = activityMirrorText(
      detectActivity(msgs, {}, CWD, { executing: ['c1'] }).commands,
      CWD,
    );
    expect(typing.endsWith('\n')).toBe(false);
    expect(entered.endsWith('\n')).toBe(true);
    expect(entered.startsWith(typing)).toBe(true);
  });

  it('shows a command while its arguments are still streaming', () => {
    // The user: the previous output stays visible "above this next one AS IT'S BEING
    // TYPED" — which only means anything if a half-arrived command is shown.
    const stream = detectActivity(
      [assistant('a1', [streamingCall('c1', 'bash', '{"command": "git sta')])],
      {},
      CWD,
    );
    expect(stream.commands[0]?.command).toBe('git sta');
    expect(stream.commands[0]?.running).toBe(true);
  });
});

describe('detectActivity — when the turn is over, a look is not the work', () => {
  /* m03 in the canvas assessment: the page was in the tab, the user asked for a
   * change, the model edited index.html and ran `cat index.html` — and the tab
   * showed the cat output for good. */
  const messages: ChatMsg[] = [
    user('u1'),
    assistant('a1', [
      call('c1', 'edit', { path: 'site/index.html', oldText: 'Count', newText: 'Clicks' }),
    ]),
    result('c1', 'ok'),
    assistant('a2', [call('c2', 'bash', { command: 'cat site/index.html' })]),
    result('c2', '<html>…'),
  ];

  it('while the model works, newest still wins — the cat shows', () => {
    const stream = detectActivity(messages, {}, CWD, { settled: false });
    expect(stream.focus?.kind).toBe('terminal');
  });

  it('once settled, a trailing look-only command gives way to what was made', () => {
    const stream = detectActivity(messages, {}, CWD, { settled: true });
    expect(stream.focus?.kind).toBe('file');
    expect(stream.focus?.kind === 'file' && stream.focus.write.path).toBe(`${CWD}/site/index.html`);
    // …and the cat is still in the terminal's scrollback.
    expect(stream.commands.map((c) => c.command)).toEqual(['cat site/index.html']);
  });

  it('a trailing command that DOES something keeps the terminal', () => {
    const stream = detectActivity(
      [
        ...messages,
        assistant('a3', [call('c3', 'bash', { command: 'npm run build' })]),
        result('c3', 'built'),
      ],
      {},
      CWD,
      { settled: true },
    );
    expect(stream.focus?.kind).toBe('terminal');
  });

  it('a look with nothing made before it stays a look', () => {
    const stream = detectActivity(
      [assistant('a1', [call('c1', 'bash', { command: 'ls -la' })]), result('c1', 'a b')],
      {},
      CWD,
      { settled: true },
    );
    expect(stream.focus?.kind).toBe('terminal');
  });
});

describe('detectActivity — newest wins, across kinds', () => {
  const messages: ChatMsg[] = [
    assistant('a1', [call('c1', 'bash', { command: 'ls -la' })]),
    result('c1', 'a.ts\nb.ts'),
    assistant('a2', [call('c2', 'write', { path: 'notes.md', content: '# notes' })]),
    result('c2', 'ok'),
    assistant('a3', [call('c3', 'bash', { command: 'git status' })]),
    result('c3', 'clean'),
  ];

  it('is the terminal when a command ran last', () => {
    const stream = detectActivity(messages, {}, CWD);
    expect(stream.focus?.kind).toBe('terminal');
    expect(stream.focus?.kind === 'terminal' && stream.focus.command.command).toBe('git status');
  });

  it('is the file when the write came last', () => {
    const stream = detectActivity(messages.slice(0, 4), {}, CWD);
    expect(stream.focus?.kind).toBe('file');
    expect(stream.focus?.kind === 'file' && stream.focus.write.path).toBe(`${CWD}/notes.md`);
  });

  it('is the browser when a browser call came last', () => {
    const stream = detectActivity(
      [...messages, assistant('a4', [call('c4', 'browser_navigate', { url: 'https://ex.com/x' })])],
      {},
      CWD,
    );
    expect(stream.focus?.kind).toBe('browser');
    expect(stream.focus?.kind === 'browser' && stream.focus.label).toBe('ex.com');
  });

  /*
   * The user (2026-09-21), after a Desmos run in tool-CLI mode: "the activity panel
   * doesn't focus the working browser tab it shows a terminal actually
   * executing the browser snapshot command, and then doesn't show the user
   * anything for the actual browser actions". The whole run was `bash` lines —
   * `open <url>` (which the wrapper turns into a visit), `browser snapshot`,
   * `browser click 4` — and none of them counted as browsing here.
   */
  it('is the browser when the browser call came as a CLI line — and `open <url>` is one', () => {
    const opened = detectActivity(
      [
        ...messages,
        assistant('a4', [
          call('c4', 'bash', { command: 'open https://www.desmos.com/calculator' }),
        ]),
        result('c4', 'Opening it in the app own browser instead (browser navigate).'),
      ],
      {},
      CWD,
    );
    expect(opened.focus?.kind).toBe('browser');
    expect(opened.focus?.kind === 'browser' && opened.focus.label).toBe('www.desmos.com');
    // Not a shell line for the scrollback either: it was a visit.
    expect(opened.commands.map((c) => c.command)).toEqual(['ls -la', 'git status']);

    for (const [command, label] of [
      ['browser snapshot', 'Reading the page'],
      ['browser click 4', 'Clicking'],
      ['browser type 14 --text "x^2 + y^2 = 1" --submit true', 'Typing'],
      ['browser navigate https://www.geogebra.org/calculator', 'www.geogebra.org'],
      ['browser key t', 'Typing'],
    ] as const) {
      const stream = detectActivity(
        [...messages, assistant('a4', [call('c4', 'bash', { command })])],
        {},
        CWD,
      );
      expect(stream.focus?.kind, command).toBe('browser');
      expect(stream.focus?.kind === 'browser' && stream.focus.label, command).toBe(label);
    }
    // Reading the browser's guide is not browsing.
    const help = detectActivity(
      [...messages, assistant('a4', [call('c4', 'bash', { command: 'browser --help' })])],
      {},
      CWD,
    );
    expect(help.focus?.kind).toBe('terminal');
  });

  it('gives a redirect write to the FILE, not to the command that wrote it', () => {
    const stream = detectActivity(
      [assistant('a1', [call('c1', 'bash', { command: 'echo hi > notes.md' })]), result('c1', '')],
      {},
      CWD,
    );
    // The command is still in the scrollback; the tab shows the file.
    expect(stream.commands).toHaveLength(1);
    expect(stream.focus?.kind).toBe('file');
  });

  it('has no focus at all before anything happened', () => {
    expect(detectActivity([user('u1')], {}, CWD).focus).toBeUndefined();
  });

  /*
   * The user (2026-09-13): "activity tab should be computer use page if the latest
   * command is something like 'mac snapshot'". Both spellings of the call, and
   * the manual is not driving.
   */
  it('is computer use when the model drives an app — `mac …` through bash, or a mac_ tool', () => {
    const cli = detectActivity(
      [...messages, assistant('a4', [call('c4', 'bash', { command: 'mac snapshot' })])],
      {},
      CWD,
    );
    expect(cli.focus?.kind).toBe('computer-use');
    expect(cli.focus?.kind === 'computer-use' && cli.focus.label).toBe('mac snapshot');
    // Not a shell line: the terminal's scrollback does not grow.
    expect(cli.commands.map((c) => c.command)).toEqual(['ls -la', 'git status']);

    const chrome = detectActivity(
      [...messages, assistant('a4', [call('c4', 'bash', { command: 'chrome tabs' })])],
      {},
      CWD,
    );
    expect(chrome.focus?.kind).toBe('computer-use');

    const tool = detectActivity(
      [...messages, assistant('a4', [call('c4', 'mac_click', { ref: 'e12' })])],
      {},
      CWD,
    );
    expect(tool.focus?.kind).toBe('computer-use');
    expect(tool.focus?.kind === 'computer-use' && tool.focus.label).toBe('mac click');
  });

  it('the sandbox computer’s desktop is the computer-use surface, labelled as the sandbox', () => {
    const messages = [user('u1')];
    const tool = detectActivity(
      [...messages, assistant('a1', [call('c1', 'sandbox_screen', { action: 'screenshot' })])],
      {},
      CWD,
    );
    expect(tool.focus?.kind === 'computer-use' && tool.focus.label).toBe(SANDBOX_DESKTOP_LABEL);
    const cli = detectActivity(
      [
        ...messages,
        assistant('a1', [
          call('c1', 'bash', { command: 'sandbox screen --action click --x 4 --y 5' }),
        ]),
      ],
      {},
      CWD,
    );
    expect(cli.focus?.kind === 'computer-use' && cli.focus.label).toBe(SANDBOX_DESKTOP_LABEL);
    expect(activitySpec(tool, CWD)?.subtitle).toBe(SANDBOX_DESKTOP_LABEL);
  });

  it('reading the manual (`mac --help`, bare `mac`) is not driving anything', () => {
    for (const command of ['mac --help', 'mac', 'mac -h']) {
      const stream = detectActivity(
        [...messages, assistant('a4', [call('c4', 'bash', { command })])],
        {},
        CWD,
      );
      expect(stream.focus?.kind, command).toBe('terminal');
    }
  });

  it('goes back to the terminal when a shell command comes after the mac call, and returns for the next one', () => {
    const drove = assistant('a4', [call('c4', 'bash', { command: 'mac click e12' })]);
    const then = [
      ...messages,
      drove,
      result('c4', 'clicked'),
      assistant('a5', [call('c5', 'bash', { command: 'ls' })]),
      result('c5', 'a.ts'),
    ];
    expect(detectActivity(then, {}, CWD).focus?.kind).toBe('terminal');
    // Settled, the trailing `ls` is a look: the monitor is what was being done.
    expect(detectActivity(then, {}, CWD, { settled: true }).focus?.kind).toBe('computer-use');
    const again = [...then, assistant('a6', [call('c6', 'bash', { command: 'mac type "hi"' })])];
    expect(detectActivity(again, {}, CWD).focus?.kind).toBe('computer-use');
  });
});

describe('detectActivity — a refused write is not a file', () => {
  it('yields no surface at all once the only write in the turn has failed', () => {
    // While the write streams, the tab shows it…
    const streaming = detectActivity(
      [
        assistant('a1', [
          call('w1', 'write', { path: '/Users/user/Pictures/fox.png', content: '<html>' }),
        ]),
      ],
      {},
      CWD,
    );
    expect(streaming.focus?.kind).toBe('file');
    // …and once the guard has refused it there is nothing to show: the hook
    // closes a file Activity tab in that state (SEEN: the refused HTML stayed up
    // under "Pictures › fox-test › fox-storybook.png" and the model read the
    // canvas report as success).
    const refused = detectActivity(
      [
        assistant('a1', [
          call('w1', 'write', { path: '/Users/user/Pictures/fox.png', content: '<html>' }),
        ]),
        { ...result('w1', 'Not written: fox.png is a picture'), toolName: 'write', isError: true },
      ],
      {},
      CWD,
      { settled: true },
    );
    expect(refused.focus).toBeUndefined();
    expect(activitySpec(refused, CWD)).toBeUndefined();
  });
});

describe('activityMirrorText — nothing is lost', () => {
  const ls = { callId: 'c1', command: 'ls -la', output: '', running: true, failed: false };

  it('keeps every command, oldest first', () => {
    const text = activityMirrorText(
      [
        { ...ls, output: 'total 8\na.ts', running: false },
        { callId: 'c2', command: 'git status', output: '', running: true, failed: false },
      ],
      CWD,
    );
    expect(text).toContain('ls -la');
    expect(text).toContain('total 8');
    expect(text.indexOf('ls -la')).toBeLessThan(text.indexOf('git status'));
  });

  it('names the working directory in the prompt, not a bare $', () => {
    expect(plainMirrorText(activityMirrorText([ls], CWD))).toContain('bobble proj $ ls -la');
  });

  it('ONLY GROWS as output arrives — the xterm appends instead of resetting', () => {
    const running = activityMirrorText([ls], CWD);
    const done = activityMirrorText([{ ...ls, output: 'total 8', running: false }], CWD);
    expect(done.startsWith(running)).toBe(true);
  });

  it('ONLY GROWS when the next command starts being typed', () => {
    const before = activityMirrorText([{ ...ls, output: 'total 8', running: false }], CWD);
    const after = activityMirrorText(
      [
        { ...ls, output: 'total 8', running: false },
        { callId: 'c2', command: 'git st', output: '', running: true, failed: false },
      ],
      CWD,
    );
    expect(after.startsWith(before)).toBe(true);
    expect(after).toContain('git st');
  });
});

describe('activitySpec', () => {
  it('always keeps the name "Activity" and puts the detail in the subtitle', () => {
    const stream = detectActivity(
      [assistant('a1', [call('c1', 'bash', { command: 'git status --short' })])],
      {},
      CWD,
    );
    const spec = activitySpec(stream, CWD);
    expect(spec?.title).toBe(ACTIVITY_TITLE);
    expect(spec?.key).toBe(ACTIVITY_TAB_KEY);
    expect(spec?.kind).toBe('terminal');
    expect(spec?.subtitle).toBe('git status --short');
    expect(spec?.data?.mirror).toBe(true);
  });

  it('points a file spec at the path, with a breadcrumb under the project', () => {
    const stream = detectActivity(
      [assistant('a1', [call('c1', 'write', { path: 'src/app.ts', content: 'x' })])],
      {},
      CWD,
    );
    const spec = activitySpec(stream, CWD);
    expect(spec?.kind).toBe('file');
    expect(spec?.filePath).toBe(`${CWD}/src/app.ts`);
    expect(spec?.subtitle).toBe('app.ts');
    expect(spec?.breadcrumb).toEqual(['proj', 'src', 'app.ts']);
    expect(spec?.streaming).toBe(true); // no result yet
  });

  it('caps the breadcrumb at its tail — a rail cannot read nine ellipses', () => {
    const stream = detectActivity(
      [assistant('a1', [call('c1', 'write', { path: '/var/folders/T/pd-home-x/proj/notes.md' })])],
      {},
      undefined,
    );
    expect(activitySpec(stream, undefined)?.breadcrumb).toEqual(['pd-home-x', 'proj', 'notes.md']);
  });

  it('shows a finished binary write as its own modality, not as mojibake', () => {
    const stream = detectActivity(
      [
        assistant('a1', [call('c1', 'write', { path: 'out/chart.png', content: 'x' })]),
        result('c1', 'ok'),
      ],
      {},
      CWD,
    );
    const spec = activitySpec(stream, CWD);
    expect(spec?.kind).toBe('image');
    expect(spec?.mediaType).toBe('PNG');
  });

  it('has nothing to say before the first tool call', () => {
    expect(activitySpec({ commands: [] }, CWD)).toBeUndefined();
  });
});

describe('morphActivityTab — one tab, morphing in place', () => {
  const specFor = (messages: ChatMsg[]) => {
    const spec = activitySpec(detectActivity(messages, {}, CWD), CWD);
    if (spec === undefined) throw new Error('no spec');
    return spec;
  };

  it('creates the tab once and then never adds another', () => {
    const c = new CanvasController();
    const first = morphActivityTab(
      c,
      specFor([assistant('a1', [call('c1', 'bash', { command: 'ls -la' })])]),
    );
    expect(first.created).toBe(true);

    const second = morphActivityTab(
      c,
      specFor([
        assistant('a1', [call('c1', 'bash', { command: 'ls -la' })]),
        result('c1', 'total 8'),
        assistant('a2', [call('c2', 'write', { path: 'notes.md', content: 'hi' })]),
      ]),
    );
    expect(second.created).toBe(false);
    // SAME id — that is what keeps the xterm and any native view alive.
    expect(second.id).toBe(first.id);
    expect(c.getState().tabs).toHaveLength(1);
    expect(c.getState().tabs[0]?.kind).toBe('file');
    expect(c.getState().tabs[0]?.title).toBe(ACTIVITY_TITLE);
  });

  it('a computer-use tab is the Activity tab, and leaving it drops the feed', () => {
    const c = new CanvasController();
    const feed = { marker: 'feed' } as unknown as NonNullable<
      ReturnType<typeof specFor>['macMonitor']
    >;
    const drove = specFor([assistant('a1', [call('c1', 'bash', { command: 'mac snapshot' })])]);
    expect(drove.kind).toBe('computer-use');
    expect(drove.title).toBe(ACTIVITY_TITLE);
    const made = morphActivityTab(c, { ...drove, macMonitor: feed });
    expect(made.created).toBe(true);
    expect(c.getState().tabs[0]?.macMonitor).toBe(feed);

    morphActivityTab(
      c,
      specFor([
        assistant('a1', [call('c1', 'bash', { command: 'mac snapshot' })]),
        result('c1', 'ok'),
        assistant('a2', [call('c2', 'bash', { command: 'ls -la' })]),
      ]),
    );
    const tab = c.getState().tabs[0];
    expect(tab?.kind).toBe('terminal');
    expect(tab?.macMonitor).toBeUndefined();
    expect(c.getState().tabs).toHaveLength(1);
  });

  it('drops what the previous surface left behind when the kind changes', () => {
    const c = new CanvasController();
    morphActivityTab(c, specFor([assistant('a1', [call('c1', 'bash', { command: 'ls -la' })])]));
    expect(c.getState().tabs[0]?.data?.mirrorText).toBeTypeOf('string');

    morphActivityTab(
      c,
      specFor([
        assistant('a1', [call('c1', 'bash', { command: 'ls -la' })]),
        result('c1', 'total 8'),
        assistant('a2', [call('c2', 'write', { path: 'notes.md', content: 'hi' })]),
      ]),
    );
    const tab = c.getState().tabs[0];
    expect(tab?.kind).toBe('file');
    // No mirror riding along on a file tab, and no stale content.
    expect(tab?.data).toBeUndefined();
    expect(tab?.artifact).toBeUndefined();
    expect(tab?.filePath).toBe(`${CWD}/notes.md`);
  });

  it('re-points a file tab at a DIFFERENT file without showing the old contents', () => {
    const c = new CanvasController();
    const messages: ChatMsg[] = [
      assistant('a1', [call('c1', 'write', { path: 'a.md', content: 'AAA' })]),
      result('c1', 'ok'),
    ];
    morphActivityTab(c, specFor(messages));
    const id = c.getState().tabs[0]?.id ?? '';
    c.updateTab(id, {
      artifact: { id: 'x', content: { kind: 'markdown', text: 'AAA' } },
    });

    morphActivityTab(
      c,
      specFor([
        ...messages,
        assistant('a2', [call('c2', 'write', { path: 'b.md', content: 'BBB' })]),
      ]),
    );
    const tab = c.getState().tabs[0];
    expect(tab?.filePath).toBe(`${CWD}/b.md`);
    expect(tab?.artifact).toBeUndefined();
  });

  it('THE SCROLLBACK SURVIVES a morph away and back', () => {
    // The user: "if it runs ls -la we get shown the result there then it writes a
    // file, then it runs some other terminal command we still see above this
    // next one … the ls -la output and command from before."
    const c = new CanvasController();
    const step1: ChatMsg[] = [
      assistant('a1', [call('c1', 'bash', { command: 'ls -la' })]),
      result('c1', 'total 8\na.ts'),
    ];
    morphActivityTab(c, specFor(step1));

    const step2: ChatMsg[] = [
      ...step1,
      assistant('a2', [call('c2', 'write', { path: 'notes.md', content: 'hi' })]),
      result('c2', 'ok'),
    ];
    morphActivityTab(c, specFor(step2));
    expect(c.getState().tabs[0]?.kind).toBe('file');

    const step3: ChatMsg[] = [
      ...step2,
      assistant('a3', [call('c3', 'bash', { command: 'git st' })]),
    ];
    morphActivityTab(c, specFor(step3));
    const mirror = c.getState().tabs[0]?.data?.mirrorText as string;
    expect(mirror).toContain('ls -la');
    expect(mirror).toContain('total 8');
    expect(mirror).toContain('git st');
    expect(mirror.indexOf('total 8')).toBeLessThan(mirror.indexOf('git st'));
    expect(c.getState().tabs).toHaveLength(1);
  });

  it('a quiet tick commits nothing (no re-render storm, no #185 shape)', () => {
    const c = new CanvasController();
    const messages: ChatMsg[] = [
      assistant('a1', [call('c1', 'bash', { command: 'ls -la' })]),
      result('c1', 'total 8'),
    ];
    morphActivityTab(c, specFor(messages));
    const before = c.getState();
    morphActivityTab(c, specFor(messages));
    expect(c.getState()).toBe(before);
  });
});

describe('detectActivity — a chained CLI line is its tool, never a terminal (the user, 2026-10-20)', () => {
  /*
   * "when commands contain && <custom eg. browser find> it shows the terminal
   * still and not the browser … the user should never be shown results to
   * these in the terminal and they should never appear as terminal tools."
   */
  const afterLs = [
    assistant('a1', [call('c1', 'bash', { command: 'ls -la' })]),
    result('c1', 'total 8'),
  ];

  it.each([
    'cd wordle-clone && browser find "Play"',
    'browser snapshot 2>&1 | head -30',
    'browser click 2 2>&1 | head -2; browser click 3 2>&1 | head -2',
    'cd wordle-clone && browser read "#board"',
    'sleep 1 && browser read',
    'PAGER=cat browser snapshot 2>&1 | grep -i button',
    'echo building && ls > /dev/null && browser navigate http://127.0.0.1:8000/two',
    'npm run build && browser navigate localhost:3000',
  ])('%s → the browser, and no terminal entry', (command) => {
    const stream = detectActivity(
      [...afterLs, assistant('a2', [call('c2', 'bash', { command })]), result('c2', 'ok')],
      {},
      CWD,
    );
    expect(stream.focus?.kind).toBe('browser');
    expect(stream.commands.map((c) => c.command)).toEqual(['ls -la']);
  });

  it('a `web fetch … || echo failed` leaves the canvas where it was and is no terminal', () => {
    const stream = detectActivity(
      [
        ...afterLs,
        assistant('a2', [call('c2', 'bash', { command: 'browser navigate http://x/' })]),
        result('c2', 'Navigated'),
        assistant('a3', [
          call('c3', 'bash', { command: 'web fetch "http://x/two" 2>&1 || echo failed' }),
        ]),
        result('c3', '# Second page'),
      ],
      {},
      CWD,
    );
    expect(stream.focus?.kind).toBe('browser');
    expect(stream.commands).toHaveLength(1);
  });

  it('names the site the line went to, from any of its commands', () => {
    const command = 'browser navigate https://example.com/a && browser snapshot | head';
    const stream = detectActivity([assistant('a1', [call('c1', 'bash', { command })])], {}, CWD);
    expect(stream.focus).toMatchObject({ kind: 'browser', label: 'example.com' });
  });

  it('a pure shell chain is still the terminal — the control', () => {
    const command = 'cd wordle-clone && echo "browser navigate is just words here" && pwd';
    const stream = detectActivity(
      [assistant('a1', [call('c1', 'bash', { command })]), result('c1', 'x')],
      {},
      CWD,
    );
    expect(stream.focus?.kind).toBe('terminal');
  });

  it('flashes no terminal while `cd x && browser …` is still being typed', () => {
    for (const partial of [
      '{"command": "cd wordle-clone && ',
      '{"command": "cd wordle-clone && bro',
    ]) {
      const stream = detectActivity(
        [...afterLs, assistant('a2', [streamingCall('c2', 'bash', partial)])],
        {},
        CWD,
      );
      expect(
        stream.commands.map((c) => c.command),
        partial,
      ).toEqual(['ls -la']);
    }
    const typed = detectActivity(
      [
        ...afterLs,
        assistant('a2', [
          streamingCall('c2', 'bash', '{"command": "cd wordle-clone && browser read \\"#bo'),
        ]),
      ],
      {},
      CWD,
    );
    expect(typed.focus?.kind).toBe('browser');
  });

  it('a half-typed shell line does not pull the tab off the page — a mixed line may end in ours', () => {
    const onPage = [
      assistant('a1', [call('c1', 'bash', { command: 'browser navigate http://x/' })]),
      result('c1', 'Navigated'),
    ];
    const typing = detectActivity(
      [
        ...onPage,
        assistant('a2', [streamingCall('c2', 'bash', '{"command": "echo building && ls ')]),
      ],
      {},
      CWD,
    );
    expect(typing.focus?.kind).toBe('browser');
    // Whole, and none of ours in it: now it is the terminal's.
    const whole = detectActivity(
      [...onPage, assistant('a2', [call('c2', 'bash', { command: 'echo building && ls' })])],
      {},
      CWD,
    );
    expect(whole.focus?.kind).toBe('terminal');
  });

  it('a mac command anywhere in the line is computer use', () => {
    const command = 'sleep 1 && mac snapshot Notes';
    const stream = detectActivity([assistant('a1', [call('c1', 'bash', { command })])], {}, CWD);
    expect(stream.focus).toMatchObject({ kind: 'computer-use', label: 'mac snapshot' });
  });
});

describe('a call is read once, and again when it changes', () => {
  /*
   * The tab is decided on every change to the thread (a hundred a second while a
   * reply streams), so each call's class is kept by the call. A kept class must
   * never outlive the call it was read from.
   */
  it('reads a streamed line again as its arguments arrive', () => {
    const typing = streamingCall('c1', 'bash', '{"command": "gi');
    expect(detectActivity([assistant('a1', [typing])]).focus).toBeUndefined();
    // The store replaces the block as the arguments arrive.
    const typed = { ...typing, argsText: '{"command": "git sta' };
    expect(detectActivity([assistant('a1', [typed])]).focus?.kind).toBe('terminal');
    const done = call('c1', 'bash', { command: 'git status' });
    const twice = [assistant('a1', [done])];
    expect(detectActivity(twice)).toEqual(detectActivity(twice));
  });

  it('notices a block changed in place', () => {
    const block = streamingCall('c1', 'bash', '{"command": "gi');
    const thread = [assistant('a1', [block])];
    expect(detectActivity(thread).focus).toBeUndefined();
    block.argsText = '{"command": "browser navigate https://example.com"';
    expect(detectActivity(thread).focus?.kind).toBe('browser');
  });
});
