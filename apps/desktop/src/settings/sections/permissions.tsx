import { IconKey } from '@bobble/ui';
import { PermissionsPanel } from '../panels/PermissionsPanel';
import type { SettingsSectionDef } from './types';

export const permissionsSection: SettingsSectionDef = {
  id: 'permissions',
  label: 'Permissions',
  title: 'Permissions',
  icon: <IconKey />,
  render: () => <PermissionsPanel />,
};
