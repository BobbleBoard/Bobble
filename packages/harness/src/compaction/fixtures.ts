/**
 * Conversations for the compaction tests: messages in pi-ai's shapes, built small.
 * Used only by the `*.test.ts` files beside it.
 */
import type {
  AssistantMessage,
  ImageContent,
  Message,
  TextContent,
  ToolResultMessage,
  UserMessage,
} from '@mariozechner/pi-ai';

export function user(text: string, timestamp = 1): UserMessage {
  return { role: 'user', content: [{ type: 'text', text }], timestamp };
}

export function assistant(content: AssistantMessage['content'], timestamp = 2): AssistantMessage {
  return {
    role: 'assistant',
    content,
    api: 'openai-completions',
    provider: 'test',
    model: 'test',
    usage: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason: 'toolUse',
    timestamp,
  };
}

export function call(id: string, name: string, args: Record<string, unknown>): AssistantMessage {
  return assistant([{ type: 'toolCall', id, name, arguments: args }]);
}

export function result(
  id: string,
  toolName: string,
  text: string,
  opts: { isError?: boolean; picture?: boolean } = {},
): ToolResultMessage {
  const content: (TextContent | ImageContent)[] = [{ type: 'text', text }];
  if (opts.picture === true)
    content.push({ type: 'image', data: 'iVBORw0KGgo=', mimeType: 'image/png' });
  return {
    role: 'toolResult',
    toolCallId: id,
    toolName,
    content,
    isError: opts.isError ?? false,
    timestamp: 3,
  };
}

/** One step: a `read` of `path` and its output of `chars` characters (many lines). */
export function readStep(n: number, chars = 4000, path = `src/file${n}.ts`): Message[] {
  const line = `// line of ${path} `.padEnd(79, 'x');
  const body = Array.from({ length: Math.ceil(chars / 80) }, () => line).join('\n');
  return [call(`c${n}`, 'read', { path }), result(`c${n}`, 'read', body)];
}

/** The task, the app's note beside it, then `steps` read steps. */
export function conversation(steps: number, chars = 4000): Message[] {
  const out: Message[] = [
    user('Build a weather dashboard page in weather.html with a dark theme and no frameworks.'),
    user('Working folder: workspace'),
  ];
  for (let i = 0; i < steps; i++) out.push(...readStep(i, chars));
  return out;
}

/** A well-formed checkpoint answer, as a model would write it. */
export const GOOD_SUMMARY = `## Goal
- Build a weather dashboard in weather.html
## Constraints
- Dark theme
- No frameworks
## Done
- Read the source files
## Decisions
- **Plain CSS grid**: no frameworks allowed
## Files
- weather.html: the page skeleton
## Errors and fixes
- (none)
## Open tasks
- Add the forecast panel
- Wire the data
## Next step
- Write the forecast panel into weather.html`;
