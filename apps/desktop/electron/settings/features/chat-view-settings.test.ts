import { describe, expect, it } from 'vitest';
import {
  clampChatViewSettings,
  DEFAULT_CHAT_VIEW_SETTINGS,
  outputStyleLine,
} from './chat-view-settings';

describe('chatView settings (the menu by the chat name)', () => {
  it('start as the chat looks today: detailed, thoughts shown, no style, awake as usual', () => {
    expect(clampChatViewSettings(undefined)).toEqual(DEFAULT_CHAT_VIEW_SETTINGS);
    expect(DEFAULT_CHAT_VIEW_SETTINGS).toMatchObject({
      actionDisplay: 'detailed',
      showThoughts: true,
      outputStyle: 'default',
      keepAwake: false,
    });
  });
  it('keep a custom style, and drop a chosen style that does not exist', () => {
    const s = clampChatViewSettings({
      customStyles: [{ id: 'custom-terse', name: 'Terse', description: 'short answers first' }],
      outputStyle: 'custom-gone',
    });
    expect(s.customStyles).toHaveLength(1);
    expect(s.outputStyle).toBe('default');
    expect(clampChatViewSettings({ ...s, outputStyle: 'custom-terse' }).outputStyle).toBe(
      'custom-terse',
    );
  });
  it('give the model one line for a style, none for Default', () => {
    expect(outputStyleLine(DEFAULT_CHAT_VIEW_SETTINGS)).toBe('');
    expect(outputStyleLine({ ...DEFAULT_CHAT_VIEW_SETTINGS, outputStyle: 'concise' })).toMatch(
      /^The person prefers your replies to be concise: .* Actively steer your responses in this direction\.$/,
    );
    const custom = clampChatViewSettings({
      customStyles: [{ id: 'custom-terse', name: 'Terse', description: 'short answers first' }],
      outputStyle: 'custom-terse',
    });
    expect(outputStyleLine(custom)).toContain('short answers first');
  });
});
