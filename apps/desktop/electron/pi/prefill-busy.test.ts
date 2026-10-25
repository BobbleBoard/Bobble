import { describe, expect, it } from 'vitest';
import type { ActivityMark } from '../activity/chat-activity';
import { endsPrime, primeRefusal } from './prefill-busy';

const mark = (kind: ActivityMark['kind'], id = 'x'): ActivityMark => ({ kind, id, since: 0 });

describe('primeRefusal', () => {
  it('lets a prime run on a free model', () => {
    expect(primeRefusal([])).toBeNull();
    expect(primeRefusal([mark('prime')])).toBeNull();
    expect(primeRefusal([mark('gen')])).toBeNull();
  });

  it('refuses while a corp run holds the model, and says so', () => {
    expect(primeRefusal([mark('subagent', 'corp:task-1')])).toBe('the team is using the model');
  });

  it('refuses while a subagent, a turn or a scheduled run holds it', () => {
    expect(primeRefusal([mark('subagent', 'child-3')])).toBe('a subagent is using the model');
    expect(primeRefusal([mark('chat', 'chat:2')])).toBe('a turn is using the model');
    expect(primeRefusal([mark('scheduled')])).toBe('a scheduled run is using the model');
    expect(primeRefusal([mark('help')])).toBe('something else is using the model');
  });
});

describe('endsPrime', () => {
  it('cancels a prime when a run starts', () => {
    expect(endsPrime([mark('subagent', 'corp:t')])).toBe(true);
    expect(endsPrime([mark('scheduled')])).toBe(true);
  });

  it('leaves a turn to decide about its own prime', () => {
    expect(endsPrime([mark('chat', 'chat:1')])).toBe(false);
    expect(endsPrime([mark('prime'), mark('gen')])).toBe(false);
  });
});
