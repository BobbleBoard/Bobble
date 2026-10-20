/**
 * SOURCES — the web pages this chat saw, newest turn first, each one click from
 * the canvas browser. Five show; the rest are one "Show all" away.
 *
 * It used to be a card under every answer that used the web. The user
 * (2026-10-19): it "should be part of the session overview rail on the right,
 * not put outright". So the answer keeps its citation chips, and the list of
 * everything the chat read lives here, in the rail's own row anatomy: the
 * site's icon, the page's title on one line, the site's name under it.
 */
import { useOpenUrl } from '@bobble/ui';
import { useMemo, useState } from 'react';
import { usePiStore } from '../../state/pi-slice';
import { SourceFavicon } from '../sources/SourceFavicon';
import { openOutside } from '../sources/SourceRow';
import { bestTitle, cleanTitle, siteLabel, type TurnSource } from '../sources/source-model';
import { chatSources } from '../sources/turn-sources';
import { useSourceMeta } from '../sources/use-source-meta';
import { OverviewCard, OverviewRow } from './OverviewCard';
import { useTranscriptKey } from './use-transcript-key';

export const SOURCES_FIRST = 5;

function SourceItem({ source }: { source: TurnSource }) {
  const openUrl = useOpenUrl();
  // Mounted only while shown, so a folded row asks main nothing.
  const meta = useSourceMeta(source.url);
  const name = siteLabel(meta?.siteName, source.host);
  const title = cleanTitle(
    bestTitle(source.title, meta?.title) ?? source.url,
    meta?.siteName,
    source.host,
  );
  return (
    <OverviewRow
      icon={<SourceFavicon icon={meta?.icon} host={source.host} name={meta?.siteName} size={16} />}
      text={title}
      sub={name}
      title={source.url}
      // The way every source row opens a page: the canvas browser, else outside.
      onClick={() => (openUrl !== undefined ? openUrl(source.url) : openOutside(source.url))}
      testid="overview-source"
    />
  );
}

/** The card for a given list — nothing at all when the chat read no pages. */
export function SourcesList({ sources }: { sources: readonly TurnSource[] }) {
  const [all, setAll] = useState(false);
  if (sources.length === 0) return null;
  const shown = all ? sources : sources.slice(0, SOURCES_FIRST);
  return (
    <OverviewCard title="Sources" meta={sources.length} testid="overview-sources">
      <div className="pd-overview-rows">
        {shown.map((s) => (
          <SourceItem key={s.key} source={s} />
        ))}
        {sources.length > SOURCES_FIRST ? (
          <button
            type="button"
            className="pd-overview-more pd-focusable"
            aria-expanded={all}
            onClick={() => setAll((v) => !v)}
            data-testid="overview-sources-more"
          >
            {all ? 'Show less' : 'Show all'}
          </button>
        ) : null}
      </div>
    </OverviewCard>
  );
}

export function SourcesCard() {
  const key = useTranscriptKey();
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` changes exactly when a tool result lands or the chat changes; reading messages per streamed token would redo this for nothing
  const sources = useMemo(() => chatSources(usePiStore.getState().messages), [key]);
  return <SourcesList sources={sources} />;
}
