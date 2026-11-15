/**
 * WHAT THE CONTEXT RING OPENS: the reading, a coloured bar, Compact, and how far off
 * auto-compaction is. Nothing else. The user (2026-11-14): "too many words too much
 * complexity and spacing in the context area … clicking can show a colored bar, that
 * text off to the left side above the colored fill bar instead of centered over the
 * button and then a compact button and then maybe some text saying nk until
 * autocompact". The full breakdown (each part, each tool) stays in the Overview
 * panel's Context card.
 */
import { Button } from '@bobble/ui';
import type { CSSProperties } from 'react';
import { useState } from 'react';
import { compactSession } from '../../state/pi-connect';
import { usePiStore } from '../../state/pi-slice';
import { contextTone } from '../overview/overview-logic';
import { contextLine, untilAutoCompact } from './context-words';

export function ContextPopoverBody({
  value,
  usedTokens,
  window,
}: {
  /** Fullness, 0..1. */
  value: number;
  usedTokens: number;
  window: number;
}) {
  const busy = usePiStore((s) => s.agent.isStreaming || s.promptInFlight);
  const compacting = usePiStore((s) => s.agent.isCompacting);
  const hasChat = usePiStore((s) => s.messages.some((m) => m.kind === 'user'));
  const [said, setSaid] = useState<string | null>(null);
  const percent = value * 100;
  const fill = Math.min(100, Math.max(0, percent));
  const tone = contextTone(value);

  const compact = async (): Promise<void> => {
    setSaid(null);
    const res = await compactSession();
    setSaid(
      res.ok
        ? 'Compacted'
        : /reply|streaming|busy|running/i.test(res.error ?? '')
          ? 'Wait for the reply'
          : 'Could not compact',
    );
  };
  const aside = compacting ? null : (said ?? untilAutoCompact(usedTokens, window));

  return (
    <div className="pd-ctx-pop" data-testid="composer-context-panel">
      <p className="pd-ctx-pop-line">{contextLine(usedTokens, window, percent)}</p>
      <div className="pd-ctx-bar" aria-hidden>
        <span
          className="pd-ctx-seg pd-ctx-seg--fill"
          data-tone={tone === 'ok' ? undefined : tone}
          style={{ width: `${fill}%`, '--pd-fill': Math.max(1, fill) } as CSSProperties}
        />
      </div>
      <div className="pd-ctx-pop-foot">
        <Button
          size="sm"
          variant="outline"
          className="pd-ctx-pop-compact"
          disabled={!hasChat || busy || compacting}
          title={busy ? 'Wait for the reply to finish' : 'Summarise the chat so far, like /compact'}
          onClick={() => void compact()}
          data-testid="composer-context-compact"
        >
          {compacting ? 'Compacting…' : 'Compact'}
        </Button>
        {aside !== null ? <span className="pd-ctx-pop-aside">{aside}</span> : null}
      </div>
    </div>
  );
}
