/**
 * ENVIRONMENT — where this chat works and how: its folder and branch, the
 * model and engine answering, the effort and permission it runs at, and the
 * three switches people reach for mid-chat (vision, computer use, full access).
 *
 * Every switch is the existing setting through its existing action: Vision
 * relaunches the model exactly as the engine menu does, Computer use writes
 * the same setting as Settings, Full access goes through the project store
 * (which restarts pi, because the fence is decided at spawn).
 */
import {
  Glyph,
  IconEye,
  IconFolder,
  IconGauge,
  IconGitBranch,
  IconKey,
  IconShield,
  Switch,
} from '@bobble/ui';
import { useEffect, useMemo, useState } from 'react';
import { ENGINES } from '../../settings/engine-catalog';
import { useChatOrg } from '../../state/chat-org';
import { useLlmStore } from '../../state/llm-store';
import { usePiStore } from '../../state/pi-slice';
import { useProjectStore } from '../../state/project-store';
import { useEffortMode, useSettingsStore } from '../../state/settings-store';
import { effortSliderView, isSandboxCwd } from '../composer-bar-logic';
import { useVisionSwitch } from '../EngineMenu';
import { useHarnessStatus } from '../harness-status';
import { OverviewCard, OverviewRow } from './OverviewCard';
import { folderView, permissionWords } from './overview-logic';

/** The branch a folder is on, re-read when the folder changes and after each turn. */
function useGitBranch(folder: string | null): { branch: string; detached: boolean } | null {
  const idle = usePiStore((s) => !s.agent.isStreaming);
  const [info, setInfo] = useState<{ branch: string; detached: boolean } | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `idle` re-reads after a turn, which may have switched branches
  useEffect(() => {
    if (folder === null || folder === '') {
      setInfo(null);
      return;
    }
    let live = true;
    void window.piDesktop
      .invoke('fs:git-branch', { path: folder })
      .then((r) => {
        if (live) setInfo(r.branch === null ? null : { branch: r.branch, detached: r.detached });
      })
      .catch(() => {
        if (live) setInfo(null);
      });
    return () => {
      live = false;
    };
  }, [folder, idle]);
  return info;
}

function engineName(id: string): string {
  return ENGINES.find((e) => e.id === id)?.name ?? id;
}

export function EnvironmentCard() {
  const workspaceRoot = useHarnessStatus()?.workspaceRoot ?? null;
  const activePath = useProjectStore((s) => s.activePath);
  const activeProjectId = useProjectStore((s) => s.activeId);
  const fullAccess = useProjectStore((s) => s.fullAccess);
  const setFullAccess = useProjectStore((s) => s.setFullAccess);
  const sessionFile = usePiStore((s) => s.session?.sessionFile);

  /*
   * THE FOLDER THE TOOLS WRITE IN — the harness's workspace root, which is
   * the chat's own `~/Bobble/<name>` once it has one, else the selected
   * project. Not pi's cwd: before the first send that is `~/Bobble` itself,
   * and naming it would claim a project the chat does not have.
   */
  const folder = workspaceRoot ?? activePath;
  const sandbox = folder === null || isSandboxCwd(folder);
  const chatOrg = useChatOrg();
  const projectName = useMemo(() => {
    if (sessionFile === undefined || sessionFile.length === 0) return null;
    const id = chatOrg.assignments[sessionFile];
    return chatOrg.projects.find((p) => p.id === id)?.name ?? null;
  }, [chatOrg, sessionFile]);
  const where = folderView({ folder, projectName, sandbox });
  const branch = useGitBranch(sandbox ? null : folder);

  const model = useLlmStore((s) => s.status.model);
  const engine = useLlmStore((s) => s.status.profile?.engine);
  const effortMode = useEffortMode();
  const effort = useSettingsStore((s) => s.settings.effort);
  const permissionMode = useSettingsStore((s) => s.settings.permissionMode);
  const computerUse = useSettingsStore((s) => s.settings.computerUse);
  const update = useSettingsStore((s) => s.update);
  const vision = useVisionSwitch();

  const modelDetail = [model?.quant, engine !== undefined ? engineName(engine) : undefined]
    .filter((part): part is string => part !== undefined && part !== '')
    .join(' · ');

  return (
    <OverviewCard title="Environment" testid="overview-environment">
      <div className="pd-overview-rows">
        {where !== null ? (
          <OverviewRow
            icon={<IconFolder size={16} />}
            text={where.name}
            side={where.where}
            title={folder !== null ? `Show ${folder} in Finder` : undefined}
            onClick={
              folder !== null
                ? () => void window.piDesktop.invoke('canvas:reveal', { path: folder })
                : undefined
            }
            testid="overview-folder"
          />
        ) : null}
        {branch !== null ? (
          <OverviewRow
            icon={<IconGitBranch size={16} />}
            text={branch.branch}
            side={branch.detached ? 'Detached' : undefined}
            testid="overview-branch"
          />
        ) : null}
        {model !== null ? (
          <OverviewRow
            icon={<Glyph name="models" size={16} />}
            text={model.displayName}
            sub={modelDetail !== '' ? modelDetail : undefined}
            testid="overview-model"
          />
        ) : null}
        <OverviewRow
          icon={<IconGauge size={16} />}
          text={effortSliderView(effortMode, effort).label}
          testid="overview-effort"
        />
        <OverviewRow
          icon={<IconShield size={16} />}
          text={permissionWords(permissionMode)}
          testid="overview-permission"
        />
      </div>
      <div className="pd-overview-divider" aria-hidden />
      <div className="pd-overview-rows">
        <OverviewRow
          icon={<IconEye size={16} />}
          text="Vision"
          sub={
            vision.switching
              ? 'Relaunching the model…'
              : vision.noVision
                ? 'This model can’t see pictures'
                : 'Lets the model see pictures'
          }
          control={
            <Switch
              size="sm"
              checked={vision.shownOn}
              disabled={vision.switching || vision.noVision}
              aria-label="Vision"
              data-testid="overview-vision-switch"
              onCheckedChange={(on) => void vision.setVision(on)}
            />
          }
          disabled={vision.noVision}
          testid="overview-vision"
        />
        <OverviewRow
          icon={<Glyph name="computerUse" size={16} />}
          text="Computer use"
          sub="Clicks and types in your apps"
          control={
            <Switch
              size="sm"
              checked={computerUse.enabled}
              aria-label="Computer use"
              data-testid="overview-computer-use-switch"
              onCheckedChange={(on) =>
                void update({ computerUse: { ...computerUse, enabled: on } })
              }
            />
          }
          testid="overview-computer-use"
        />
        {/* Full access belongs to a project folder — there is nothing to grant
            it to in a chat without one, so the row is not offered there. */}
        {activeProjectId !== null && !sandbox ? (
          <OverviewRow
            icon={<IconKey size={16} />}
            text="Full access"
            sub="Reaches beyond this folder"
            control={
              <Switch
                size="sm"
                className="pd-overview-switch--danger"
                checked={fullAccess}
                aria-label="Full access"
                data-testid="overview-full-access-switch"
                onCheckedChange={(on) => void setFullAccess(on)}
              />
            }
            testid="overview-full-access"
          />
        ) : null}
      </div>
    </OverviewCard>
  );
}
