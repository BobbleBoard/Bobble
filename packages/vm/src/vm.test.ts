import { describe, expect, it } from 'vitest';
import { metaData, networkConfig, userData } from './cloud-init.js';
import { parseCheck, parseHelperEvent } from './helper-events.js';
import { GUEST_IMAGES, guestImage, sha512For } from './image.js';
import { agentSocketPath, assignSlots, isShared } from './shares.js';
import { fitSizes, recommendedSizes, vmBounds } from './sizes.js';

const MAC24 = { memoryMiB: 24576, cpus: 15, freeDiskGiB: 100 };

describe('sizes (the sheet starts at what this Mac can spare)', () => {
  it('a 24 GB Mac: 4 GB, 4 processors, 32 GB', () => {
    expect(recommendedSizes(MAC24)).toEqual({ memoryMiB: 4096, cpus: 4, diskGiB: 32 });
  });
  it('never more than half the memory, two processors kept back, room left on disk', () => {
    const b = vmBounds(MAC24);
    expect(b.memoryMiB.max).toBe(12288);
    expect(b.cpus.max).toBe(13);
    expect(b.diskGiB.max).toBe(80);
  });
  it('a small Mac still gets a usable guest', () => {
    const small = { memoryMiB: 8192, cpus: 8, freeDiskGiB: 30 };
    expect(recommendedSizes(small)).toEqual({ memoryMiB: 2048, cpus: 2, diskGiB: 12 });
  });
  it('asked-for sizes are held to the bounds', () => {
    expect(fitSizes({ memoryMiB: 999_999, cpus: 0, diskGiB: 3 }, MAC24)).toEqual({
      memoryMiB: 12288,
      cpus: 1,
      diskGiB: 12,
    });
  });
});

describe('the first boot (cloud-init)', () => {
  const token = 'a'.repeat(64);
  const ud = userData({
    token,
    agentSource: 'print("hi")\n',
    instanceId: 'bobble-1',
    timezone: 'Europe/London',
  });
  it('makes the bobble user with sudo, no password login', () => {
    expect(ud.startsWith('#cloud-config\n')).toBe(true);
    expect(ud).toContain('  - name: bobble');
    expect(ud).toContain('sudo: "ALL=(ALL) NOPASSWD:ALL"');
    expect(ud).toContain('lock_passwd: true');
    expect(ud).toContain('ssh_pwauth: false');
  });
  it('writes the token and the agent, and starts the agent before the tools install', () => {
    expect(ud).toContain(`content: "${token}"`);
    expect(ud).toContain(`content: ${Buffer.from('print("hi")\n').toString('base64')}`);
    const enable = ud.indexOf('enable, --now, bobble-agent.service');
    const apt = ud.indexOf('install -y --no-install-recommends');
    expect(enable).toBeGreaterThan(0);
    expect(apt).toBeGreaterThan(enable);
    expect(ud).toContain('timezone: Europe/London');
  });
  it('refuses a token that is not hex, and a time zone that is not a name', () => {
    expect(() => userData({ token: 'x; rm -rf /', agentSource: '', instanceId: 'a' })).toThrow();
    expect(
      userData({ token, agentSource: '', instanceId: 'a', timezone: 'x\nruncmd: [evil]' }),
    ).not.toContain('evil');
  });
  it('the network names the guest to the Mac by its MAC (the helper finds it by that)', () => {
    const n = networkConfig();
    expect(n).toContain('dhcp4: true');
    expect(n).toContain('dhcp-identifier: mac');
  });
  it('meta-data names the instance', () => {
    expect(metaData({ instanceId: 'bobble-1' })).toBe(
      'instance-id: bobble-1\nlocal-hostname: bobble-sandbox\n',
    );
    expect(() => metaData({ instanceId: 'a b' })).toThrow();
  });
});

describe('the image and its checksum', () => {
  it('Debian is offered; Windows is listed, and says why it cannot be chosen', () => {
    expect(guestImage('debian-13-arm64')?.file).toBe('debian-13-genericcloud-arm64.tar.xz');
    const win = GUEST_IMAGES.find((i) => i.id === 'windows');
    expect(win?.unavailable).toMatch(/Linux and macOS only/);
  });
  it('reads the SHA-512 for the file from Debian’s list', () => {
    const h = 'f'.repeat(128);
    const sums = `${'0'.repeat(128)}  other.tar.xz\n${h}  debian-13-genericcloud-arm64.tar.xz\n`;
    expect(sha512For(sums, 'debian-13-genericcloud-arm64.tar.xz')).toBe(h);
    expect(sha512For(sums, 'missing.tar.xz')).toBeNull();
  });
});

describe('what it can see (slots)', () => {
  it('slot 0 is the chats’ sandbox folder; each other folder takes the next free slot', () => {
    const r = assignSlots(
      {},
      ['/Users/x/site/', '/Users/x/assets', 'relative'],
      '/Users/x/.bobble/sandbox',
    );
    expect(r.slots).toEqual({
      bobble0: '/Users/x/.bobble/sandbox',
      bobble1: '/Users/x/site',
      bobble2: '/Users/x/assets',
    });
    expect(r.added).toHaveLength(3);
  });
  it('a folder inside one already held needs no slot; a chat’s sandbox folder is inside slot 0', () => {
    const r = assignSlots(
      { bobble0: '/Users/x/.bobble/sandbox', bobble1: '/Users/x/site' },
      ['/Users/x/site/src', '/Users/x/.bobble/sandbox/chat-1'],
      '/Users/x/.bobble/sandbox',
    );
    expect(r.added).toEqual([]);
  });
  it('a held slot never moves; a new folder takes a free one', () => {
    const r = assignSlots({ bobble0: '/b', bobble1: '/a' }, ['/c'], '/b');
    expect(r.slots.bobble1).toBe('/a');
    expect(r.added).toEqual([['bobble2', '/c']]);
  });
  it('when every slot is held, the folder is left out and said so', () => {
    const full = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`bobble${i}`, `/f${i}`]));
    expect(assignSlots(full, ['/new']).unplaced).toEqual(['/new']);
  });
  it('a path inside a shared folder is shared; a neighbour with the same prefix is not', () => {
    const m = { bobble1: '/Users/x/site' };
    expect(isShared('/Users/x/site/src', m)).toBe(true);
    expect(isShared('/Users/x/site-old', m)).toBe(false);
  });
});

describe('the agent’s door on the Mac', () => {
  it('is in the VM folder when the path fits a unix socket, else a short one in /tmp', () => {
    expect(agentSocketPath('/Users/x/Bobble/Sandbox')).toBe('/Users/x/Bobble/Sandbox/agent.sock');
    const long = `/private/tmp/${'a'.repeat(120)}/vm`;
    const p = agentSocketPath(long);
    expect(p).toMatch(/^\/tmp\/bobble-vm-[0-9a-f]+\.sock$/);
    expect(agentSocketPath(long)).toBe(p);
  });
});

describe('the helper’s words', () => {
  it('parses its events and ignores the rest', () => {
    expect(parseHelperEvent('{"event":"ip","ip":"192.168.64.5"}')).toEqual({
      event: 'ip',
      ip: '192.168.64.5',
    });
    expect(parseHelperEvent('{"event":"state","state":"running"}')).toEqual({
      event: 'state',
      state: 'running',
    });
    expect(parseHelperEvent('{"event":"ip","ip":"not an ip"}')).toBeNull();
    expect(parseHelperEvent('hello')).toBeNull();
    expect(parseHelperEvent('{"event":"agent-socket","path":"/tmp/a.sock"}')).toEqual({
      event: 'agent-socket',
      path: '/tmp/a.sock',
    });
  });
  it('parses `check`', () => {
    expect(
      parseCheck(
        '{"entitled":true,"hostCPUs":15,"hostMemoryMiB":24576,"maxCPUs":64,"maxMemoryMiB":24576,"minMemoryMiB":4,"rosetta":"installed","supported":true}',
      ),
    ).toMatchObject({ supported: true, entitled: true });
    expect(parseCheck('nope')).toBeNull();
  });
});
