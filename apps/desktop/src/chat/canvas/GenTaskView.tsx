/**
 * A BACKGROUND GENERATION, SEEN — everything it has made, in the order it was
 * made, each the way the chat shows it (the same MediaCard: a 3D model turns in
 * its viewer, a picture opens, a clip plays).
 *
 * The user (2026-11-29): "show models in 3d viewer … all in sequence as they're
 * made". The newest is at the foot and the view follows it while you are at the
 * foot already. A viewer is a WebGL context and a page gets about sixteen, so a
 * card mounts only while it is near the visible part of the list and gives its
 * context back when it scrolls far away; its box keeps its place meanwhile.
 *
 * `GenTaskPreview` is the latest one alone, for the unfolded row.
 */
import type { BackgroundGenOutput, BackgroundTask } from '@bobble/canvas';
import { type JSX, type ReactNode, useEffect, useRef, useState } from 'react';
import { MediaCard } from '../../media/MediaCard';
import { mediaItemForPath } from '../thread-media';

/** Mounts its children only while near the viewport. */
function NearView({ height, children }: { height: number; children: ReactNode }): JSX.Element {
  const ref = useRef<HTMLDivElement | null>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (el === null || typeof IntersectionObserver === 'undefined') {
      setNear(true);
      return undefined;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) setNear(e.isIntersecting);
      },
      { rootMargin: '400px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} className="pd-gen-task-slot" style={{ minHeight: near ? undefined : height }}>
      {near ? children : null}
    </div>
  );
}

function OutputCard({ output, task }: { output: BackgroundGenOutput; task: BackgroundTask }) {
  const item = mediaItemForPath(output.path);
  if (item === null) return <p className="pd-gen-task-file">{output.name}</p>;
  const gen = task.gen;
  return (
    <figure className="pd-gen-task-item" data-live={output.live === true ? 'true' : undefined}>
      <NearView height={output.kind === 'audio' ? 72 : 240}>
        <MediaCard item={item} />
      </NearView>
      <figcaption className="pd-gen-task-caption">
        {output.prompt !== undefined ? (
          <span className="pd-gen-task-for">{output.prompt}</span>
        ) : null}
        <span className="pd-gen-task-name" title={output.path}>
          {output.name}
        </span>
        {output.live === true && gen?.stage !== undefined ? (
          <span className="pd-gen-task-stage">
            {gen.stage}
            {gen.percent !== undefined ? ` · ${Math.round(gen.percent)}%` : ''}
          </span>
        ) : null}
      </figcaption>
    </figure>
  );
}

/** Everything a background generation has made, oldest first (the eye's view). */
export function GenTaskView({ task }: { task: BackgroundTask }): JSX.Element {
  const outputs = task.gen?.outputs ?? [];
  const foot = useRef<HTMLDivElement | null>(null);
  const count = outputs.length;
  useEffect(() => {
    if (count === 0) return;
    const el = foot.current;
    const scroller = el?.closest('.pd-scroll');
    if (el === null || scroller === null || scroller === undefined) return;
    // Follow the newest only from the foot: someone looking at an earlier one keeps it.
    const atFoot = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 320;
    if (atFoot) el.scrollIntoView({ block: 'end' });
  }, [count]);
  const live = task.state === 'running' || task.state === 'waiting';
  return (
    <div className="pd-gen-task" data-testid={`gen-task-view-${task.id}`}>
      {/* One prompt for the whole job only when its outputs do not carry their own. */}
      {task.gen?.prompt !== undefined && !outputs.some((o) => o.prompt !== undefined) ? (
        <p className="pd-gen-task-prompt">{task.gen.prompt}</p>
      ) : null}
      {outputs.length === 0 ? (
        <p className="pd-gen-task-empty">
          {live ? (task.gen?.stage ?? 'Starting…') : 'Nothing was made.'}
        </p>
      ) : (
        outputs.map((o) => <OutputCard key={o.path} output={o} task={task} />)
      )}
      {live && outputs.every((o) => o.live !== true) && outputs.length > 0 ? (
        <p className="pd-gen-task-empty">
          {task.gen?.stage ?? 'Making the next one…'}
          {task.gen?.percent !== undefined ? ` · ${Math.round(task.gen.percent)}%` : ''}
        </p>
      ) : null}
      <div ref={foot} />
    </div>
  );
}

/** The latest thing it made, for the unfolded row (null when there is none yet). */
export function GenTaskPreview({ task }: { task: BackgroundTask }): JSX.Element | null {
  const last = task.gen?.outputs.at(-1);
  if (last === undefined) return null;
  const item = mediaItemForPath(last.path);
  if (item === null) return null;
  return (
    <div className="pd-gen-task-preview">
      <MediaCard item={item} />
    </div>
  );
}
