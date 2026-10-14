/**
 * CONTEXT — how full the model's window is. The same reading as the
 * composer's ring (use-context-gauge.ts), drawn as a bar that turns amber
 * above three quarters and red above nine tenths, with the counts under it.
 * The chevron opens what the number means and what happens when it fills.
 */
import { useState } from 'react';
import { useLlmStore } from '../../state/llm-store';
import { useContextGauge } from '../use-context-gauge';
import { OverviewCard } from './OverviewCard';
import { contextTone, formatCount } from './overview-logic';

export function ContextCard() {
  const { gauge, contextWindow } = useContextGauge();
  const modelName = useLlmStore((s) => s.status.model?.displayName ?? null);
  const [expanded, setExpanded] = useState(false);

  if (gauge === null) {
    return (
      <OverviewCard title="Context" testid="overview-context">
        <p className="pd-overview-note">Fills as the conversation grows</p>
      </OverviewCard>
    );
  }

  const percent = Math.round(gauge.value * 100);
  const tone = contextTone(gauge.value);
  return (
    <OverviewCard
      title="Context"
      meta={`${percent}%`}
      metaTone={tone === 'ok' ? undefined : tone}
      expanded={expanded}
      onToggle={() => setExpanded((v) => !v)}
      testid="overview-context"
    >
      <div className="pd-overview-context">
        {/* Decorative: the percentage beside the title says the same in words. */}
        <div className="pd-overview-meter" aria-hidden data-tone={tone}>
          <span className="pd-overview-meter-fill" style={{ width: `${percent}%` }} />
        </div>
        {contextWindow > 0 && gauge.usedTokens > 0 ? (
          <p className="pd-overview-note" data-testid="overview-context-tokens">
            {formatCount(gauge.usedTokens)} of {formatCount(contextWindow)} tokens
          </p>
        ) : null}
        {expanded ? (
          <div className="pd-overview-details" data-testid="overview-context-details">
            <p>
              Everything {modelName ?? 'the model'} reads at once: this chat, its files, its tools.
            </p>
            <p>Bobble trims older steps to keep room for the answer when it fills.</p>
          </div>
        ) : null}
      </div>
    </OverviewCard>
  );
}
