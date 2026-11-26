/**
 * DRAGGING A FILE IN — a blue edge, not a modal.
 *
 * The user: "I don't like the drag and drop modal, it should just highlight the
 * border of the chat area in blue with a little inward going blue glow, if
 * hovering over any button on the left sidebar, act as if they were clicked on
 * and then the drag and drop occurred."
 *
 * The user is right about the modal and for the reason this app keeps relearning: a
 * covering card ANSWERS a question nobody asked ("where can I drop this?" — the
 * answer is "anywhere") while HIDING the one thing you were looking at, which is
 * the chat you are about to drop into. An edge glow says the same thing without
 * taking the screen.
 *
 * THE SIDEBAR HOVER is the better half of the idea. Holding a file over a chat
 * row opens that chat, so the drop lands where you are pointing — the file goes
 * to the conversation you meant rather than the one you happened to leave open.
 * The activation is the row's OWN click handler, so a row that opens a project,
 * a studio or a new chat all behave the way they already do.
 *
 * EACH PLACE A FILE CAN LAND LIGHTS UP ON ITS OWN (the user, 2026-11-26, D33):
 * "sub drag and drop areas (highlighted the same way, but border specifically the
 * chat area for the chat inputs now, the edited message box for drops in there …
 * and then drag and drops into other sessions on the left sidebar highlight them
 * and put them in their respective composers". The same blue edge and inward glow,
 * drawn round whatever is under the pointer:
 *   - the box of a message being edited: the drop goes to that edit;
 *   - a chat in the sidebar: the drop goes into that chat's composer (its draft,
 *     drop-to-draft.ts), without opening it; held there, it still opens;
 *   - anywhere else: the chat area, and the drop goes to its composer, even while
 *     a message is being edited.
 * Where there is no chat area (a page in its place) the whole window lights up,
 * as it used to.
 */
import { useEffect, useRef, useState } from 'react';
import { noteInputActivity } from '../state/input-activity';
import { usePiStore } from '../state/pi-slice';
import { useDropStore } from './composer/drop-store';
import { dropIntoDraft } from './composer/drop-to-draft';

/** True when the drag carries files (vs. text/element drags we should ignore). */
function dragHasFiles(e: DragEvent): boolean {
  const types = e.dataTransfer?.types;
  if (types === undefined) return false;
  return Array.from(types).includes('Files');
}

/** How long a file has to hover a sidebar row before it opens. Long enough that
 * crossing the sidebar on the way to the chat does not open four chats; short
 * enough that deliberately pointing at one feels immediate. */
const SPRING_MS = 650;

/** A sidebar row the pointer can be over (the same set the spring opens). */
const ROW_SELECTOR = '.pd-sidebar [role="button"], .pd-sidebar button, .pd-sidebar-row';

type ZoneKind = 'edit' | 'row' | 'chat';
interface Zone {
  readonly kind: ZoneKind;
  readonly el: HTMLElement;
}

/** Where a file let go at (x, y) would land, and the element that says so. */
function zoneAt(x: number, y: number): Zone | null {
  const under = document.elementFromPoint(x, y);
  if (under instanceof HTMLElement) {
    const edit = under.closest<HTMLElement>('[data-drop-zone="edit"]');
    if (edit !== null) return { kind: 'edit', el: edit };
    const row = under.closest<HTMLElement>(ROW_SELECTOR);
    if (row !== null) return { kind: 'row', el: row };
  }
  const chat = document.querySelector<HTMLElement>('[data-drop-zone="chat"]');
  return chat === null ? null : { kind: 'chat', el: chat };
}

/** The glow's box: round the zone, or the whole window when there is none. */
interface Glow {
  readonly kind: ZoneKind | 'window';
  readonly top: number;
  readonly left: number;
  readonly width: number;
  readonly height: number;
  readonly radius: string;
}

function glowFor(zone: Zone | null): Glow | null {
  if (zone === null) return null;
  const r = zone.el.getBoundingClientRect();
  if (r.width === 0 || r.height === 0) return null;
  return {
    kind: zone.kind,
    top: r.top,
    left: r.left,
    width: r.width,
    height: r.height,
    radius: getComputedStyle(zone.el).borderRadius,
  };
}

const sameGlow = (a: Glow | null, b: Glow | null): boolean =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.kind === b.kind &&
    Math.round(a.top) === Math.round(b.top) &&
    Math.round(a.left) === Math.round(b.left) &&
    Math.round(a.width) === Math.round(b.width) &&
    Math.round(a.height) === Math.round(b.height) &&
    a.radius === b.radius);

/** The chat a sidebar row opens, when it is a chat row. */
const chatOfRow = (el: HTMLElement): string | null =>
  el.closest<HTMLElement>('[data-drop-chat]')?.getAttribute('data-drop-chat') ?? null;

/** A row that took a drop says so, briefly. */
function flashLanded(el: HTMLElement): void {
  el.setAttribute('data-drop-landed', '');
  window.setTimeout(() => el.removeAttribute('data-drop-landed'), 900);
}

export function WindowDropOverlay() {
  const [active, setActive] = useState(false);
  const [glow, setGlow] = useState<Glow | null>(null);
  const depth = useRef(0);
  /** The sidebar row currently being hovered, and when the hover started. */
  const spring = useRef<{ el: HTMLElement; timer: number } | null>(null);

  useEffect(() => {
    const clearSpring = () => {
      if (spring.current === null) return;
      window.clearTimeout(spring.current.timer);
      spring.current.el.removeAttribute('data-drag-over');
      spring.current = null;
    };

    const onEnter = (e: DragEvent) => {
      if (!dragHasFiles(e)) return;
      e.preventDefault();
      depth.current += 1;
      setActive(true);
    };

    const onOver = (e: DragEvent) => {
      if (!dragHasFiles(e)) return;
      e.preventDefault();
      const zone = zoneAt(e.clientX, e.clientY);
      const next = glowFor(zone);
      setGlow((prev) => (sameGlow(prev, next) ? prev : next));
      /*
       * SPRING-LOADED SIDEBAR ROWS. `elementFromPoint` rather than the event
       * target, because the drop overlay's own edge sits above the sidebar and
       * would otherwise be the target for every move.
       */
      /*
       * ...EXCEPT WHILE A MESSAGE IS BEING EDITED. Springing to another chat
       * mid-edit would throw the edit away to deliver the file somewhere the
       * user was not looking. The claim that redirects the drop (drop-store) is
       * also the signal that leaving would cost something.
       */
      if (useDropStore.getState().claim !== null) {
        clearSpring();
        return;
      }
      const row = zone?.kind === 'row' ? zone.el : null;
      if (row === null) {
        clearSpring();
        return;
      }
      if (spring.current?.el === row) return;
      clearSpring();
      row.setAttribute('data-drag-over', '');
      const timer = window.setTimeout(() => {
        // Act as if it were clicked, then let the drop land in whatever that
        // opened. The row keeps its highlight until the drag leaves it.
        row.click();
      }, SPRING_MS);
      spring.current = { el: row, timer };
    };

    const onLeave = (e: DragEvent) => {
      if (!dragHasFiles(e)) return;
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) {
        clearSpring();
        setActive(false);
        setGlow(null);
      }
    };

    const onDrop = (e: DragEvent) => {
      // A file is a message on its way (state/input-activity.ts).
      noteInputActivity();
      depth.current = 0;
      clearSpring();
      setActive(false);
      setGlow(null);
      if (!dragHasFiles(e)) return;
      e.preventDefault();
      const files = Array.from(e.dataTransfer?.files ?? []);
      if (files.length === 0) return;
      const zone = zoneAt(e.clientX, e.clientY);
      // On the box of a message being edited: that edit (the claim takes it).
      if (zone?.kind === 'edit') {
        useDropStore.getState().push(files);
        return;
      }
      // On another chat in the sidebar: into that chat's composer, where it is.
      const chat = zone?.kind === 'row' ? chatOfRow(zone.el) : null;
      if (chat !== null && chat !== usePiStore.getState().session?.sessionFile) {
        flashLanded(zone?.el ?? document.body);
        void dropIntoDraft(chat, files);
        return;
      }
      // Anywhere else: the composer on screen.
      useDropStore.getState().pushComposer(files);
    };

    window.addEventListener('dragenter', onEnter);
    window.addEventListener('dragover', onOver);
    window.addEventListener('dragleave', onLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      clearSpring();
      window.removeEventListener('dragenter', onEnter);
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('dragleave', onLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, []);

  if (!active) return null;

  /* Nothing but an edge, round the place the drop would land. `pointer-events:
   * none` so the drag still reaches what is underneath — the glow must not
   * become the thing you are dropping on. */
  return (
    <div
      className="pd-drop-glow"
      data-testid="window-drop-overlay"
      data-zone={glow?.kind ?? 'window'}
      style={
        glow === null
          ? undefined
          : {
              top: glow.top,
              left: glow.left,
              width: glow.width,
              height: glow.height,
              right: 'auto',
              bottom: 'auto',
              borderRadius: glow.radius === '0px' ? 0 : glow.radius,
            }
      }
      aria-hidden
    />
  );
}
