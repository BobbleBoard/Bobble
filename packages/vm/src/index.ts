/**
 * @bobble/vm — the sandbox computer.
 *
 * The user (2026-11-28): "real sandbox, VM that everything runs in by default,
 * real computer control eg. computer use, bash, on user's system is not available
 * by default … linux vm i'm thinking, possibly optional download but really smooth
 * setup". A Linux VM on Apple's Virtualization framework (swift/, the `bobble-vm`
 * helper), an agent inside it that runs the model's commands (guest/agent.py),
 * and here the electron-free pieces main builds it from. Nothing imports electron.
 */
export {
  type AgentAddress,
  type AgentStatus,
  agentRequest,
  agentUp,
  type MountsResult,
} from './agent-client.js';
export { GUEST_PACKAGES, metaData, networkConfig, type SeedInput, userData } from './cloud-init.js';
export { ensureVmAgent } from './control-client.js';
export { parseCheck, parseHelperEvent, type VmCheck, type VmHelperEvent } from './helper-events.js';
export { DEFAULT_IMAGE, GUEST_IMAGES, type GuestImage, guestImage, sha512For } from './image.js';
export {
  type InstalledVm,
  type InstallPlan,
  type InstallProgress,
  type InstallStep,
  installGuest,
  RECORD,
  readInstalled,
  readToken,
  uninstallGuest,
  writeInstalled,
} from './install.js';
export {
  agentSocketPath,
  assignSlots,
  isShared,
  SHARE_SLOTS,
  type SlotAssignment,
  slotTag,
} from './shares.js';
export {
  fitSizes,
  type HostFacts,
  type Range,
  recommendedSizes,
  type VmBounds,
  type VmSizes,
  vmBounds,
} from './sizes.js';
