import type { SituationState } from '@bobble/canvas';
import type { OrgNodeView } from '@bobble/coordination';
import { describe, expect, it } from 'vitest';
import { corpChatView, corpWorkingLabel } from './corp-thread-view';

const manager = {
  id: 'manager',
  role: 'manager',
  name: 'Manager',
  state: 'working',
} as OrgNodeView;
const situation = (status: string): SituationState =>
  ({ status, chart: { taskId: 't', nodes: [manager], edges: [] } }) as unknown as SituationState;

describe('the corp chat is never blank', () => {
  it('says Getting started before the team forms, Orchestrating after', () => {
    const none = { taskId: 't', situation: null, liveNode: null, pinnedNode: null };
    expect(corpWorkingLabel(corpChatView(none), null)).toBe('Getting started');
    const formed = { ...none, situation: situation('working') };
    expect(corpWorkingLabel(corpChatView(formed), situation('working'))).toBe('Orchestrating');
  });

  /* The run walks the user into the manager's chat, which pins the manager; the
     pinned view drew nothing, and the chat was blank for the whole run. */
  it('says Orchestrating while a role is pinned, too', () => {
    const pinned = {
      taskId: 't',
      situation: situation('working'),
      liveNode: null,
      pinnedNode: manager,
    };
    expect(corpChatView(pinned).kind).toBe('stream');
    expect(corpWorkingLabel(corpChatView(pinned), situation('working'))).toBe('Orchestrating');
  });

  it('gives the row up once the run is over, and outside a run', () => {
    const over = { taskId: 't', situation: situation('done'), liveNode: null, pinnedNode: manager };
    expect(corpWorkingLabel(corpChatView(over), situation('done'))).toBeNull();
    const plain = { taskId: null, situation: null, liveNode: null, pinnedNode: null };
    expect(corpWorkingLabel(corpChatView(plain), null)).toBeNull();
  });
});
