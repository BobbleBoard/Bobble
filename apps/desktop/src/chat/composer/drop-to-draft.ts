/**
 * FILES DROPPED ON ANOTHER CHAT GO INTO THAT CHAT'S COMPOSER.
 *
 * The user (2026-11-26, D33): "drag and drops into other sessions on the left
 * sidebar highlight them and put them in their respective composers". The chat
 * under the pointer is not on screen, so its composer is not mounted; what it will
 * show when it opens is its draft (draft-store.ts). The files are turned into what
 * the composer itself would have made of them (composer/incoming-files.ts; a
 * picture kept by its file, as a draft keeps every picture) and added to that
 * draft. Opening the chat shows them in its composer like anything dropped there.
 */
import { isVolatilePath } from '../../../electron/attachments/attachments-contract';
import { type DraftAttachment, type DraftStorage, loadDraft, saveDraft } from './draft-store';
import { pathOfFile } from './file-paths';
import { attachPlan } from './incoming-files';

function dataUriOf(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

/** What each dropped file becomes in a draft; one the composer would skip is left out. */
export async function draftAttachmentsOf(files: readonly File[]): Promise<DraftAttachment[]> {
  const incoming = files.map((file) => ({ file, path: pathOfFile(file) }));
  const paths = incoming.map((i) => i.path).filter((p) => p !== '');
  const found =
    paths.length === 0
      ? []
      : await window.piDesktop
          .invoke('attachments:inspect', { paths })
          .then((r) => r.items)
          .catch(() => []);
  const onDisk = new Map(found.map((item) => [item.path, item]));
  const out: DraftAttachment[] = [];
  for (const { file, path: given } of incoming) {
    const disk = given === '' ? null : (onDisk.get(given) ?? null);
    const plan = attachPlan(file, given, disk);
    // From a place that does not last (a screenshot's thumbnail drag): a copy that does.
    let path = given;
    if (given !== '' && disk?.kind === 'file' && isVolatilePath(given)) {
      const kept = await window.piDesktop
        .invoke('attachments:stash-file', { path: given })
        .catch(() => null);
      if (kept?.ok === true && kept.path !== undefined) path = kept.path;
    }
    const id = crypto.randomUUID();
    const bytes = disk?.bytes ?? file.size;
    try {
      if (plan.as === 'image') {
        const pixelsOnly = plan.save || (path === given && isVolatilePath(given));
        if (!pixelsOnly && path !== '') {
          out.push({ id, name: file.name, kind: 'image', bytes, path });
          continue;
        }
        // Pixels with no file: saved, so the draft can keep them by path.
        const dataUri = await dataUriOf(file);
        const saved = await window.piDesktop
          .invoke('attachments:save-image', { dataUrl: dataUri })
          .catch(() => null);
        out.push(
          saved?.ok === true && saved.path !== undefined
            ? { id, name: file.name, kind: 'image', bytes, path: saved.path }
            : { id, name: file.name, kind: 'image', bytes, dataUri },
        );
      } else if (plan.as === 'text') {
        const text = await file.text();
        out.push({
          id,
          name: file.name,
          kind: 'text',
          bytes,
          text,
          ...(path !== '' ? { path } : {}),
        });
      } else if (plan.as === 'file') {
        out.push({ id, name: file.name, kind: 'file', bytes, path });
      } else if (plan.as === 'folder') {
        out.push({
          id,
          name: file.name,
          kind: 'folder',
          path,
          ...(disk?.entries !== undefined ? { entries: disk.entries } : {}),
        });
      }
    } catch {
      // Unreadable after all (permissions, a file removed mid-read): left out,
      // as the composer leaves it out.
    }
  }
  return out;
}

/** Add dropped files to a chat's draft; how many went in. */
export async function dropIntoDraft(
  key: string,
  files: readonly File[],
  /** The drafts' storage (tests); the app's own when left out. */
  store?: DraftStorage | null,
): Promise<number> {
  const added = await draftAttachmentsOf(files);
  if (added.length === 0) return 0;
  // Read after the (slow) file reads, so nothing written meanwhile is lost.
  const draft = loadDraft(key, store);
  saveDraft(
    key,
    {
      editor: draft?.editor ?? null,
      text: draft?.text ?? '',
      attachments: [...(draft?.attachments ?? []), ...added],
    },
    store,
  );
  return added.length;
}
