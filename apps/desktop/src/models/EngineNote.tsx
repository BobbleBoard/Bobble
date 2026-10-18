/**
 * "COMES WITH ITS OWN ENGINE" — said on the Download, before it is pressed.
 *
 * The user: "just note right there on download will download specialized engine
 * to run this model". A model on an engine variant fetches a second thing, from
 * a second publisher, and that is worth one quiet line where the decision is
 * made rather than a surprise in the progress bar. The engine's reason
 * (`why`) rides along as the hover title for anyone who wants it.
 */

import { IconCpu } from '@pi-desktop/ui';
import type { JSX } from 'react';
import { engineNote, engineWhy } from './recommended-catalog';

export function EngineNote({
  variantId,
  className = '',
  testid = 'engine-note',
}: {
  readonly variantId: string;
  readonly className?: string;
  readonly testid?: string;
}): JSX.Element | null {
  const text = engineNote(variantId);
  if (text === undefined) return null;
  return (
    <span
      data-testid={testid}
      title={`${text} ${engineWhy(variantId) ?? ''}`.trim()}
      className={`flex items-center gap-1 text-caption text-text-muted ${className}`}
    >
      <IconCpu size={12} className="shrink-0" aria-hidden />
      <span className="min-w-0 truncate">{text}</span>
    </span>
  );
}
