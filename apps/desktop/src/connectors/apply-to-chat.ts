/**
 * A CONNECTOR SWITCH APPLIES TO THIS CHAT.
 *
 * pi reads its connectors when a session starts — the MCP registry, and the
 * Apple apps / Google Workspace settings through the env main builds at spawn.
 * So a flip re-opens the chat's own session once the person stops flipping
 * (debounced) and once no reply is running — never under a reply. The prompt
 * changes with it (the commands are named there), so the next message reads
 * the prompt once; that is the cost of the model knowing what it now has.
 *
 * Shared by the composer's + menu, the Connectors page, Settings → Extensions
 * and onboarding (where there is no session yet, so it is a no-op).
 */
import { usePiStore } from '../state/pi-slice';

const SETTLE_MS = 800;
let applyTimer: ReturnType<typeof setTimeout> | null = null;
let waitingForIdle: (() => void) | null = null;

/** Re-open this chat's session so pi reads its connectors again — when it is quiet. */
export function applyToThisChat(): void {
  if (applyTimer !== null) clearTimeout(applyTimer);
  applyTimer = setTimeout(() => {
    applyTimer = null;
    const busy = () => {
      const s = usePiStore.getState();
      return s.agent.isStreaming || s.promptInFlight;
    };
    const run = async () => {
      const sessionFile = usePiStore.getState().session?.sessionFile;
      const { restartPi } = await import('../state/pi-connect');
      await restartPi(sessionFile !== undefined ? { sessionPath: sessionFile } : undefined);
    };
    if (!busy()) {
      void run();
      return;
    }
    if (waitingForIdle !== null) return;
    waitingForIdle = usePiStore.subscribe(() => {
      if (busy()) return;
      waitingForIdle?.();
      waitingForIdle = null;
      void run();
    });
  }, SETTLE_MS);
}
