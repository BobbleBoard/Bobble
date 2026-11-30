import { describe, expect, it } from 'vitest';
import {
  applySamplingOverride,
  createSamplingReader,
  extractGroundTruth,
  type SamplingOverride,
} from './advanced-hook.js';

describe('applySamplingOverride', () => {
  it('stamps the OpenAI/llama.cpp field names, skipping undefined', () => {
    const o: SamplingOverride = {
      temperature: 0.3,
      topP: 0.85,
      topK: 40,
      minP: 0.05,
      repetitionPenalty: 1.1,
      presencePenalty: 0.5,
    };
    const body = applySamplingOverride({ model: 'm', messages: [] }, o);
    expect(body).toMatchObject({
      temperature: 0.3,
      top_p: 0.85,
      top_k: 40,
      min_p: 0.05,
      repeat_penalty: 1.1,
      presence_penalty: 0.5,
    });
    expect('max_tokens' in body).toBe(false); // maxTokens absent → unset
  });

  it('treats maxTokens 0 as unset but sends a positive cap', () => {
    expect('max_tokens' in applySamplingOverride({}, { maxTokens: 0 })).toBe(false);
    expect(applySamplingOverride({}, { maxTokens: 512 }).max_tokens).toBe(512);
  });

  it('is a no-op for a null override (server defaults stand)', () => {
    expect(applySamplingOverride({ messages: [] }, null)).toEqual({ messages: [] });
  });
});

describe('extractGroundTruth', () => {
  it('pulls the system prompt, tools, messages, and model from a chat body', () => {
    const gt = extractGroundTruth({
      model: 'gemma',
      messages: [
        { role: 'system', content: 'you are pi' },
        { role: 'user', content: 'hi' },
      ],
      tools: [
        {
          type: 'function',
          function: { name: 'read', description: 'read a file', parameters: {} },
        },
      ],
    });
    expect(gt).not.toBeNull();
    expect(gt?.systemPrompt).toBe('you are pi');
    expect(gt?.model).toBe('gemma');
    expect(gt?.tools).toEqual([{ name: 'read', description: 'read a file', parameters: {} }]);
    expect(gt?.messages).toHaveLength(2);
  });

  it('returns an empty system prompt when the first message is not a system turn', () => {
    const gt = extractGroundTruth({ model: 'm', messages: [{ role: 'user', content: 'hi' }] });
    expect(gt?.systemPrompt).toBe('');
  });

  it('returns null for a non-chat payload (safe no-op on other providers)', () => {
    expect(extractGroundTruth(null)).toBeNull();
    expect(extractGroundTruth({ prompt: 'raw' })).toBeNull();
    expect(extractGroundTruth(42)).toBeNull();
  });

  /* d57 item 4: one request's copy was 78.5 MB of base64 screenshots, through main. */
  it('leaves the pictures out of the copy, and the request alone', () => {
    const picture = `data:image/png;base64,${'A'.repeat(50_000)}`;
    const body = {
      model: 'm',
      messages: [
        { role: 'system', content: 'sys' },
        {
          role: 'user',
          content: [
            { type: 'image_url', image_url: { url: picture } },
            { type: 'text', text: 'what is this?' },
          ],
        },
      ],
    };
    const gt = extractGroundTruth(body);
    const json = JSON.stringify(gt);
    expect(json.length).toBeLessThan(1_000);
    expect(json).not.toContain('base64');
    expect(gt?.messages[1]?.content).toEqual([
      { type: 'image_url', image_url: { url: '' }, left_out_bytes: picture.length },
      { type: 'text', text: 'what is this?' },
    ]);
    // The body that goes to the server keeps its picture.
    expect(JSON.stringify(body)).toContain(picture);
    // A message with no picture is passed as it is.
    expect(gt?.messages[0]).toBe(body.messages[0]);
  });
});

describe('createSamplingReader', () => {
  it('returns null when no path is configured', () => {
    expect(createSamplingReader(undefined)()).toBeNull();
  });

  it('reads + parses the file and re-reads only when the mtime changes', () => {
    let mtimeMs = 1;
    let contents = JSON.stringify({ temperature: 0.5 });
    let reads = 0;
    const read = createSamplingReader('/x.json', {
      stat: (() => ({ mtimeMs })) as never,
      readFile: (() => {
        reads += 1;
        return contents;
      }) as never,
    });
    expect(read()).toEqual({ temperature: 0.5 });
    expect(read()).toEqual({ temperature: 0.5 }); // same mtime → cached
    expect(reads).toBe(1);
    mtimeMs = 2;
    contents = JSON.stringify({ temperature: 0.9 });
    expect(read()).toEqual({ temperature: 0.9 }); // mtime bumped → re-read
    expect(reads).toBe(2);
  });

  it('degrades to null on a missing/corrupt file', () => {
    const read = createSamplingReader('/x.json', {
      stat: (() => {
        throw new Error('ENOENT');
      }) as never,
    });
    expect(read()).toBeNull();
  });
});

describe('the user’s own thinking cap', () => {
  const thinkingBody = () => ({
    messages: [],
    thinking_budget_tokens: 9000,
    reasoning_budget_message: 'ours',
  });

  it('replaces the automatic cap when the user set one', () => {
    const body = applySamplingOverride(thinkingBody(), { reasoningBudget: 2048 });
    expect(body.thinking_budget_tokens).toBe(2048);
  });

  it('lifts the cap for an explicit -1', () => {
    const body = applySamplingOverride(thinkingBody(), { reasoningBudget: -1 });
    expect(body.thinking_budget_tokens).toBeUndefined();
    expect(body.reasoning_budget_message).toBe('ours');
  });

  it('puts the user’s own end message on its own paragraph', () => {
    const body = applySamplingOverride(thinkingBody(), {
      reasoningBudgetMessage: 'Enough, acting now.',
    });
    expect(body.reasoning_budget_message).toBe('\n\nEnough, acting now.\n');
  });

  it('never adds a cap to a request that does not think', () => {
    const body = applySamplingOverride({ messages: [] }, { reasoningBudget: 2048 });
    expect(body.thinking_budget_tokens).toBeUndefined();
  });
});

describe('applyFamilySampling (FLIP run 23)', () => {
  it("gives LFM2 Liquid's own sampling where the app's defaults stood, and keeps what the person set", async () => {
    const { applyFamilySampling } = await import('./advanced-hook.js');
    const lfm = applyFamilySampling({
      model: 'liquidai-lfm2-5-24b-a2b-gguf-qad-q4-0',
      temperature: 0.8,
      min_p: 0,
      repeat_penalty: 1,
    });
    expect(lfm).toMatchObject({ temperature: 0.3, min_p: 0.15, repeat_penalty: 1.05 });
    const mine = applyFamilySampling({ model: 'lfm2.5-1.2b', temperature: 0.55, min_p: 0 });
    expect(mine.temperature).toBe(0.55);
    expect(mine.min_p).toBe(0.15);
    const lfm3 = applyFamilySampling({ model: 'lfm3-1.7b', temperature: 0.8, repeat_penalty: 1 });
    expect(lfm3.temperature).toBe(0.1);
    expect(lfm3.repeat_penalty).toBe(1.1);
    const qwen = applyFamilySampling({ model: 'qwen3.8-27b-mtp', temperature: 0.8 });
    expect(qwen.temperature).toBe(0.8);
  });
});
