/**
 * A media card's file, loaded — or tried again, or left out (media-load.ts).
 *
 * `element` mode is for a picture: the <img> is the test, so the card mounts
 * it unseen and listens. `probe` mode is for a clip, a sound or a mesh, whose
 * surfaces draw their own failures: main is asked up front whether there is a
 * file worth a card, and the answer is the load.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { pdFileUrl } from '../chat/canvas/file-preview';
import {
  afterFailedLoad,
  type MediaProbe,
  probeFromResponse,
  probeShowsFile,
  retryUrl,
} from './media-load';

export type MediaLoadState = 'loading' | 'ready' | 'waiting' | 'gone';

/**
 * What is at `path`, asked of pd-file:// itself — the server the element loads
 * from, so a file it refuses is refused here too (the fs channel reads past
 * that fence and would call the probe's "forbidden" picture present). Only when
 * that answer is unreadable is the fs channel asked whether the file exists.
 */
export async function probeMedia(path: string): Promise<MediaProbe> {
  try {
    const r = await fetch(pdFileUrl(path), {
      headers: { Range: 'bytes=0-0' },
      cache: 'no-store',
    });
    const probe = probeFromResponse(
      r.status,
      r.headers.get('content-range'),
      r.headers.get('content-length'),
    );
    void r.body?.cancel().catch(() => undefined);
    if (probe.kind !== 'unknown') return probe;
  } catch {
    // Unreadable — fall through to the fs channel.
  }
  try {
    const res = await window.piDesktop.invoke('fs:read-file', { path, maxBytes: 0 });
    if (res?.reason === 'missing') return { kind: 'missing' };
  } catch {
    // Nothing more to learn.
  }
  return { kind: 'unknown' };
}

export interface MediaLoad {
  readonly state: MediaLoadState;
  /** Tries so far; key the element by it so a retry is a fresh element. */
  readonly attempt: number;
  /** The URL to load — a new one per retry, so it is not the cached failure. */
  readonly src: string;
  readonly onLoad: () => void;
  readonly onError: () => void;
}

export function useMediaLoad(
  path: string,
  mode: 'element' | 'probe',
  /** Already known good (the waiting card just showed it): no probe, no wait. */
  knownGood = false,
): MediaLoad {
  const initial: MediaLoadState = knownGood && mode === 'probe' ? 'ready' : 'loading';
  const [load, setLoad] = useState<{ path: string; state: MediaLoadState; attempt: number }>({
    path,
    state: initial,
    attempt: 0,
  });
  if (load.path !== path) setLoad({ path, state: initial, attempt: 0 });

  // Per path: when the first failure was, how many, the last size seen.
  const history = useRef({
    path,
    failures: 0,
    firstAt: 0,
    lastBytes: undefined as number | undefined,
  });
  if (history.current.path !== path) {
    history.current = { path, failures: 0, firstAt: 0, lastBytes: undefined };
  }
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      if (timer.current !== null) clearTimeout(timer.current);
    };
  }, []);

  const retryLater = useCallback(
    (inMs: number) => {
      const go = (): void => {
        if (!live.current || history.current.path !== path) return;
        // Only while the chat is on screen: a hidden window waits to be seen.
        if (document.visibilityState !== 'visible') {
          const onVisible = (): void => {
            if (document.visibilityState !== 'visible') return;
            document.removeEventListener('visibilitychange', onVisible);
            go();
          };
          document.addEventListener('visibilitychange', onVisible);
          return;
        }
        setLoad((l) => (l.path === path ? { path, state: 'loading', attempt: l.attempt + 1 } : l));
      };
      timer.current = setTimeout(go, inMs);
    },
    [path],
  );

  const failed = useCallback(
    (known?: MediaProbe) => {
      const h = history.current;
      if (h.path !== path) return;
      h.failures += 1;
      if (h.failures === 1) h.firstAt = Date.now();
      setLoad((l) => (l.path === path && l.state === 'loading' ? { ...l, state: 'waiting' } : l));
      void (known !== undefined ? Promise.resolve(known) : probeMedia(path)).then((probe) => {
        if (!live.current || history.current.path !== path) return;
        const verdict = afterFailedLoad({
          probe,
          failures: h.failures,
          sinceFirstMs: Date.now() - h.firstAt,
          lastBytes: h.lastBytes,
        });
        if (probe.kind === 'file') h.lastBytes = probe.bytes;
        if (verdict.next === 'drop') {
          setLoad((l) => (l.path === path ? { ...l, state: 'gone' } : l));
          return;
        }
        retryLater(verdict.inMs);
      });
    },
    [path, retryLater],
  );

  // Probe mode: each try is the question itself.
  useEffect(() => {
    if (mode !== 'probe' || load.state !== 'loading' || load.path !== path) return;
    let cancelled = false;
    void probeMedia(path).then((probe) => {
      if (cancelled || !live.current) return;
      if (probeShowsFile(probe)) {
        setLoad((l) => (l.path === path ? { ...l, state: 'ready' } : l));
      } else {
        failed(probe);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [mode, load.state, load.path, path, failed]);

  const onLoad = useCallback(() => {
    setLoad((l) => (l.path === path && l.state !== 'gone' ? { ...l, state: 'ready' } : l));
  }, [path]);
  const onError = useCallback(() => {
    if (mode === 'element') failed();
  }, [mode, failed]);

  return {
    state: load.state,
    attempt: load.attempt,
    src: retryUrl(pdFileUrl(path), load.attempt),
    onLoad,
    onError,
  };
}
