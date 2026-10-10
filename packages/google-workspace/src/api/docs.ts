/** Google Docs — add text to the end of a document (the person's own). */
import type { GoogleClient } from '../http.js';

const API = 'https://docs.googleapis.com/v1/documents';

export async function appendText(
  g: GoogleClient,
  id: string,
  text: string,
  signal?: AbortSignal,
): Promise<{ title: string }> {
  const doc = await g.json<{ title?: string }>('docs', 'GET', `${API}/${encodeURIComponent(id)}`, {
    query: { fields: 'title' },
    ...(signal !== undefined ? { signal } : {}),
  });
  await g.json('docs', 'POST', `${API}/${encodeURIComponent(id)}:batchUpdate`, {
    json: {
      requests: [
        {
          insertText: {
            endOfSegmentLocation: {},
            text: text.startsWith('\n') ? text : `\n${text}`,
          },
        },
      ],
    },
    ...(signal !== undefined ? { signal } : {}),
  });
  return { title: doc.title ?? 'the document' };
}
