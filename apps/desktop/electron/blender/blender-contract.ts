/**
 * Blender, connected in one click (packages/mac-connectors blender-bridge.ts).
 * Composed into ../ipc-contract.ts.
 *
 *  - `blender:status`: is the bridge in Blender's startup folder, is Blender
 *    open, and is anything answering on its port right now (ours, or Blender
 *    Lab's add-on, which speaks the same wire)?
 *  - `blender:connect` / `blender:disconnect`: put the bridge in, take it out.
 */

export type BlenderListener =
  /** Bobble's bridge answered a ping. */
  | 'bobble'
  /** Something answered but not as our bridge: Blender Lab's MCP add-on. */
  | 'lab'
  /** Nothing listens. */
  | 'none';

export interface BlenderBridgeState {
  /** The bridge is current in every Blender version on this Mac. */
  readonly connected: boolean;
  /** Blender Lab's add-on is installed in some version (it works too). */
  readonly labInstalled: boolean;
  /** Blender has opened at least once (it has a settings folder). */
  readonly hasOpened: boolean;
  readonly running: boolean;
  readonly listening: BlenderListener;
}

export interface BlenderConnectResult {
  readonly ok: boolean;
  readonly message: string;
  readonly state: BlenderBridgeState;
}

export type BlenderInvokeMap = {
  'blender:status': { request: undefined; response: BlenderBridgeState };
  'blender:connect': { request: undefined; response: BlenderConnectResult };
  'blender:disconnect': { request: undefined; response: BlenderConnectResult };
};

export const BLENDER_INVOKE_CHANNELS = [
  'blender:status',
  'blender:connect',
  'blender:disconnect',
] as const satisfies readonly (keyof BlenderInvokeMap)[];
