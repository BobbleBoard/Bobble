/**
 * THE SANDBOX DESKTOP, LIVE IN THE CANVAS — the computer-use surface fed from the VM.
 *
 * When the model uses the sandbox computer's desktop (`sandbox_screen`, or
 * `sandbox screen …` in the CLI), the Activity tab becomes the same computer-use
 * surface a Mac app gets — but its frames are the VM's screen, read from the
 * guest agent a couple of times a second while the surface is on screen, and
 * nothing at all while it is not. The VM is never woken for it: an asleep VM
 * shows as such.
 */
import type {
  MacMonitorDecodedFrame,
  MacMonitorFeed,
  MacMonitorSessionState,
} from '@bobble/canvas';

const POLL_MS = 500;
const RECT = { x: 0, y: 0, w: 1280, h: 800 };

export function isSandboxDesktopCall(toolName: string, command: string | undefined): boolean {
  if (toolName === 'sandbox_screen') return true;
  return command !== undefined && /(?:^|[;&|]\s*)sandbox\s+screen\b/.test(command.trim());
}

class SandboxDesktopFeed implements MacMonitorFeed {
  #frame: MacMonitorDecodedFrame | null = null;
  #listeners = new Set<() => void>();
  #active = false;
  #timer: ReturnType<typeof setTimeout> | null = null;
  #seq = 0;
  #times: number[] = [];
  #state: MacMonitorSessionState = {
    active: true,
    appName: 'Sandbox desktop',
    stream: 'starting',
    streamError: null,
    wallpaperUrl: null,
    rect: RECT,
    statusText: 'Sandbox computer',
    cursorState: 'idle',
    cursor: null,
    bubbleVisible: false,
    captureDenied: false,
  };

  getSession(): MacMonitorSessionState {
    return this.#state;
  }
  getFrame(): MacMonitorDecodedFrame | null {
    return this.#frame;
  }
  getAxScene(): null {
    return null;
  }
  getWallpaper(): null {
    return null;
  }
  getFps(): number {
    const now = performance.now();
    this.#times = this.#times.filter((t) => now - t < 3000);
    return this.#times.length / 3;
  }
  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }
  setActive(active: boolean): void {
    if (active === this.#active) return;
    this.#active = active;
    if (active) void this.#tick();
    else if (this.#timer !== null) {
      clearTimeout(this.#timer);
      this.#timer = null;
    }
  }

  #emit(): void {
    for (const l of this.#listeners) l();
  }

  async #tick(): Promise<void> {
    if (!this.#active) return;
    const shot = await window.piDesktop.invoke('vm:desktop-shot', undefined).catch(() => null);
    if (shot?.ok === true && shot.png !== undefined) {
      try {
        const bytes = Uint8Array.from(atob(shot.png), (c) => c.charCodeAt(0));
        const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
        const rect = { x: 0, y: 0, w: shot.width ?? RECT.w, h: shot.height ?? RECT.h };
        this.#frame?.bitmap?.close();
        this.#seq += 1;
        this.#frame = { seq: this.#seq, t: Date.now(), bitmap, rect, windows: [] };
        this.#times.push(performance.now());
        if (this.#state.stream !== 'live') {
          this.#state = { ...this.#state, stream: 'live', streamError: null, rect };
        }
      } catch {
        /* a bad frame: keep the last one */
      }
    } else if (this.#state.stream !== 'unavailable') {
      this.#state = {
        ...this.#state,
        stream: 'unavailable',
        streamError: shot?.message ?? 'The sandbox desktop is not running.',
      };
    }
    this.#emit();
    if (this.#active) this.#timer = setTimeout(() => void this.#tick(), POLL_MS);
  }
}

export const sandboxDesktopFeed = new SandboxDesktopFeed();
