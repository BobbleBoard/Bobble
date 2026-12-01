import { IconSandboxComputer } from '@bobble/ui';
import { SandboxPanel } from '../panels/SandboxPanel';
import type { SettingsSectionDef } from './types';

/** The sandbox computer: a Linux VM the model's commands run in (2026-11-30). */
export const sandboxSection: SettingsSectionDef = {
  id: 'sandbox',
  label: 'Sandbox',
  title: 'Sandbox',
  icon: <IconSandboxComputer />,
  render: () => <SandboxPanel />,
};
