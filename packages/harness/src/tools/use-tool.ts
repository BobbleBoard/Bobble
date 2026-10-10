/**
 * `use` — call a tool the model has been TOLD about but which is not in its
 * advertised tool list.
 *
 * This was meant to make a capability cost nothing: the advertised set stays
 * fixed, no turn pays a re-prefill, a capability just names the tools it may now
 * use and `use` carries the call. Measured against the running server: told about
 * `mac_snapshot` in prose, the model emitted
 * `use({tool:"mac_snapshot",args:{app:"Safari"}})` correctly on the first try.
 *
 * IT ONLY REACHES OUR OWN TOOLS. It dispatches through the registry in
 * ./tool-registry.ts, which captures each tool's real `execute` as it registers —
 * and every extension gets its OWN api object, so the registry holds the harness's
 * tools and nothing else. pi's ExtensionAPI exposes `getAllTools()` (name,
 * description, parameters — no `execute`) and no `getToolDefinition`, so there is
 * no seam to dispatch another extension's tool. Measured: `use({tool:
 * "browser_click"})` and `use({tool:"mac_click"})` both answered "There is no tool
 * called …" while both tools were plainly loaded.
 *
 * So this is a fallback for HARNESS tools only. Anything a turn cannot proceed
 * without belongs in the preset (see ALWAYS_BROWSER_TOOLS).
 */

import type { ExtensionAPI } from '@mariozechner/pi-coding-agent';
import { Type } from '@sinclair/typebox';
import type { ToolRegistry } from './tool-registry.js';

export const USE_TOOL_NAME = 'use';

/** Names that must never be reachable this way — `use` calling itself, mainly. */
const NEVER = new Set([USE_TOOL_NAME]);

export interface UseToolOptions {
  readonly registry: ToolRegistry;
  /** Tools the model already has advertised — it should call those directly. */
  readonly active: () => readonly string[];
  /**
   * The command line a tool answers to when the CLI is the interface, or null
   * when it has none.
   *
   * This turns the one dead end this tool can produce into a redirect. MEASURED
   * on a real run: asked for `mac_snapshot` — which belongs to another
   * extension and so is genuinely unreachable HERE — the model was told to
   * "use what you already have", gave up on Mac control entirely, and fell back
   * to `bash open -a "TextEdit"`, which brings the app to the front and takes
   * the user's screen. The tool it wanted existed the whole time, as
   * `mac snapshot`.
   */
  readonly cliCommandForTool?: (toolName: string) => string | null;
  /**
   * The harness's per-tool rules, for the call this tool makes itself.
   *
   * pi fires `tool_call` for `use`, not for the tool it names, so a rule keyed
   * on that tool's name never saw it: `use({tool: "write", …})` put on disk
   * what the same `write` made directly is refused. Returns the refusal, or
   * undefined to let the call run.
   */
  readonly admit?: (toolName: string, args: unknown) => string | undefined;
  /**
   * A tool's CURRENT name for a name it used to have (`calendar_list_events` →
   * `apple_calendar_list`, since the Apple apps became a connector). An old
   * name is the same request; it should reach the same tool.
   */
  readonly currentName?: (toolName: string) => string;
}

export function registerUseTool(pi: ExtensionAPI, opts: UseToolOptions): void {
  pi.registerTool({
    name: USE_TOOL_NAME,
    label: 'Use',
    description:
      'Fallback: call a tool by name when it is not in your tool list. Prefer calling a tool ' +
      'directly when you can see it — after `capability` turns a group on, those tools appear ' +
      'in your list and should be called normally. Use this only if one you were told about ' +
      'is still not callable.',
    promptSnippet: 'Call a tool a capability made available',
    parameters: Type.Object({
      tool: Type.String({ description: 'The tool name, exactly as the capability named it.' }),
      args: Type.Optional(
        Type.Object({}, { additionalProperties: true, description: "That tool's arguments." }),
      ),
    }),
    async execute(id, params, ...rest) {
      const p = (params ?? {}) as { tool?: unknown; args?: unknown };
      const asked = typeof p.tool === 'string' ? p.tool.trim() : '';
      const name = asked === '' ? '' : (opts.currentName?.(asked) ?? asked);
      if (name === '' || NEVER.has(name)) {
        return {
          content: [{ type: 'text', text: 'Pass the name of the tool you want to call.' }],
          details: undefined,
        };
      }
      const target = opts.registry.get(name);
      if (target === undefined) {
        // It may be unreachable HERE and perfectly reachable as a command.
        const command = opts.cliCommandForTool?.(name) ?? null;
        if (command !== null) {
          return {
            content: [
              {
                type: 'text',
                text:
                  `"${name}" is not callable this way, but it is right here as a command: run ` +
                  `\`${command}\` in bash. \`${command.split(' ')[0]} --help\` lists the rest ` +
                  'of that group.',
              },
            ],
            details: undefined,
          };
        }
        // Say what IS reachable — a bare "unknown tool" invites another guess.
        // And do NOT say "turn on the capability that provides it": that advice
        // cannot work inside this reply (see the header), so a model that follows
        // it calls `capability` and then loops on the same unreachable name. It
        // did exactly that, four times, before falling back to a selenium script.
        const known = opts.registry.names().slice(0, 40).join(', ');
        return {
          content: [
            {
              type: 'text',
              text:
                `"${name}" cannot be called this way. This tool only reaches: ${known}. ` +
                'Do not retry it or try to turn it on — nothing you do in this reply will make ' +
                'it callable. Use what you already have, or finish and say what you need.',
            },
          ],
          details: undefined,
        };
      }
      const args = p.args !== undefined && p.args !== null ? p.args : {};
      /* Thrown, so pi hands it back as an error result — exactly what the same
         call made directly gets when the hook refuses it. */
      const refused = opts.admit?.(name, args);
      if (refused !== undefined) throw new Error(refused);
      // The target's own errors belong to the target — let them surface as its
      // result rather than being reworded here.
      return (await target.execute(id, args, ...rest)) as never;
    },
  });
}
