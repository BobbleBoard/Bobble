/**
 * SIMPLE | EDITOR — the little sliding switch at the top left of a workspace.
 *
 * The user: "in the top left of each put a little sliding highlight button
 * that changes from the current simple chat layout to the other new layout".
 * It sits in the app's top bar right after the workspace's name, because that
 * is where the room says what it is, and the layout is part of that answer.
 *
 * It is the workspaces' own segmented control (./Segmented) at the top bar's
 * size: one pill that glides between the two words, measured from the real
 * labels, and that jumps instead of gliding under reduced motion (global.css).
 *
 * Shown only where an editor exists (workspace-layout.ts `hasEditor`): a
 * switch with one working side would be a control that lies about the room.
 */
import type { JSX } from 'react';
import { Segmented } from './Segmented';
import {
  EDITOR_HINT,
  hasEditor,
  useLayoutOf,
  useWorkspaceLayout,
  type WorkspaceLayout,
} from './workspace-layout';

const SIMPLE_HINT = 'Describe it and generate, one result after another';

export function WorkspaceLayoutToggle({ workspace }: { workspace: string }): JSX.Element | null {
  const layout = useLayoutOf(workspace);
  const setLayout = useWorkspaceLayout((s) => s.setLayout);
  if (!hasEditor(workspace)) return null;
  return (
    <Segmented<WorkspaceLayout>
      className="pd-seg--topbar"
      testid="workspace-layout"
      ariaLabel="Workspace layout"
      value={layout}
      options={[
        { value: 'simple', label: 'Simple', hint: SIMPLE_HINT },
        { value: 'editor', label: 'Editor', hint: EDITOR_HINT[workspace] ?? 'Work with tools' },
      ]}
      onChange={(next) => setLayout(workspace, next)}
    />
  );
}
