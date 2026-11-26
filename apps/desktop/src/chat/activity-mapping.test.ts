/**
 * Unit coverage for the pure THEME 3 mapping: the chain GROUPING RULE
 * (segmentBlocks), tool→kind classification, and the per-kind step data
 * (bash command+output, edit diff, read preview, media opensInCanvas + tabSpec).
 */
import type { AssistantMsg, ContentBlock, ToolResultMsg } from '@bobble/engine';
import { summarizeActivity } from '@bobble/ui';
import { describe, expect, it } from 'vitest';
// The harness SOURCE module, not the barrel — promotion.ts → org-chart.ts has
// no imports at all, so this stays node/browser-safe (see auto-router.ts).
import { TALK_TO_MANAGER } from '../../../../packages/harness/src/corp/promotion';
import {
  chainRunningFlags,
  cleanThought,
  firstMediaUrl,
  type GroupSegment,
  generatedImageSrc,
  isEmptyThinking,
  isStoppedResult,
  mapThinkingStep,
  mapToolStep,
  reportedFacts,
  reportedOutputPath,
  resolveTool,
  segmentBlocks,
  segmentGroup,
  toolStepKind,
} from './activity-mapping';

type ToolCall = Extract<ContentBlock, { type: 'toolCall' }>;
type Thinking = Extract<ContentBlock, { type: 'thinking' }>;

const text = (t: string): ContentBlock => ({ type: 'text', text: t });
const think = (t: string): Thinking => ({ type: 'thinking', thinking: t });
const call = (id: string, name: string, args: Record<string, unknown>): ToolCall => ({
  type: 'toolCall',
  id,
  name,
  arguments: args,
});
const result = (id: string, out: string): ToolResultMsg => ({
  kind: 'toolResult',
  id,
  toolCallId: id,
  toolName: 'x',
  text: out,
  isError: false,
  timestamp: 0,
});

describe('segmentBlocks (grouping rule)', () => {
  it('coalesces consecutive thinking + tool calls into one chain, split by text', () => {
    const segments = segmentBlocks([
      text('Let me look.'),
      think('planning'),
      call('c1', 'bash', { command: 'ls' }),
      call('c2', 'edit', { path: 'a.txt' }),
      text('Done.'),
    ]);
    expect(segments.map((s) => s.kind)).toEqual(['text', 'chain', 'text']);
    const chain = segments[1];
    expect(chain?.kind).toBe('chain');
    if (chain?.kind === 'chain') expect(chain.blocks).toHaveLength(3);
  });

  it('renders a run of only thoughts (no tool call) as standalone thoughts', () => {
    const segments = segmentBlocks([think('just thinking'), text('answer')]);
    expect(segments.map((s) => s.kind)).toEqual(['thoughts', 'text']);
  });

  it('drops empty text blocks', () => {
    expect(segmentBlocks([text(''), call('c1', 'bash', {})]).map((s) => s.kind)).toEqual(['chain']);
  });

  it('an empty text block between two tool calls does not split the chain', () => {
    const segments = segmentBlocks([
      think('planning'),
      call('c1', 'bash', { command: 'ls' }),
      text(''),
      call('c2', 'edit', { path: 'a.txt' }),
    ]);
    expect(segments.map((s) => s.kind)).toEqual(['chain']);
  });

  it('a whitespace-only text block is not a boundary either (Qwen3.5 puts "\\n\\n" before its call)', () => {
    const segments = segmentBlocks([
      think('planning'),
      text('\n\n'),
      call('c1', 'bash', { command: 'ls' }),
      text('Done.'),
    ]);
    // One chain — the thought and the call it led to — then the answer; not a
    // bare "Thought" row, an empty paragraph and a second chain.
    expect(segments.map((s) => s.kind)).toEqual(['chain', 'text']);
    expect(
      segmentGroup([assistant('a1', [think('t'), text('\n\n'), call('c1', 'bash', {})])]).map(
        (s) => s.kind,
      ),
    ).toEqual(['chain']);
  });
});

const assistant = (id: string, blocks: ContentBlock[], streaming = false): AssistantMsg => ({
  kind: 'assistant',
  id,
  blocks,
  isStreaming: streaming,
  timestamp: 0,
});

describe('segmentGroup (A1 — inline artifact interleaving)', () => {
  it('splices an artifact BETWEEN the text before and after its fence', () => {
    const seg = segmentGroup([
      assistant('m1', [
        text('Before the drawing.\n\n```svg\n<svg><circle/></svg>\n```\n\nAfter the drawing.'),
      ]),
    ]);
    expect(seg.map((s) => s.kind)).toEqual(['text', 'artifact', 'text']);
    const [before, art, after] = seg;
    expect(before?.kind === 'text' && before.text).toBe('Before the drawing.');
    expect(after?.kind === 'text' && after.text).toBe('After the drawing.');
    if (art?.kind === 'artifact') {
      expect(art.artifact.id).toBe('m1-a0');
      expect(art.artifact.kind).toBe('svg');
    }
  });

  it('keeps artifact ids stable + sequential across the message (matches detection)', () => {
    const seg = segmentGroup([
      assistant('m1', [text('```svg\n<svg/>\n```\ntween\n```html\n<b>hi</b>\n```')]),
    ]);
    const ids = seg
      .filter((s): s is Extract<GroupSegment, { kind: 'artifact' }> => s.kind === 'artifact')
      .map((s) => s.artifact.id);
    expect(ids).toEqual(['m1-a0', 'm1-a1']);
  });

  it('a streamed text block that is only a written tool call does not end the chain', () => {
    // The chain must stay the LAST segment (so it stays live and unclamped)
    // while the model is typing its call into the content.
    const seg = segmentGroup([
      assistant('m1', [think('planning'), call('c1', 'bash', { command: 'ls' })]),
      assistant('m2', [text('<tool_call>{"name":"edit"')], true),
    ]);
    expect(seg.map((s) => s.kind)).toEqual(['chain']);
  });

  it('holds a written tool call back while the message streams, shows it settled', () => {
    // MiniCPM5 on the MLX engines types its call into the content. Streaming:
    // the prose before the opener shows, the markup does not (it becomes an
    // activity row when the provider makes it a real call). Settled with the
    // markup still there (rung 0 did not fire): shown as it is — honest.
    const written = 'On it.\n<function name="bash"><param name="command">ls</param>';
    const live = segmentGroup([assistant('m1', [text(written)], true)]);
    expect(live).toEqual([{ kind: 'text', text: 'On it.' }]);
    const onlyCall = segmentGroup([assistant('m1', [text('<tool_call>{"name":"bash"')], true)]);
    expect(onlyCall).toEqual([]);
    const settled = segmentGroup([assistant('m1', [text(written)])]);
    expect(settled[0]?.kind === 'text' && settled[0].text).toBe(written);
  });

  it('leaves a plain (non-artifact) code fence inside the markdown run', () => {
    const seg = segmentGroup([assistant('m1', [text('text\n```js\nconst x = 1;\n```')])]);
    expect(seg.map((s) => s.kind)).toEqual(['text']);
    expect(seg[0]?.kind === 'text' && seg[0].text).toContain('```js');
  });

  it('coalesces a tool chain across message boundaries while interleaving artifacts', () => {
    const seg = segmentGroup([
      assistant('m1', [text('Here:\n```svg\n<svg/>\n```'), call('c1', 'bash', { command: 'ls' })]),
      assistant('m2', [call('c2', 'edit', { path: 'a.txt' }), text('done')]),
    ]);
    // one chain spans c1 (m1) + c2 (m2); the svg stays inline before it.
    expect(seg.map((s) => s.kind)).toEqual(['text', 'artifact', 'chain', 'text']);
    const chain = seg[2];
    if (chain?.kind === 'chain') expect(chain.blocks).toHaveLength(2);
  });
});

describe('toolStepKind', () => {
  it('classifies tools by name', () => {
    expect(toolStepKind('bash')).toBe('bash');
    expect(toolStepKind('shell')).toBe('bash');
    expect(toolStepKind('str_replace_editor')).toBe('edit');
    expect(toolStepKind('write_file')).toBe('edit');
    expect(toolStepKind('web_search')).toBe('search');
    expect(toolStepKind('generate_image')).toBe('image');
    expect(toolStepKind('make_pdf')).toBe('pdf');
    expect(toolStepKind('read_file')).toBe('read');
    expect(toolStepKind('grep')).toBe('read');
  });

  it('classifies browser-use tools by verb (#17) — never the generic file read', () => {
    expect(toolStepKind('browser_navigate')).toBe('browser-navigate');
    expect(toolStepKind('browser_click')).toBe('browser-click');
    expect(toolStepKind('browser_type')).toBe('browser-type');
    expect(toolStepKind('browser_read')).toBe('browser-read');
    expect(toolStepKind('browser_snapshot')).toBe('browser-read');
    expect(toolStepKind('browser_scroll')).toBe('browser-click');
    expect(toolStepKind('playwright_goto')).toBe('browser-navigate');
    // A plain file read must stay a file read, not get diverted to a browser kind.
    expect(toolStepKind('read_file')).toBe('read');
  });
});

describe('resolveTool (R14 registry — each tool its own kind, neutral fallback)', () => {
  it('classifies the first-party builtins to their OWN kinds (not "read")', () => {
    expect(toolStepKind('tool_search')).toBe('tool-search');
    expect(toolStepKind('python_run')).toBe('python');
    expect(toolStepKind('run_python')).toBe('python');
    expect(toolStepKind('web_search')).toBe('search');
    // The magnifier-over-tools search is NOT the web search.
    expect(toolStepKind('tool_search')).not.toBe('search');
  });

  it('maps macOS connector tools to the `connector` kind with their brand identity', () => {
    const rem = resolveTool('reminders_create');
    expect(rem.kind).toBe('connector');
    expect(rem.connectorId).toBe('mac-reminders');
    expect(rem.label).toEqual(['Setting a reminder', 'Set a reminder']);

    expect(resolveTool('calendar_list_events')).toMatchObject({
      kind: 'connector',
      connectorId: 'mac-calendar',
    });
    expect(resolveTool('mail_send')).toMatchObject({ kind: 'connector', connectorId: 'mac-mail' });
    // A connector tool NOT in the exact registry still resolves by prefix.
    expect(resolveTool('calendar_delete_event')).toMatchObject({
      kind: 'connector',
      connectorId: 'mac-calendar',
    });
  });

  it('the Apple apps and Google Workspace connectors read as their apps', () => {
    expect(resolveTool('apple_notes_create')).toMatchObject({
      kind: 'connector',
      connectorId: 'mac-notes',
      label: ['Writing a note', 'Wrote a note'],
    });
    expect(resolveTool('apple_messages_send')).toMatchObject({ connectorId: 'mac-messages' });
    expect(resolveTool('google_mail_send')).toMatchObject({
      kind: 'connector',
      connectorId: 'gmail',
      label: ['Sending an email', 'Sent an email'],
    });
    expect(resolveTool('google_drive_read')).toMatchObject({ connectorId: 'google-drive' });
    // A future command resolves by its group word (when no verb heuristic claims it first).
    expect(resolveTool('apple_photos_search')).toMatchObject({ connectorId: 'apple-apps' });
  });

  it('resolves an MCP-namespaced tool to a connector (brand icon when known)', () => {
    // Branded MCP server (simple-icons has `linear`).
    const linear = resolveTool('mcp__linear__create_issue');
    expect(linear.kind).toBe('connector');
    expect(linear.connectorId).toBe('linear');
    expect(linear.displayName).toBe('Linear');
    // Unknown-brand MCP server → still a connector row, named by the server, no id.
    const unknown = resolveTool('acmecorp__do_thing');
    expect(unknown.kind).toBe('connector');
    expect(unknown.connectorId).toBeUndefined();
    expect(unknown.displayName).toBe('Acmecorp');
  });

  it('falls an UNKNOWN tool back to the neutral `tool` kind — NEVER "read"', () => {
    const t = resolveTool('summarize_document');
    expect(t.kind).toBe('tool');
    expect(t.kind).not.toBe('read');
    expect(t.displayName).toBe('Summarize document');
    // Genuinely read-ish inspection tools DO still read as `read`.
    expect(toolStepKind('grep')).toBe('read');
    // `ls` used to be 'read' too, which is why a directory listing rendered as
    // "Read a file — buggyapp" with a file sheet. A folder is not a file.
    expect(toolStepKind('ls')).toBe('folder');
  });
});

describe('mapToolStep — the generate family keeps its own kind', () => {
  /*
   * THE REGRESSION. `mapToolStep`'s fallback arm hardcoded `kind: 'read'`, so
   * every kind added after it was written arrived as a file read. The LABEL is
   * computed from the true kind, which hid it on the row itself — the lie only
   * surfaced in the collapsed summary, which aggregates by kind.
   *
   * MEASURED in the app before the fix: steps ["Thought", "Read it aloud",
   * "Thought", "Done"] under the summary "Thought for 2s, read a file".
   */
  const CASES = [
    ['generate_speech', 'speech'],
    ['generate_music', 'music'],
    ['generate_sfx', 'sfx'],
    ['generate_video', 'video'],
    ['generate_3d', 'model3d'],
    ['refine_3d', 'model3d-refine'],
  ] as const;

  for (const [tool, kind] of CASES) {
    it(`${tool} is a '${kind}' step, not a read`, () => {
      const step = mapToolStep(
        call('c1', tool, { prompt: 'a door slam' }),
        result('c1', 'pd-file://f/Users/x/Bobble/out.wav'),
        false,
      ).data;
      expect(step.kind).toBe(kind);
      if (step.kind !== kind) throw new Error(`expected ${kind}`);
      // The produced file travels with the row, as it does for `image`.
      expect(step.src).toBe('pd-file://f/Users/x/Bobble/out.wav');
    });
  }

  it('the collapsed summary describes the generation, not a read', () => {
    const steps = [
      { kind: 'thinking', label: 'Thought', status: 'done' } as const,
      mapToolStep(call('c1', 'generate_speech', { text: 'hello' }), result('c1', 'ok'), false).data,
    ];
    const summary = summarizeActivity(steps);
    expect(summary).not.toContain('read a file');
    expect(summary.toLowerCase()).toContain('aloud');
  });
});

describe('mapToolStep — a chart row names the kind of chart, and a written call waits its turn', () => {
  /*
   * The user (2026-09-17), on four rows reading "Chart" beside spinners: "show
   * something more informative, eg. '<Datavisualization connector icon>
   * Rendering <type> Chart'" — and "why is there a seemingly bunch of command
   * executing all at once sequentially".
   */
  it('reads the type and title out of the arguments', () => {
    const running = mapToolStep(
      call('c1', 'chart', { type: 'bar', title: 'Units Sold by Year', labels: 'a', values: '1' }),
      undefined,
      true,
    ).data;
    expect(running.kind).toBe('chart');
    expect(running.label).toBe('Rendering a bar chart');
    expect(running.detail).toBe('Units Sold by Year');
    expect(running.status).toBe('running');
    const done = mapToolStep(
      call('c1', 'chart', { type: 'donut', title: 'Share' }),
      result('c1', 'Drew a donut chart "Share": /w/share.svg'),
      false,
    ).data;
    expect(done.label).toBe('Rendered a donut chart');
    expect(done.status).toBe('done');
  });

  it('reads the type while the arguments are still streaming', () => {
    const step = mapToolStep(
      {
        type: 'toolCall',
        id: 'c1',
        name: 'chart',
        arguments: {},
        argsText: '{"type": "line", "title": "Sign',
      },
      undefined,
      true,
    ).data;
    expect(step.label).toBe('Rendering a line chart');
    expect(step.detail).toBe('Sign');
  });

  it('the CLI form (`chart bar "Title" …` through bash) is the same row', () => {
    const step = mapToolStep(
      call('c1', 'bash', {
        command: 'chart bar "Units Sold by Year" --labels "a, b" --values "1, 2"',
      }),
      undefined,
      true,
    ).data;
    expect(step.kind).toBe('chart');
    expect(step.label).toBe('Rendering a bar chart');
    expect(step.detail).toBe('Units Sold by Year');
    const edit = mapToolStep(
      call('c2', 'bash', { command: 'chart edit units.svg --look sunset' }),
      result('c2', 'Redrew it'),
      false,
    ).data;
    expect(edit.kind).toBe('chart');
    expect(edit.label).toBe('Redrew the chart');
  });

  it('a call written in full but not started is QUEUED, still, present tense', () => {
    const step = mapToolStep(
      call('c3', 'chart', { type: 'bar', title: 'T' }),
      undefined,
      true,
      true,
    ).data;
    expect(step.status).toBe('queued');
    expect(step.label).toBe('Rendering a bar chart');
  });

  it('the collapsed summary counts charts as charts', () => {
    const steps = [
      mapToolStep(call('c1', 'chart', { type: 'bar' }), result('c1', 'ok'), false).data,
      mapToolStep(call('c2', 'chart', { type: 'line' }), result('c2', 'ok'), false).data,
    ];
    expect(summarizeActivity(steps)).toBe('Drew 2 charts');
  });
});

describe('mapToolStep (R14 new kinds)', () => {
  it('reminders_create renders "Set a reminder" with the connector brand SVG + reveal', () => {
    const step = mapToolStep(
      call('c1', 'reminders_create', { title: 'Call mom', due: 'tomorrow' }),
      result('c1', 'Created reminder'),
      false,
    ).data;
    expect(step.kind).toBe('connector');
    expect(step.label).toBe('Set a reminder');
    if (step.kind !== 'connector') throw new Error('expected connector');
    expect(step.iconSvg).toBeDefined();
    expect(step.iconSvg).toContain('<svg');
    expect(step.detail).toBe('Call mom');
    expect(step.argsText).toContain('Call mom');
    expect(step.output).toBe('Created reminder');
  });

  it('a running connector call reads present-tense ("Setting a reminder")', () => {
    expect(
      mapToolStep(call('c1', 'reminders_create', { title: 'x' }), undefined, true).data.label,
    ).toBe('Setting a reminder');
  });

  it('an unknown tool maps to a neutral generic row (humanized name, args + result)', () => {
    const step = mapToolStep(
      call('c1', 'summarize_document', { path: '/x/y.md' }),
      result('c1', 'a summary'),
      false,
    ).data;
    expect(step.kind).toBe('tool');
    expect(step.label).toBe('Summarize document');
    if (step.kind !== 'tool') throw new Error('expected tool');
    expect(step.argsText).toContain('/x/y.md');
    expect(step.output).toBe('a summary');
  });

  it('tool_search reads "Searched tools" and reveals its query + matches', () => {
    const step = mapToolStep(
      call('c1', 'tool_search', { query: 'calendar' }),
      result('c1', 'calendar_create_event\ncalendar_list_events'),
      false,
    ).data;
    expect(step.kind).toBe('tool-search');
    expect(step.label).toBe('Searched tools');
    expect(step.detail).toBe('calendar');
  });

  it('python_run reads "Ran Python" and carries its code + output like a terminal', () => {
    const step = mapToolStep(
      call('c1', 'python_run', { code: 'print(2+2)' }),
      result('c1', '4'),
      false,
    ).data;
    expect(step.kind).toBe('python');
    expect(step.label).toBe('Ran Python');
    if (step.kind !== 'python') throw new Error('expected python');
    expect(step.command).toBe('print(2+2)');
    expect(step.output).toBe('4');
  });
});

describe('mapToolStep', () => {
  it('past-tense on done, present tense + running status while running', () => {
    expect(mapToolStep(call('c1', 'bash', { command: 'ls' }), undefined, false).data.label).toBe(
      'Ran a command',
    );
    const running = mapToolStep(call('c1', 'bash', { command: 'ls' }), undefined, true).data;
    expect(running.label).toBe('Running a command');
    expect(running.status).toBe('running');
  });

  it('bash carries command + output', () => {
    const step = mapToolStep(
      call('c1', 'bash', { command: 'ls -la' }),
      result('c1', 'total 8'),
      false,
    ).data;
    expect(step).toMatchObject({ kind: 'bash', command: 'ls -la', output: 'total 8' });
  });

  it('edit builds a diff from old/new text and carries the filename', () => {
    const step = mapToolStep(
      call('c1', 'edit', { path: '/tmp/hello.txt', oldText: 'Hello', newText: 'Hi world' }),
      undefined,
      false,
    ).data;
    expect(step.kind).toBe('edit');
    expect(step).toMatchObject({ filename: 'hello.txt' });
    if (step.kind === 'edit') {
      expect(step.diff?.[0]?.lines).toEqual([
        { kind: 'del', text: 'Hello' },
        { kind: 'add', text: 'Hi world' },
      ]);
    }
  });

  it('read carries the tool output as inline preview', () => {
    const step = mapToolStep(
      call('c1', 'read_file', { path: 'a.ts' }),
      result('c1', 'file body'),
      false,
    ).data;
    expect(step).toMatchObject({ kind: 'read', filename: 'a.ts', preview: 'file body' });
  });

  it('ticks +N up from the streaming argsText before the args parse (LC4)', () => {
    // While a whole-file write streams, `arguments` is still empty — the count is
    // read from the raw argsText so +N grows in real time and matches the canvas.
    const streaming = (argsText: string): ToolCall => ({
      type: 'toolCall',
      id: 'w1',
      name: 'write_file',
      arguments: {},
      argsText,
    });
    const early = mapToolStep(
      streaming('{"path":"/tmp/a.py","content":"one\\ntwo'),
      undefined,
      true,
    ).data;
    expect(early.kind).toBe('edit');
    if (early.kind === 'edit') {
      expect(early.added).toBe(2);
      expect(early.deleted).toBe(0);
      expect(early.filename).toBe('a.py');
    }
    // More content arrives → the count ticks up.
    const later = mapToolStep(
      streaming('{"path":"/tmp/a.py","content":"one\\ntwo\\nthree\\nfour'),
      undefined,
      true,
    ).data;
    if (later.kind === 'edit') expect(later.added).toBe(4);
    // Once the args parse (done), the real diff takes over.
    const done = mapToolStep(
      call('w1', 'write_file', { path: '/tmp/a.py', content: 'one\ntwo' }),
      result('w1', 'ok'),
      false,
    ).data;
    if (done.kind === 'edit') expect(done.diff).toBeDefined();
  });

  it('classifies a SKILL / skills-dir read as `skill` → "Read a skill" (Wave B #3a)', () => {
    const step = mapToolStep(
      call('c1', 'read', { path: '/Users/user/.pi/agent/skills/code-review/SKILL.md' }),
      result('c1', 'You are a reviewer.'),
      false,
    ).data;
    expect(step.kind).toBe('skill');
    expect(step.label).toBe('Read a skill');
    expect(step).toMatchObject({ filename: 'SKILL.md', preview: 'You are a reviewer.' });
    // Present tense while running.
    expect(
      mapToolStep(call('c1', 'read', { path: '/x/.pi/skills/debugging/SKILL.md' }), undefined, true)
        .data.label,
    ).toBe('Reading a skill');
  });

  it('leaves a NORMAL file read as `read` (a look-alike name is not a skill)', () => {
    expect(
      mapToolStep(call('c1', 'read', { path: '/repo/src/app.ts' }), undefined, false).data.kind,
    ).toBe('read');
    // A doc that merely mentions skills but isn't a SKILL.md / under skills/.
    expect(
      mapToolStep(call('c1', 'read', { path: '/repo/docs/SKILLS.md' }), undefined, false).data.kind,
    ).toBe('read');
  });

  it('does NOT promote an EDIT of a skill file to `skill` (only reads)', () => {
    expect(
      mapToolStep(
        call('c1', 'edit', { path: '/x/.pi/agent/skills/x/SKILL.md', oldText: 'a', newText: 'b' }),
        undefined,
        false,
      ).data.kind,
    ).toBe('edit');
  });

  it('browser navigate carries the url + a page-tense label (#17)', () => {
    const step = mapToolStep(
      call('c1', 'browser_navigate', { url: 'https://neal.fun' }),
      undefined,
      false,
    ).data;
    expect(step.kind).toBe('browser-navigate');
    expect(step.label).toBe('Visited a page');
    if (step.kind === 'browser-navigate') expect(step.url).toBe('https://neal.fun');
  });

  it('browser read expands the returned page text inline (#17)', () => {
    const step = mapToolStep(
      call('c1', 'browser_read', {}),
      result('c1', 'the page body'),
      false,
    ).data;
    expect(step.kind).toBe('browser-read');
    if (step.kind === 'browser-read') expect(step.preview).toBe('the page body');
  });

  /*
   * A PICTURE FROM A THIRD-PARTY IMAGE TOOL still opens in the canvas. The rule
   * The user set is about what THIS APP generates — those results also arrive as a
   * media card in the thread, so the rail would be a second copy of them. An
   * arbitrary tool that returns an image has no card, so the canvas is the only
   * place it can be looked at.
   */
  it('a third-party image tool opens in canvas and yields a media tab spec', () => {
    const mapped = mapToolStep(
      call('c1', 'render_image', {}),
      result('c1', 'data:image/png;base64,AAAA'),
      false,
    );
    expect(mapped.data).toMatchObject({ kind: 'image', opensInCanvas: true });
    expect(mapped.tabSpec).toMatchObject({
      kind: 'image',
      key: 'c1',
      mediaSrc: 'data:image/png;base64,AAAA',
    });
    // B1: the tab spec must NOT hard-control the load status — the surface
    // self-manages from the media element's load/error events.
    expect(mapped.tabSpec?.mediaStatus).toBeUndefined();
  });
});

describe('on-device image tools (generate_image / edit_image)', () => {
  // What the harness image tools actually return: the pd-file media URL on line
  // one (renderable), the plain disk path on line two (for a follow-up edit).
  const PNG = '/Users/j/.bobble/sandbox/gen3d/abc/prompt-image.png';
  const toolText = `pd-file://f${PNG}\nGenerated image saved at ${PNG}`;

  it('edit_image is an IMAGE step, not a file edit', () => {
    // It contains "edit", so without an exact registry entry the edit/write
    // heuristic would claim it and draw a diff row instead of a picture.
    expect(toolStepKind('edit_image')).toBe('image');
    expect(toolStepKind('generate_image')).toBe('image');
    expect(resolveTool('edit_image').label?.[1]).toBe('Edited an image');
  });

  it('firstMediaUrl takes the URL line and ignores the prose line', () => {
    expect(firstMediaUrl(toolText)).toBe(`pd-file://f${PNG}`);
    expect(firstMediaUrl('data:image/png;base64,AAAA')).toBe('data:image/png;base64,AAAA');
    expect(firstMediaUrl(`Generated image saved at ${PNG}`)).toBeUndefined();
    expect(firstMediaUrl(PNG)).toBeUndefined(); // a bare path is not loadable
    expect(firstMediaUrl(undefined)).toBeUndefined();
  });

  it('renders the generated image INLINE from its pd-file URL', () => {
    expect(
      generatedImageSrc(call('c1', 'generate_image', { prompt: 'a bike' }), result('c1', toolText)),
    ).toBe(`pd-file://f${PNG}`);
  });

  it('renders an EDITED image inline too, and does not mistake the source arg for the result', () => {
    const editText = `pd-file://f/tmp/edited.png\nEdited image saved at /tmp/edited.png`;
    const block = call('c2', 'edit_image', {
      image_path: '/tmp/source.png',
      instruction: 'make the jacket red',
    });
    expect(generatedImageSrc(block, result('c2', editText))).toBe('pd-file://f/tmp/edited.png');
    const mapped = mapToolStep(block, result('c2', editText), false);
    expect(mapped.data).toMatchObject({ kind: 'image', label: 'Edited an image' });
    // The row names the file it MADE, not the one it was given — and it names
    // it as a path, which is the line a person copies.
    if (mapped.data.kind !== 'image') throw new Error('expected image');
    expect(mapped.data.src).toBe('/tmp/edited.png');
    expect(mapped.data.filename).toBe('edited.png');
  });

  it('a FAILED image tool renders no inline image (the arg path is not a picture)', () => {
    const block = call('c3', 'edit_image', { image_path: '/tmp/source.png', instruction: 'x' });
    const failed = result('c3', 'edit_image failed: Mage-Flow-Edit-Turbo is not downloaded yet.');
    expect(generatedImageSrc(block, failed)).toBeUndefined();
  });

  it('still renders a legacy single-line data-URI result', () => {
    expect(
      generatedImageSrc(
        call('c4', 'generate_image', {}),
        result('c4', 'data:image/png;base64,AAAA'),
      ),
    ).toBe('data:image/png;base64,AAAA');
  });
});

describe('mapToolStep — web_search result parsing', () => {
  // The exact text body the built-in web_search tool emits (index.ts): a header,
  // an optional "(note: …)" line, then "[n] title / url / snippet" blocks. The
  // engine forwards only this TEXT (not the structured details), so the mapper
  // must parse it — a JSON-only parse yielded [] → every search read "0 results".
  const toolText = [
    '2 result(s) via duckduckgo',
    '',
    '[1] Example Domain',
    '    https://www.example.com/',
    '    This domain is for use in illustrative examples in documents.',
    '',
    '[2] example.com - Wikipedia',
    '    https://en.wikipedia.org/wiki/Example.com',
    '    The domain names are reserved by the IANA.',
  ].join('\n');

  it('parses the tool text body into title/url/domain/snippet rows', () => {
    const step = mapToolStep(
      call('c1', 'web_search', { query: 'example domain' }),
      result('c1', toolText),
      false,
    ).data;
    expect(step.kind).toBe('search');
    if (step.kind !== 'search') return;
    expect(step.results).toHaveLength(2);
    expect(step.results?.[0]).toEqual({
      title: 'Example Domain',
      url: 'https://www.example.com/',
      domain: 'example.com',
      snippet: 'This domain is for use in illustrative examples in documents.',
    });
    expect(step.results?.[1]?.url).toBe('https://en.wikipedia.org/wiki/Example.com');
    expect(step.results?.[1]?.domain).toBe('en.wikipedia.org');
  });

  it("does not read the tools' closing citation hint as the last result's snippet", () => {
    const step = mapToolStep(
      call('c1', 'web_search', { query: 'example domain' }),
      result(
        'c1',
        `${toolText}\n\nIn your reply, cite each page you use as [site name](url) right after the sentence it supports.`,
      ),
      false,
    ).data;
    if (step.kind !== 'search') throw new Error(step.kind);
    expect(step.results?.[1]?.snippet).toBe('The domain names are reserved by the IANA.');
  });

  /*
   * THE CLI SEARCH IS THE SAME ROW. `web search …` through bash used to be a
   * terminal row over the raw text; it reads the same text into the same
   * results list the native call shows (the user's sources wave, 2026-09-24).
   */
  it('`web search …` in bash is a search row with its results', () => {
    const step = mapToolStep(
      call('c2', 'bash', { command: 'web search "example domain"' }),
      result('c2', toolText),
      false,
    ).data;
    expect(step.kind).toBe('search');
    if (step.kind !== 'search') return;
    expect(step.label).toBe('Searched the web');
    expect(step.query).toBe('example domain');
    expect(step.results?.map((r) => r.domain)).toEqual(['example.com', 'en.wikipedia.org']);
  });

  it('…and while it runs it claims no results', () => {
    const step = mapToolStep(
      call('c3', 'bash', { command: 'web search "x"' }),
      undefined,
      true,
    ).data;
    if (step.kind !== 'search') throw new Error(step.kind);
    expect(step.results).toBeUndefined();
    expect(step.label).toBe('Searching the web');
  });

  it('a page that did not load says so — it was not read', () => {
    const step = mapToolStep(
      call('f3', 'web_fetch', { url: 'https://down.example/' }),
      result('f3', 'Fetch failed: HTTP 403 Forbidden'),
      false,
    ).data;
    expect(step.kind).toBe('page');
    expect(step.failed).toBe(true);
    expect(step.label).toBe('Could not read the page');
  });

  it('a fetched page is a "Read a page" row with its text — not a browser step', () => {
    const page = '# Example Domain\nURL: https://example.com/\n\nThis domain is for examples.';
    for (const block of [
      call('f1', 'web_fetch', { url: 'https://example.com/' }),
      call('f2', 'bash', { command: 'web fetch https://example.com/' }),
    ]) {
      const step = mapToolStep(block, result(block.id, page), false).data;
      expect(step.kind).toBe('page');
      expect(step.label).toBe('Read a page');
      if (step.kind !== 'page') return;
      expect(step.url).toBe('https://example.com/');
      expect(step.preview).toBe(page);
    }
  });

  it('still handles JSON array / { results } shapes (MCP / API search tools)', () => {
    const json = JSON.stringify({
      results: [{ title: 'T', link: 'https://t.example/x', description: 'a  desc' }],
    });
    const step = mapToolStep(
      call('c1', 'brave_search', { query: 'q' }),
      result('c1', json),
      false,
    ).data;
    if (step.kind !== 'search') throw new Error('expected search');
    expect(step.results?.[0]).toMatchObject({
      title: 'T',
      url: 'https://t.example/x',
      domain: 't.example',
      snippet: 'a  desc',
    });
  });

  it('yields an empty result set + the backend note for a no-results body', () => {
    const step = mapToolStep(
      call('c1', 'web_search', { query: 'zxqw' }),
      result(
        'c1',
        'No results (via duckduckgo).\n(note: duckduckgo failed (it may be rate-limiting requests))',
      ),
      false,
    ).data;
    if (step.kind !== 'search') throw new Error('expected search');
    expect(step.results).toEqual([]);
    expect(step.note).toContain('rate-limiting');
  });

  it('never throws and returns [] on an absent result', () => {
    const step = mapToolStep(call('c1', 'web_search', { query: 'q' }), undefined, true).data;
    if (step.kind !== 'search') throw new Error('expected search');
    expect(step.results).toEqual([]);
  });
});

describe('mapToolStep — primary arg surfaced as `detail` (round-2 #2)', () => {
  it('carries the command for bash', () => {
    expect(
      mapToolStep(call('c1', 'bash', { command: 'ls -la' }), undefined, false).data.detail,
    ).toBe('ls -la');
  });

  it('carries the full path for read / edit', () => {
    expect(
      mapToolStep(call('c1', 'read_file', { path: '/repo/src/app.ts' }), undefined, false).data
        .detail,
    ).toBe('/repo/src/app.ts');
    expect(
      mapToolStep(
        call('c1', 'edit', { path: '/repo/a.txt', oldText: 'a', newText: 'b' }),
        undefined,
        false,
      ).data.detail,
    ).toBe('/repo/a.txt');
  });

  it('carries the full path for a skill read', () => {
    expect(
      mapToolStep(
        call('c1', 'read', { path: '/Users/user/.pi/agent/skills/code-review/SKILL.md' }),
        undefined,
        false,
      ).data.detail,
    ).toBe('/Users/user/.pi/agent/skills/code-review/SKILL.md');
  });

  it('carries the query for search and the url for a browser action', () => {
    expect(
      mapToolStep(call('c1', 'web_search', { query: 'weather tokyo' }), undefined, false).data
        .detail,
    ).toBe('weather tokyo');
    expect(
      mapToolStep(call('c1', 'browser_navigate', { url: 'https://neal.fun' }), undefined, false)
        .data.detail,
    ).toBe('https://neal.fun');
  });
});

describe('mapThinkingStep', () => {
  it('maps a thought to a thinking step with past/present labels', () => {
    expect(mapThinkingStep(think('hmm'), false).data).toMatchObject({
      kind: 'thinking',
      label: 'Thought',
      thought: 'hmm',
    });
    expect(mapThinkingStep(think('hmm'), true).data.label).toBe('Thinking');
  });
});

describe('chainRunningFlags (E1 — a finished step is past-tense; an unrun one is not)', () => {
  const noResults = { hasResult: () => false, runningToolCalls: [] as string[] };
  const doneC1 = { hasResult: (id: string) => id === 'c1', runningToolCalls: [] as string[] };

  it('marks a step whose result landed as past while the next one runs', () => {
    const flags = chainRunningFlags(
      [call('c1', 'edit', { path: 'a.ts' }), call('c2', 'edit', { path: 'b.ts' })],
      { streaming: true, ...doneC1 },
    );
    // The E1 bug: a NEW action used to re-present ALL prior tool calls. The
    // earlier edit, which has its result, is settled ("Edited a file"); only
    // the current one runs.
    expect(flags).toEqual([false, true]);
  });

  it('keeps every call that has NOT run yet present-tense (three writes in one message)', () => {
    // SEEN 2026-09-13: the second and third of three writes the model put in one
    // message read "Wrote a file" (no name) before pi had run any of them.
    const flags = chainRunningFlags(
      [
        call('c1', 'edit', { path: 'a.ts' }),
        call('c2', 'edit', { path: 'b.ts' }),
        call('c3', 'edit', { path: 'c.ts' }),
      ],
      { streaming: true, ...noResults },
    );
    expect(flags).toEqual([true, true, true]);
  });

  it('keeps a prior tool PAST when a new THOUGHT is the live trailing block', () => {
    const flags = chainRunningFlags([call('c1', 'edit', { path: 'a.ts' }), think('next step')], {
      streaming: true,
      ...doneC1,
    });
    // The tool ran, then the model started thinking — the tool is "Edited a file"
    // (past), the trailing thought is "Thinking…" (present).
    expect(flags).toEqual([false, true]);
  });

  it('settles the whole chain once the turn is no longer streaming', () => {
    const flags = chainRunningFlags(
      [think('a'), call('c1', 'bash', { command: 'ls' }), call('c2', 'read', { path: 'a' })],
      { streaming: false, ...noResults },
    );
    expect(flags).toEqual([false, false, false]);
  });

  it('honors an explicit runningToolCalls entry even when it is not the last step', () => {
    const flags = chainRunningFlags(
      [call('c1', 'bash', { command: 'ls' }), call('c2', 'read', { path: 'a' })],
      { streaming: true, hasResult: () => false, runningToolCalls: ['c1'] },
    );
    // c1 is authoritatively in-flight (present); c2 is last so also present.
    expect(flags).toEqual([true, true]);
  });

  it('settles the last tool once its result lands (the current-action-done gap)', () => {
    const flags = chainRunningFlags(
      [call('c1', 'bash', { command: 'ls' }), call('c2', 'edit', { path: 'a.ts' })],
      { streaming: true, hasResult: () => true, runningToolCalls: [] },
    );
    // Both have results → past, whatever the stream is still doing.
    expect(flags).toEqual([false, false]);
  });

  it('runs the last thinking block of a live thinking-only run', () => {
    expect(chainRunningFlags([think('a'), think('b')], { streaming: true, ...noResults })).toEqual([
      false,
      true,
    ]);
  });
});

describe('mapToolStep — commission_contract (D1 contract row)', () => {
  it('renders a contract as a "Commissioned" tool row with the title inline + args reveal', () => {
    const step = mapToolStep(
      call('c1', 'commission_contract', {
        title: 'Player movement controller',
        owner: 'combat-eng-1',
        slot: 'src/combat/move.ts',
        status: 'queued',
      }),
      undefined,
      false,
    ).data;
    expect(step.kind).toBe('tool');
    expect(step.label).toBe('Commissioned');
    // The contract TITLE is the inline detail ("Commissioned <title>").
    expect(step.detail).toBe('Player movement controller');
    if (step.kind !== 'tool') throw new Error('expected tool');
    // The full contract fields are revealed on click (Input) — never a raw JSON dump.
    expect(step.argsText).toContain('combat-eng-1');
    expect(step.argsText).toContain('src/combat/move.ts');
  });
});

describe('a folder is not a file', () => {
  // Spotted by looking at a real run: the first row read "Read a file —
  // buggyapp" with a file icon, and buggyapp is a directory.
  it('labels a directory listing as a listing', () => {
    const step = mapToolStep(
      { type: 'toolCall', id: 't1', name: 'ls', args: { path: 'buggyapp' } } as never,
      undefined,
      false,
    );
    expect(step.data.label).toBe('Listed a folder');
    expect(step.data.label).not.toContain('file');
  });

  it('still says file for an actual file read', () => {
    const step = mapToolStep(
      { type: 'toolCall', id: 't2', name: 'read', args: { path: 'app.py' } } as never,
      undefined,
      false,
    );
    expect(step.data.label).toBe('Read a file');
  });
});

describe('a call the user stopped is stopped, not failed', () => {
  // GEN_REQUEST_STOPPED, as the generation tools answer a Stop.
  const stoppedText = 'stopped — the turn was stopped, and the job with it';

  it('reads the stop the tools answer with, and nothing else', () => {
    expect(isStoppedResult(stoppedText)).toBe(true);
    expect(isStoppedResult(`generate_image: ${stoppedText}`)).toBe(true);
    expect(isStoppedResult('Stopped')).toBe(true);
    expect(isStoppedResult('the server stopped responding')).toBe(false);
    expect(isStoppedResult('Could not find edits[1]')).toBe(false);
    expect(isStoppedResult(undefined)).toBe(false);
  });

  /* The user's Stop now cancels a running generation; the chain read "1 image failed", in red. */
  it("is the chain's stopped state, with the words it had while it ran", () => {
    const step = mapToolStep(
      call('g1', 'generate_image', { prompt: 'a red fox asleep' }),
      { ...result('g1', stoppedText), isError: true },
      false,
    );
    expect(step.data.status).toBe('stopped');
    expect(step.data.failed).toBeUndefined();
    const running = mapToolStep(
      call('g1', 'generate_image', { prompt: 'a red fox asleep' }),
      undefined,
      true,
    );
    expect(step.data.label).toBe(running.data.label);
    expect(summarizeActivity([step.data])).toBe('1 image stopped');
  });
});

describe('a rejected tool call is marked failed', () => {
  const failed = (id: string, out: string): ToolResultMsg => ({
    ...result(id, out),
    isError: true,
  });

  /*
   * RUN G: six `edit` calls, all rejected on an oldText mismatch, the file never
   * written — and the thread summarised it as "edited 6 files". `isError` was on
   * the result the whole time and simply never reached the step, so the roll-up
   * had no way to tell a rejection from a success.
   */
  it('carries isError through to the step, so the summary can be honest', () => {
    const step = mapToolStep(
      call('e1', 'edit', { path: '/w/app.py' }),
      failed('e1', 'Could not find edits[1] in /w/app.py. The oldText must match exactly'),
      false,
    );
    expect(step.data.failed).toBe(true);
  });

  it('leaves a successful call unmarked rather than defaulting to false', () => {
    const step = mapToolStep(call('e2', 'edit', { path: '/w/app.py' }), result('e2', 'ok'), false);
    expect(step.data.failed).toBeUndefined();
  });

  it('marks a failure on any tool kind, not just edit', () => {
    expect(
      mapToolStep(call('b1', 'bash', { command: 'false' }), failed('b1', 'exit 1'), false).data
        .failed,
    ).toBe(true);
  });

  /* A call still in flight has no result yet — it must not read as failed. */
  it('does not mark a running call', () => {
    expect(
      mapToolStep(call('e3', 'edit', { path: '/w/a.py' }), undefined, true).data.failed,
    ).toBeUndefined();
  });
});

describe('chat-template markers are not thoughts', () => {
  /*
   * The user, from a screenshot of a live run: three "Thought" rows in a row whose
   * entire visible content was `<|channel>thought`. MEASURED in that run's
   * session log — the model prefixes its reasoning with a template marker and
   * often emits nothing else:
   *
   *   block=thinking len=18   '<|channel>thought\n'
   *   block=thinking len=1643 '<|channel>thought\nThe previous edit call failed…'
   */
  it('strips the marker off a real thought', () => {
    expect(cleanThought('<|channel>thought\nThe previous edit call failed.')).toBe(
      'The previous edit call failed.',
    );
  });

  it('treats a marker-only block as empty', () => {
    expect(cleanThought('<|channel>thought\n')).toBe('');
    expect(isEmptyThinking({ type: 'thinking', thinking: '<|channel>thought\n' })).toBe(true);
  });

  it('handles the closed form and stacked markers', () => {
    expect(cleanThought('<|channel|>analysis\nhello')).toBe('hello');
    expect(cleanThought('<|start|><|channel>thought\nhello')).toBe('hello');
  });

  it('leaves an ordinary thought completely alone', () => {
    const real = 'I need to read the README first.';
    expect(cleanThought(real)).toBe(real);
    expect(isEmptyThinking({ type: 'thinking', thinking: real })).toBe(false);
  });

  /* A tool call is never dropped, whatever it contains. */
  it('never calls a tool call empty', () => {
    expect(isEmptyThinking({ type: 'toolCall' })).toBe(false);
  });

  it('does not attach a thought when only the marker was emitted', () => {
    const step = mapThinkingStep({ type: 'thinking', thinking: '<|channel>thought\n' }, false);
    expect((step.data as { thought?: string }).thought).toBeUndefined();
  });

  it('attaches the cleaned text for a real thought', () => {
    const step = mapThinkingStep(
      { type: 'thinking', thinking: '<|channel>thought\nReading the file.' },
      false,
    );
    expect((step.data as { thought?: string }).thought).toBe('Reading the file.');
  });
});

describe('the corp coordination rows are specific, not generic', () => {
  /*
   * THE RENAME REGRESSION. The merge of create_production_hierarchy +
   * speak_to_manager into one bidirectional `talk_to_manager` channel renamed
   * the tool; the registry kept only the pre-merge names, so for three runs the
   * row that PROVES a run delegated rendered as the neutral "Running a tool".
   * The user, mid-run: "I thought we fixed this UI thing."
   *
   * The name is imported from the harness rather than typed here on purpose —
   * the next rename fails this test instead of silently degrading the UI.
   */
  it('resolves the manager channel under the name the harness actually ships', () => {
    expect(TALK_TO_MANAGER).toBe('talk_to_manager');
    expect(toolStepKind(TALK_TO_MANAGER)).toBe('manager');
    // The pre-merge name still resolves — old session JSONLs replay through here.
    expect(toolStepKind('create_production_hierarchy')).toBe('manager');
  });

  it('never lets a coordination tool fall back to the generic kind', () => {
    for (const name of [
      TALK_TO_MANAGER,
      'talk_to',
      'commission_specialist',
      'ready_to_delegate',
      'request_test_tools',
      'submit_work',
    ])
      expect(toolStepKind(name)).not.toBe('tool');
  });

  it('opens the manager brief as prose — the vision, the why, and the shape', () => {
    const step = mapToolStep(
      call('m1', TALK_TO_MANAGER, {
        message: 'Build a 3D pocket watch.\nIt must run offline.',
        reason: 'Three separate disciplines.',
        divisions: [
          { name: '3D Assets', purpose: 'model the movement' },
          { name: 'Report', purpose: 'the deck' },
        ],
      }),
      result('m1', 'planning'),
      false,
    ).data as { kind: string; label: string; argsText?: string };
    expect(step.kind).toBe('manager');
    expect(step.label).toBe('Briefed the manager');
    expect(step.argsText).toContain('Why a team: Three separate disciplines.');
    expect(step.argsText).toContain('Division: 3D Assets: model the movement');
    expect(step.argsText).toContain('Division: Report: the deck');
    expect(step.argsText).toContain('It must run offline.');
    expect(step.argsText).not.toContain('{');
  });

  it('talk_to says WHO on the row and reads as prose when opened', () => {
    /*
     * The user: "the talk to, ready to delegate additionally need to be clickable
     * to show case specific not generic expansions of details of the tool
     * call." A hand-off is one recipient and one paragraph; JSON.stringify
     * buried both behind escaped newlines.
     */
    const step = mapToolStep(
      call('c1', 'talk_to', {
        recipient: 'engineer:1',
        message: 'Build the deck.\nUse office-gen.',
      }),
      result('c1', 'on it'),
      false,
    ).data as { kind: string; label: string; detail?: string; argsText?: string };
    expect(step.kind).toBe('talk');
    expect(step.label).toBe('Messaged');
    expect(step.detail).toBe('engineer:1');
    expect(step.argsText).toContain('To: engineer:1');
    expect(step.argsText).toContain('Build the deck.');
    expect(step.argsText).not.toContain('{');
  });

  it('commission_specialist names the specialist and the request', () => {
    const step = mapToolStep(
      call('c1', 'commission_specialist', { specialty: 'document', request: 'Make the pptx.' }),
      undefined,
      false,
    ).data as { kind: string; label: string; detail?: string; argsText?: string };
    expect(step.kind).toBe('commission');
    expect(step.detail).toBe('document');
    expect(step.argsText).toContain('Specialist: document');
    expect(step.argsText).toContain('Make the pptx.');
  });

  it('request_test_tools lists each kit WITH the reason it was asked for', () => {
    // The reason is never checked by the harness — but it is worth reading.
    const step = mapToolStep(
      call('c1', 'request_test_tools', {
        kits: [{ kit: 'shell', why: 'run the deck renderer' }, 'browser'],
        what_you_will_test: 'the exported pptx',
      }),
      undefined,
      false,
    ).data as { kind: string; label: string; detail?: string; argsText?: string };
    expect(step.kind).toBe('toolkit');
    expect(step.argsText).toContain('Kit: shell: run the deck renderer');
    expect(step.argsText).toContain('Kit: browser');
    expect(step.argsText).toContain('Testing: the exported pptx');
  });

  it('ready_to_delegate shows the plan it claims to have', () => {
    const step = mapToolStep(
      call('c1', 'ready_to_delegate', { plan_summary: '1. deck → engineer 1' }),
      undefined,
      false,
    ).data as { kind: string; label: string; detail?: string; argsText?: string };
    expect(step.kind).toBe('delegate');
    expect(step.label).toBe('Ready to delegate');
    expect(step.argsText).toContain('1. deck → engineer 1');
  });
});

describe('reportedOutputPath', () => {
  const listed = (p: string) => `Generated 1 audio file:\n  1. ${p} (seed 769838462)\nModel: x`;

  it('reads the path a generation named in prose', () => {
    expect(reportedOutputPath(listed('/Users/user/Bobble/generated/run/cand0_000.wav'))).toBe(
      '/Users/user/Bobble/generated/run/cand0_000.wav',
    );
  });

  it('survives a home directory with a space in it', () => {
    // "/Users/Ada Lovelace/…" — a whitespace-terminated rule returns "/Users/Ada",
    // which looks like a path and opens nothing.
    expect(reportedOutputPath(listed('/Users/Ada Lovelace/Bobble/out.wav'))).toBe(
      '/Users/Ada Lovelace/Bobble/out.wav',
    );
  });

  it('handles a bare listing with no seed tail', () => {
    expect(reportedOutputPath('Made it:\n  1. /tmp/a b/c.mp4')).toBe('/tmp/a b/c.mp4');
  });

  it('is undefined when nothing was named', () => {
    expect(reportedOutputPath('done')).toBeUndefined();
    expect(reportedOutputPath(undefined)).toBeUndefined();
  });
});

describe('reportedFacts', () => {
  const text =
    'Generated 1 audio file:\n  1. /Users/user/Bobble/generated/run/cand0.wav (seed 769838462)\nModel: qwen3-tts-1.7b';

  it('lifts the model and seed out of the tool prose', () => {
    expect(reportedFacts(text)).toEqual([
      { label: 'Model', value: 'qwen3-tts-1.7b' },
      { label: 'Seed', value: '769838462', mono: true },
    ]);
  });

  it('reports what it found and nothing more', () => {
    // A generator that names neither yields empty VALUES, which ChainFacts
    // drops — so the reveal falls back to the tool's own sentence.
    expect(reportedFacts('done').every((f) => f.value === undefined)).toBe(true);
  });

  it('is carried on a generated step', () => {
    const step = mapToolStep(
      call('c1', 'generate_music', { prompt: 'lo-fi' }),
      result('c1', text),
      false,
    ).data;
    if (step.kind !== 'music') throw new Error('expected music');
    expect(step.facts).toContainEqual({ label: 'Model', value: 'qwen3-tts-1.7b' });
    expect(step.filename).toBe('cand0.wav');
  });
});

describe('a generated row prefers a readable path to an internal URL', () => {
  it('shows the filesystem path when the tool reports both', () => {
    const step = mapToolStep(
      call('c1', 'generate_video', { prompt: 'a boat' }),
      result(
        'c1',
        'pd-file://f/Users/user/Bobble/out.mp4\nGenerated 1 video:\n  1. /Users/user/Bobble/out.mp4',
      ),
      false,
    ).data;
    if (step.kind !== 'video') throw new Error('expected video');
    expect(step.src).toBe('/Users/user/Bobble/out.mp4');
  });

  it('falls back to the URL when that is all there is', () => {
    const step = mapToolStep(
      call('c1', 'generate_video', { prompt: 'a boat' }),
      result('c1', 'pd-file://f/Users/user/Bobble/out.mp4'),
      false,
    ).data;
    if (step.kind !== 'video') throw new Error('expected video');
    expect(step.src).toBe('pd-file://f/Users/user/Bobble/out.mp4');
  });
});

describe('reportedOutputPath does not mine a path out of a URL', () => {
  it('finds nothing in a bare pd-file URL', () => {
    // "pd-file://f/Users/x/out.wav" contains "/f/Users/x/out.wav", which is not
    // a path any file lives at.
    expect(reportedOutputPath('pd-file://f/Users/x/out.wav')).toBeUndefined();
    expect(reportedOutputPath('https://example.com/a/b.png')).toBeUndefined();
  });

  it('still finds the real path when both are present', () => {
    expect(reportedOutputPath('pd-file://f/Users/x/out.wav\nSaved to /Users/x/out.wav')).toBe(
      '/Users/x/out.wav',
    );
  });
});

describe('a generated image does NOT open a canvas tab', () => {
  /*
   * The user, round 21: "image/video/audio/media generation tools DO NOT GET SHOWN
   * IN THE CANVAS…. they get shown inline, the large card, same as each studio
   * would show."
   *
   * Video, speech, music and sfx already obeyed that. `generate_image` and
   * `edit_image` did not: the row carried `opensInCanvas` and a tab spec, so
   * clicking it slid the conversation sideways to show a second copy of a
   * picture already mounted in the thread. What the row keeps is what it can say
   * about itself — the name and the path of the file it made.
   */
  const RESULT =
    'Generated 1 image on the canvas:\n  1. /Users/user/Bobble/generated/fox/cand0_seed115173204.png (seed 115173204)\nModel: FLUX.2 klein (4B)';

  it('routes nowhere, and names the file it made', () => {
    const step = mapToolStep(
      call('c1', 'generate_image', { prompt: 'a fox' }),
      result('c1', RESULT),
      false,
    );
    expect(step.tabSpec).toBeUndefined();
    if (step.data.kind !== 'image') throw new Error('expected image');
    expect(step.data.opensInCanvas).toBeUndefined();
    expect(step.data.src).toBe('/Users/user/Bobble/generated/fox/cand0_seed115173204.png');
    expect(step.data.filename).toBe('cand0_seed115173204.png');
  });

  /* D30 (the user, 2026-11-26): what a call made is shown small when its row opens. */
  it('carries the file the reveal previews, once it is made', () => {
    const done = mapToolStep(
      call('c1', 'generate_image', { prompt: 'a fox' }),
      result('c1', RESULT),
      false,
    );
    if (done.data.kind !== 'image') throw new Error('expected image');
    expect(done.data.previewSrc).toBe(
      'pd-file://f/Users/user/Bobble/generated/fox/cand0_seed115173204.png',
    );
    const running = mapToolStep(call('c2', 'generate_image', { prompt: 'a fox' }), undefined, true);
    if (running.data.kind !== 'image') throw new Error('expected image');
    expect(running.data.previewSrc).toBeUndefined();
    const sound = mapToolStep(
      call('c3', 'generate_sfx', { prompt: 'a chime' }),
      result(
        'c3',
        'Generated 1 audio file:\n  1. /Users/user/Bobble/generated/c/chime.wav (seed 9)',
      ),
      false,
    );
    if (sound.data.kind !== 'sfx') throw new Error('expected sfx');
    expect(sound.data.previewSrc).toBe('pd-file://f/Users/user/Bobble/generated/c/chime.wav');
  });

  it('prefers the plain path over the app URL for the same file', () => {
    const step = mapToolStep(
      call('c1', 'generate_image', { prompt: 'a fox' }),
      result('c1', 'pd-file://f/tmp/a.png\nSaved to /tmp/a.png'),
      false,
    );
    expect(step.tabSpec).toBeUndefined();
    if (step.data.kind !== 'image') throw new Error('expected image');
    expect(step.data.src).toBe('/tmp/a.png');
  });

  it('falls back to the app URL when the tool names nothing else', () => {
    const step = mapToolStep(
      call('c1', 'generate_image', { prompt: 'a fox' }),
      result('c1', 'pd-file://f/tmp/a.png'),
      false,
    );
    if (step.data.kind !== 'image') throw new Error('expected image');
    expect(step.data.src).toBe('pd-file://f/tmp/a.png');
  });
});

describe('a running command says what it is', () => {
  /*
   * The user, watching a step sit at "Running a command · 1m 7s": "I want to know
   * what that is, I can't click to expand and see it, even worse >1m."
   *
   * The row was not expandable because the step carried no command, and it
   * carried none because `block.arguments` is only populated once the call
   * COMPLETES. The arguments are streaming in the meantime, so the command is
   * read from the raw buffer until they land.
   */
  /** The step, narrowed to the bash shape the assertions read. */
  const running = (argsText: string) =>
    mapToolStep(
      { type: 'toolCall', id: 't1', name: 'bash', arguments: {}, argsText },
      undefined,
      true,
    ).data as { kind: 'bash'; command?: string; detail?: string };

  it('reads the command out of a half-arrived argument buffer', () => {
    const step = running('{"command":"npm run build && npm test"');
    expect(step.command).toBe('npm run build && npm test');
    expect(step.detail).toBe('npm run build && npm test');
  });

  it('reads it as soon as the string closes, before the object does', () => {
    expect(running('{"command":"ls -la"').command).toBe('ls -la');
  });

  it('prefers the real arguments once they land', () => {
    const step = mapToolStep(
      {
        type: 'toolCall',
        id: 't1',
        name: 'bash',
        arguments: { command: 'the real one' },
        argsText: '{"command":"the streamed one"}',
      },
      undefined,
      false,
    ).data as { command?: string };
    expect(step.command).toBe('the real one');
  });

  it('says nothing when the buffer has not reached the command yet', () => {
    expect(running('{"cw').command).toBeUndefined();
  });
});

describe('a failed write says it could not write', () => {
  /* The student's turn (2026-10-01): a maths figure asked of the image model,
     answered with the math command — the row must not say a picture was made. */
  it('a refused picture says it was not made — the tool call and the CLI line', () => {
    const steer: ToolResultMsg = {
      ...result('g1', 'Not generated: this picture is a maths figure ("circle", "sliced")'),
      toolName: 'generate_image',
      isError: true,
    };
    const direct = mapToolStep(
      call('g1', 'generate_image', { prompt: 'a circle sliced' }),
      steer,
      false,
    );
    expect(direct.data.failed).toBe(true);
    expect(direct.data.label).toBe('Could not make the image');
    const line = mapToolStep(
      call('g1', 'bash', { command: 'media generate image "a circle sliced"' }),
      { ...steer, toolName: 'bash' },
      false,
    );
    expect(line.data.failed).toBe(true);
    expect(line.data.label).toBe('Could not make the image');
    // A picture that was made still says so.
    expect(
      mapToolStep(
        call('g1', 'generate_image', { prompt: 'a fox' }),
        { ...steer, isError: false },
        false,
      ).data.label,
    ).toBe('Generated an image');
  });

  it('rewords the edit and making families, and nothing else', () => {
    const write = call('w1', 'write', { path: 'fox.png', content: 'x' });
    const refused: ToolResultMsg = {
      ...result('w1', 'Not written: fox.png is a picture'),
      toolName: 'write',
      isError: true,
    };
    const step = mapToolStep(write, refused, false);
    expect(step.data.failed).toBe(true);
    expect(step.data.label).toBe('Could not write the file');
    const ok = mapToolStep(write, { ...refused, isError: false }, false);
    expect(ok.data.label).toBe('Wrote a file');
    const ran = mapToolStep(
      call('b1', 'bash', { command: 'ls' }),
      { ...refused, toolName: 'bash' },
      false,
    );
    expect(ran.data.label).toBe('Ran a command');
  });
});

describe('a refused write says why, and names no file', () => {
  const refused = (id: string, out: string): ToolResultMsg => ({
    ...result(id, out),
    isError: true,
  });
  const reason =
    'Not written: sample.svg is hand-written SVG markup, and drawing SVGs is what the `svg` command is for.';

  /*
   * The user (2026-09-17, screenshot): "Could not write the file · sample.svg
   * +88" over eighty-eight green lines — "failed what exactly?" The reason was
   * in the tool result and nowhere on the row.
   */
  it("a refused whole-file write carries the tool's reason and no file", () => {
    const step = mapToolStep(
      call('w1', 'write', { path: 'sample.svg', content: '<svg>\n</svg>' }),
      refused('w1', reason),
      false,
    );
    expect(step.data.kind).toBe('edit');
    if (step.data.kind !== 'edit') return;
    expect(step.data.failed).toBe(true);
    expect(step.data.label).toBe('Could not write the file');
    expect(step.data.error).toBe(reason);
    expect(step.data.noFile).toBe(true);
    // The content is still there for the reveal — under the reason.
    expect(step.data.diff?.[0]?.lines.length).toBe(2);
  });

  it('a refused str_replace edit keeps its file: the file exists, the edit did not land', () => {
    const step = mapToolStep(
      call('e1', 'edit', { path: '/w/app.py', old_string: 'a', new_string: 'b' }),
      refused('e1', 'old_string not found'),
      false,
    );
    if (step.data.kind !== 'edit') return;
    expect(step.data.error).toBe('old_string not found');
    expect(step.data.noFile).toBeUndefined();
  });

  it('a write that landed carries neither', () => {
    const step = mapToolStep(
      call('w2', 'write', { path: 'a.txt', content: 'x' }),
      result('w2', 'Successfully wrote 1 bytes to /w/a.txt'),
      false,
    );
    if (step.data.kind !== 'edit') return;
    expect(step.data.error).toBeUndefined();
    expect(step.data.noFile).toBeUndefined();
  });
});

describe('a chained CLI line is its tool row (the user, 2026-10-20)', () => {
  const bash = (id: string, command: string) => call(id, 'bash', { command });
  const failed = (id: string, out: string): ToolResultMsg => ({
    ...result(id, out),
    isError: true,
  });
  const SNAP =
    'Page: "Wordle clone" — http://127.0.0.1:8000/\nHeadings: Wordle clone\n\n[1] button "Play"';

  it('`cd x && browser find "Play"` is a browser row naming what it looked for', () => {
    const step = mapToolStep(
      bash('b1', 'cd wordle-clone && browser find "Play"'),
      result('b1', SNAP),
      false,
    ).data;
    expect(step).toMatchObject({
      kind: 'browser-read',
      label: 'Searched the page in the browser',
      detail: 'Play',
      target: 'Play',
    });
  });

  it('a snapshot piped into head reads the page it reported, not the plumbing', () => {
    const step = mapToolStep(
      bash('b2', 'browser snapshot 2>&1 | head -30'),
      result('b2', SNAP),
      false,
    ).data;
    expect(step).toMatchObject({
      kind: 'browser-read',
      label: 'Read the page in the browser',
      detail: 'http://127.0.0.1:8000/',
      url: 'http://127.0.0.1:8000/',
      title: 'Wordle clone',
    });
  });

  it('two clicks in one line are one row with both targets', () => {
    const step = mapToolStep(
      bash('b3', 'browser click 2 2>&1 | head -2; browser click 3 2>&1 | head -2'),
      result('b3', 'Clicked element [2].\nClicked element [3].'),
      false,
    ).data;
    expect(step).toMatchObject({ kind: 'browser-click', target: 'element 2, element 3' });
  });

  it('a mixed line that failed in its build shows the build on the browser row', () => {
    const step = mapToolStep(
      bash('b4', 'npm run build && browser navigate localhost:3000'),
      failed('b4', 'error TS2322: Type string is not assignable\n\nCommand exited with code 1'),
      false,
    ).data;
    expect(step.kind).toBe('browser-navigate');
    expect(step.failed).toBe(true);
    expect((step as { output?: string }).output).toContain('TS2322');
  });

  it('a command with no row of its own is its native tool row', () => {
    const mail = mapToolStep(
      bash('g1', 'apple mail search --query "invoice"'),
      result('g1', '2 messages'),
      false,
    ).data;
    expect(mail).toMatchObject({ kind: 'connector', label: 'Searched Mail', detail: 'invoice' });
    expect((mail as { argsText?: string }).argsText).toBe('apple mail search --query "invoice"');

    const write = mapToolStep(
      bash('g2', 'cd notes && file write todo.md --content "buy milk"'),
      result('g2', 'Successfully wrote 8 bytes to todo.md'),
      false,
    ).data;
    expect(write).toMatchObject({ kind: 'edit', label: 'Wrote a file' });

    const ask = mapToolStep(bash('g3', 'coordinate ask "Which colour?"'), undefined, true).data;
    expect(ask.kind).toBe('tool');
    expect(ask.label).not.toMatch(/command/i);
  });

  it('`pi-tool <connector> <tool>` is a connector row', () => {
    const step = mapToolStep(
      bash('p1', 'pi-tool time get_current_time --timezone=UTC'),
      result('p1', '12:00'),
      false,
    ).data;
    expect(step).toMatchObject({
      kind: 'connector',
      label: 'Used time',
      detail: 'get current time',
    });
  });

  it('reading a command’s guide is a tool row, not a terminal one', () => {
    const step = mapToolStep(
      bash('h1', 'browser --help 2>&1 | grep -i find'),
      result('h1', '  browser find   Find text on the page'),
      false,
    ).data;
    expect(step).toMatchObject({ kind: 'tool', label: 'Read the guide for browser' });
    expect((step as { argsText?: string }).argsText).toBe('browser --help 2>&1 | grep -i find');
  });

  it('a plain shell line keeps its honest terminal row — the control', () => {
    const step = mapToolStep(bash('s1', 'ls -la'), result('s1', 'total 8'), false).data;
    expect(step).toMatchObject({ kind: 'bash', label: 'Ran a command' });
  });
});

describe("pi's batch edit shows its diff", () => {
  it('diffs every pair, counts them all, and marks where one pair ends', () => {
    const step = mapToolStep(
      call('e9', 'edit', {
        path: 'motion/outro/index.html',
        edits: [
          { oldText: '  .glow { width: 400px; }', newText: '  .glow { width: 480px; }' },
          {
            oldText: 'tl.to(a, { x: 0 }, 1.0);',
            newText: 'tl.to(a, { x: 0 }, 1.2);\ntl.to(b, { y: 0 }, 1.4);',
          },
        ],
      }),
      result('e9', 'Edited motion/outro/index.html (2 changes)'),
      false,
    ).data as { diff?: { added?: number; deleted?: number; lines: { kind: string }[] }[] };
    const d = step.diff?.[0];
    expect(d).toBeDefined();
    expect(d?.added).toBe(3);
    expect(d?.deleted).toBe(2);
    expect(d?.lines.filter((l) => l.kind === 'hunk')).toHaveLength(1);
  });
});
