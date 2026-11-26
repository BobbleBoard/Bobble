// @vitest-environment jsdom
/** Editing a message: a blue Save, its own drop area, pastes handed to the app (D33). */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditableMessage } from './message-edit.tsx';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let host: HTMLDivElement | null = null;
let root: Root | null = null;
afterEach(() => {
  if (root !== null) act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});
async function mount(node: React.ReactNode): Promise<HTMLDivElement> {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root?.render(node));
  return host;
}

describe('EditableMessage (D33)', () => {
  it('saves with a blue key a size up from Cancel', async () => {
    const onSave = vi.fn();
    const c = await mount(
      <EditableMessage value="hello" editing onSave={onSave} onCancel={() => {}} />,
    );
    const save = c.querySelector('[data-testid="editing-save"]');
    expect(save?.classList.contains('pd-btn--accent')).toBe(true);
    expect(save?.classList.contains('pd-btn--md')).toBe(true);
    expect(save?.classList.contains('pd-editable-save')).toBe(true);
    expect(
      c.querySelector('[data-testid="editing-cancel"]')?.classList.contains('pd-btn--md'),
    ).toBe(true);
    await act(async () => (save as HTMLButtonElement).click());
    expect(onSave).toHaveBeenCalledWith('hello');
  });

  it('is its own drop area', async () => {
    const c = await mount(<EditableMessage value="hello" editing />);
    expect(c.querySelector('.pd-editable-box')?.getAttribute('data-drop-zone')).toBe('edit');
  });

  it('hands a paste to the app before it lands', async () => {
    const onPaste = vi.fn((e: React.ClipboardEvent<HTMLTextAreaElement>) => e.preventDefault());
    const c = await mount(<EditableMessage value="hello" editing onPaste={onPaste} />);
    const field = c.querySelector('textarea') as HTMLTextAreaElement;
    await act(async () => {
      field.dispatchEvent(new Event('paste', { bubbles: true, cancelable: true }));
    });
    expect(onPaste).toHaveBeenCalledTimes(1);
  });
});
