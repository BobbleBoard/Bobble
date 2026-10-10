/** Google Contacts (People API) — search the person's own contacts. */
import type { GoogleClient } from '../http.js';

const API = 'https://people.googleapis.com/v1';

export interface GoogleContact {
  readonly name: string;
  readonly emails: readonly string[];
  readonly phones: readonly string[];
  readonly org?: string;
}

interface Person {
  readonly names?: readonly { readonly displayName?: string }[];
  readonly emailAddresses?: readonly { readonly value?: string }[];
  readonly phoneNumbers?: readonly { readonly value?: string }[];
  readonly organizations?: readonly { readonly name?: string }[];
}

let warmed = false;

export async function searchContacts(
  g: GoogleClient,
  query: string,
  limit = 10,
  signal?: AbortSignal,
): Promise<GoogleContact[]> {
  const readMask = 'names,emailAddresses,phoneNumbers,organizations';
  // Google's docs: the first search after a while returns stale results unless
  // an empty query warms the cache first.
  if (!warmed) {
    await g.json('contacts', 'GET', `${API}/people:searchContacts`, {
      query: { query: '', readMask },
      ...(signal !== undefined ? { signal } : {}),
    });
    warmed = true;
  }
  const r = await g.json<{ results?: { person?: Person }[] }>(
    'contacts',
    'GET',
    `${API}/people:searchContacts`,
    {
      query: { query, readMask, pageSize: Math.min(Math.max(limit, 1), 30) },
      ...(signal !== undefined ? { signal } : {}),
    },
  );
  return (r.results ?? []).map(({ person }) => {
    const p = person ?? {};
    const org = p.organizations?.[0]?.name;
    return {
      name: p.names?.[0]?.displayName ?? '(no name)',
      emails: (p.emailAddresses ?? []).map((e) => e.value ?? '').filter((e) => e !== ''),
      phones: (p.phoneNumbers ?? []).map((e) => e.value ?? '').filter((e) => e !== ''),
      ...(org !== undefined ? { org } : {}),
    };
  });
}

/** Test seam: forget the warm-up. */
export function resetContactsWarmup(): void {
  warmed = false;
}
