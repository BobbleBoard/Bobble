import { describe, expect, it } from 'vitest';
import {
  parseRemoteModels,
  probeRemote,
  REMOTE_MODEL_PREFIX,
  remoteApiBase,
  remoteCatalogModel,
} from './remote-models';

describe('remote models', () => {
  it('reads the list, dropping anything malformed', () => {
    const list = parseRemoteModels(
      JSON.stringify([
        {
          id: 'box',
          name: 'Flash-Next (box)',
          baseUrl: 'http://10.0.0.2:8095',
          apiKey: 'k',
          contextWindow: 131072,
        },
        { id: 'no-url' },
        { id: 'bad', baseUrl: 'ftp://x' },
        'nonsense',
      ]),
    );
    expect(list.map((e) => e.id)).toEqual(['box']);
    expect(parseRemoteModels('not json')).toEqual([]);
  });

  it('puts /v1 on the address once, and shapes a catalog entry that needs nothing on disk', () => {
    expect(remoteApiBase('http://10.0.0.2:8095')).toBe('http://10.0.0.2:8095/v1');
    expect(remoteApiBase('http://10.0.0.2:8095/v1/')).toBe('http://10.0.0.2:8095/v1');
    const m = remoteCatalogModel({
      id: 'box',
      name: 'Flash-Next (box)',
      baseUrl: 'http://10.0.0.2:8095',
      apiKey: 'k',
    });
    expect(m.id).toBe(`${REMOTE_MODEL_PREFIX}box`);
    expect(m.remote).toEqual({ baseUrl: 'http://10.0.0.2:8095/v1', apiKey: 'k' });
    expect(m.files[0]?.bytes).toBe(0);
    expect(m.input).toEqual(['text']);
  });

  it('asks the box with its key, and says in words when it is not there', async () => {
    const m = remoteCatalogModel({
      id: 'box',
      name: 'Flash-Next (box)',
      baseUrl: 'http://10.0.0.2:8095',
      apiKey: 'k',
    });
    let auth = '';
    const ok = await probeRemote(m, (async (_u: string, init?: RequestInit) => {
      auth = (init?.headers as Record<string, string>).Authorization ?? '';
      return new Response(JSON.stringify({ data: [{ id: 'flash-next' }] }), { status: 200 });
    }) as unknown as typeof fetch);
    expect(ok).toEqual({ ok: true, servedModelId: 'flash-next' });
    expect(auth).toBe('Bearer k');
    const refused = await probeRemote(
      m,
      (async () => new Response('', { status: 401 })) as unknown as typeof fetch,
    );
    expect(refused.ok).toBe(false);
    const down = await probeRemote(m, (async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch);
    expect(down).toMatchObject({ ok: false });
    expect((down as { error: string }).error).toContain('not answering');
  });
});
