/**
 * THE MENU BY THE CHAT'S NAME — a ▾ to the right of the title.
 *
 * The user (2026-11-28): "add a dropdown arrow in the top left to the right of the
 * chat name that has an option, auto resume on interruption, keep computer awake,
 * archive, delete, move to >(hover menu listing projects), and share (to be
 * figured out later) … you can group and put the not edge to edge line breaks in
 * dropdown to seperate. anthropic for reference." And (2026-11-30): "have
 * something that's along the lines of 'action display' and have output style here
 * also … a 'show thoughts' extra setting".
 *
 * Grouped the way the reference groups: the chat itself (rename, pin, move,
 * export); how it is shown and spoken to (action display, thoughts, output
 * style); what happens around it (resume, keep awake); and putting it away
 * (archive, delete). Share is left out until there is something to share it with.
 */
import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogField,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuSwitchItem,
  DropdownMenuTrigger,
  IconChevronDown,
  Input,
  MENU_GAP,
  TextArea,
  Tooltip,
  writeClipboardText,
} from '@bobble/ui';
import { type JSX, useId, useState } from 'react';
import {
  BUILT_IN_STYLES,
  type ChatViewSettings,
} from '../../electron/settings/features/chat-view-settings';
import { requestDeleteChat } from '../state/chat-delete';
import { assignChat, toggleArchive, togglePin, useChatOrg } from '../state/chat-org';
import { usePiStore } from '../state/pi-slice';
import { useSettingsStore } from '../state/settings-store';

export function ChatMenu({
  title,
  onRename,
}: {
  title: string;
  onRename: () => void;
}): JSX.Element {
  const file = usePiStore((s) => s.session?.sessionFile);
  const org = useChatOrg();
  const view = useSettingsStore((s) => s.settings.chatView);
  const autoResume = useSettingsStore((s) => s.settings.autoResume !== false);
  const update = useSettingsStore((s) => s.update);
  const [styleDialog, setStyleDialog] = useState(false);
  const setView = (patch: Partial<ChatViewSettings>) => void update({ chatView: patch });
  const pinned = file !== undefined && org.pinned.includes(file);
  const archived = file !== undefined && (org.archived ?? []).includes(file);
  const assignedTo = file === undefined ? undefined : org.assignments[file];
  const exportChat = async (format: 'markdown' | 'jsonl', to: 'file' | 'clipboard') => {
    if (file === undefined) return;
    const res = await window.piDesktop
      .invoke('fs:export-session', { file, format, title, to })
      .catch(() => ({ ok: false }) as { ok: boolean; text?: string });
    if (to === 'clipboard' && res.ok && typeof res.text === 'string') {
      await writeClipboardText(res.text);
    }
  };

  return (
    <>
      <DropdownMenu>
        <Tooltip label="Chat options">
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="pd-chat-menu-trigger pd-focusable [-webkit-app-region:no-drag]"
              aria-label="Chat options"
              data-testid="chat-menu-trigger"
            >
              <IconChevronDown size={13} />
            </button>
          </DropdownMenuTrigger>
        </Tooltip>
        <DropdownMenuContent
          align="start"
          side="bottom"
          sideOffset={MENU_GAP}
          className="pd-chat-menu"
          data-testid="chat-menu"
        >
          <DropdownMenuItem shortcut="R" onSelect={onRename}>
            Rename
          </DropdownMenuItem>
          {file !== undefined ? (
            <>
              <DropdownMenuItem shortcut="P" onSelect={() => void togglePin(file)}>
                {pinned ? 'Unpin' : 'Pin'}
              </DropdownMenuItem>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger data-testid="chat-menu-move">
                  Move to
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="min-w-[180px]">
                  {org.projects.length === 0 ? (
                    <DropdownMenuItem disabled>No projects yet</DropdownMenuItem>
                  ) : (
                    org.projects.map((p) => (
                      <DropdownMenuItem
                        key={p.id}
                        hint={assignedTo === p.id ? '✓' : undefined}
                        onSelect={() => void assignChat(file, p.id)}
                      >
                        {p.name}
                      </DropdownMenuItem>
                    ))
                  )}
                  {assignedTo !== undefined ? (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onSelect={() => void assignChat(file, null)}>
                        Out of the project
                      </DropdownMenuItem>
                    </>
                  ) : null}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>Export</DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="min-w-[190px]">
                  <DropdownMenuItem onSelect={() => void exportChat('markdown', 'file')}>
                    Save as Markdown…
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void exportChat('jsonl', 'file')}>
                    Save raw JSONL…
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => void exportChat('markdown', 'clipboard')}>
                    Copy to clipboard
                  </DropdownMenuItem>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            </>
          ) : null}

          <DropdownMenuSeparator />
          <DropdownMenuSub>
            <DropdownMenuSubTrigger data-testid="chat-menu-display">
              Action display
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="min-w-[220px]">
              <DropdownMenuRadioGroup
                value={view.actionDisplay}
                onValueChange={(v) =>
                  setView({ actionDisplay: v === 'compact' ? 'compact' : 'detailed' })
                }
              >
                <DropdownMenuRadioItem
                  value="detailed"
                  description="Every step on its own line"
                  data-testid="chat-menu-display-detailed"
                >
                  Detailed
                </DropdownMenuRadioItem>
                <DropdownMenuRadioItem
                  value="compact"
                  description="Steps of a kind in one line: Ran 3 commands"
                  data-testid="chat-menu-display-compact"
                >
                  Compact
                </DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSwitchItem
            checked={view.showThoughts}
            onSelect={() => setView({ showThoughts: !view.showThoughts })}
            data-testid="chat-menu-thoughts"
          >
            Show thoughts
          </DropdownMenuSwitchItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger data-testid="chat-menu-style">
              Output style
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="min-w-[200px]">
              <DropdownMenuRadioGroup
                value={view.outputStyle}
                onValueChange={(v) => setView({ outputStyle: v })}
              >
                {[...BUILT_IN_STYLES, ...view.customStyles].map((s) => (
                  <DropdownMenuRadioItem
                    key={s.id}
                    value={s.id}
                    data-testid={`chat-menu-style-${s.id}`}
                  >
                    {s.name}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() => setStyleDialog(true)}
                data-testid="chat-menu-style-new"
              >
                New style…
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>

          <DropdownMenuSeparator />
          <DropdownMenuSwitchItem
            checked={autoResume}
            onSelect={() => void update({ autoResume: !autoResume })}
            data-testid="chat-menu-resume"
          >
            Resume after an interruption
          </DropdownMenuSwitchItem>
          <DropdownMenuSwitchItem
            checked={view.keepAwake}
            onSelect={() => setView({ keepAwake: !view.keepAwake })}
            data-testid="chat-menu-awake"
          >
            Keep this Mac awake while it works
          </DropdownMenuSwitchItem>

          {file !== undefined ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                shortcut="A"
                onSelect={() => void toggleArchive(file)}
                data-testid="chat-menu-archive"
              >
                {archived ? 'Unarchive' : 'Archive'}
              </DropdownMenuItem>
              <DropdownMenuItem
                shortcut="D"
                danger
                onSelect={() => requestDeleteChat(file)}
                data-testid="chat-menu-delete"
              >
                Delete
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      <NewStyleDialog
        open={styleDialog}
        onClose={() => setStyleDialog(false)}
        onCreate={(name, description) => {
          const id = `custom-${Date.now().toString(36)}`;
          setView({
            customStyles: [...view.customStyles, { id, name, description }],
            outputStyle: id,
          });
          setStyleDialog(false);
        }}
      />
    </>
  );
}

/**
 * NEW OUTPUT STYLE (the reference's own dialog): what replies should be like, and
 * an optional name. The words are given to the model with every message while the
 * style is chosen.
 */
function NewStyleDialog({
  open,
  onClose,
  onCreate,
}: {
  open: boolean;
  onClose: () => void;
  onCreate: (name: string, description: string) => void;
}): JSX.Element | null {
  const [what, setWhat] = useState('');
  const [name, setName] = useState('');
  const whatId = useId();
  const nameId = useId();
  if (!open) return null;
  const description = what.trim();
  const named =
    name.trim() !== ''
      ? name.trim()
      : description
          .split(/[.,;:\n]/)[0]
          ?.trim()
          .slice(0, 32) || 'My style';
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent className="max-w-[520px]" data-testid="new-style-dialog">
        <DialogHeader>
          <div className="min-w-0">
            <DialogTitle>New output style</DialogTitle>
            <DialogDescription>
              Describe how replies should read. It is given to the model with every message while
              the style is chosen.
            </DialogDescription>
          </div>
        </DialogHeader>
        <DialogBody>
          <DialogField htmlFor={whatId} label="What should the style be like?" hero>
            <TextArea
              id={whatId}
              value={what}
              onChange={(e) => setWhat(e.target.value)}
              rows={3}
              autoGrow
              placeholder="Short answers first, then detail. No filler words."
              data-testid="new-style-what"
            />
          </DialogField>
          <DialogField htmlFor={nameId} label="Name (optional)">
            <Input
              id={nameId}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={description === '' ? '' : named}
              data-testid="new-style-name"
            />
          </DialogField>
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={description === ''}
            onClick={() => onCreate(named, description)}
            data-testid="new-style-create"
          >
            Create style
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
