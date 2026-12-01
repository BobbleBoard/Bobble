/**
 * THE GUEST'S FIRST BOOT — the cloud-init seed that turns a stock Debian cloud
 * image into the sandbox computer.
 *
 * It makes the `bobble` user (sudo without a password: the machine is the
 * sandbox, so installing things in it is the point), writes the agent and its
 * token, starts the agent first (so the Mac can watch the rest happen), then
 * installs the everyday tools a model reaches for. Nothing is opened to the
 * outside: no SSH password, root locked, the agent answers only the token.
 */

/** The tools installed on first boot — what a model expects a Linux box to have. */
export const GUEST_PACKAGES: readonly string[] = [
  'build-essential',
  'ca-certificates',
  'curl',
  'file',
  'git',
  'jq',
  'less',
  'nodejs',
  'npm',
  'python-is-python3',
  'python3-pip',
  'python3-venv',
  'ripgrep',
  'unzip',
  'wget',
  'zip',
];

export interface SeedInput {
  /** The agent's token: hex only. */
  readonly token: string;
  /** agent.py, as it is. */
  readonly agentSource: string;
  /** The Mac's time zone, so times in the guest read the same (IANA name). */
  readonly timezone?: string;
  /** A fresh id per install: cloud-init runs its first boot once per id. */
  readonly instanceId: string;
  readonly packages?: readonly string[];
}

/**
 * The binfmt_misc line that hands x86-64 ELF programs to Rosetta (Apple's
 * documented magic and mask for it), flags C (credentials) and F (fix the binary
 * at registration, so it works inside every mount namespace).
 */
export const ROSETTA_BINFMT =
  ':rosetta:M::\\x7fELF\\x02\\x01\\x01\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x02\\x00\\x3e\\x00' +
  ':\\xff\\xff\\xff\\xff\\xff\\xfe\\xfe\\x00\\xff\\xff\\xff\\xff\\xff\\xff\\xff\\xff\\xfe\\xff\\xff\\xff' +
  ':/media/rosetta/rosetta:CF';

const HEX = /^[0-9a-f]{32,128}$/;
const TZ = /^[A-Za-z]+(?:\/[A-Za-z0-9_+-]+){0,2}$/;
const ID = /^[A-Za-z0-9-]{1,64}$/;
const PKG = /^[a-z0-9][a-z0-9+.-]*$/;

/** The cloud-config the guest reads on first boot. */
export function userData(input: SeedInput): string {
  if (!HEX.test(input.token)) throw new Error('token must be hex');
  const packages = (input.packages ?? GUEST_PACKAGES).filter((p) => PKG.test(p));
  const agent = Buffer.from(input.agentSource, 'utf8').toString('base64');
  const tz = input.timezone !== undefined && TZ.test(input.timezone) ? input.timezone : undefined;
  const lines = [
    '#cloud-config',
    'hostname: bobble-sandbox',
    ...(tz !== undefined ? [`timezone: ${tz}`] : []),
    'users:',
    '  - name: bobble',
    '    gecos: Bobble sandbox',
    '    shell: /bin/bash',
    '    sudo: "ALL=(ALL) NOPASSWD:ALL"',
    '    lock_passwd: true',
    'ssh_pwauth: false',
    'disable_root: true',
    // Its own words on the console the Mac keeps (console.log): the kernel talks
    // to a serial port this machine does not have, so this is the only window.
    "output: {all: '| tee -a /var/log/cloud-init-output.log /dev/hvc0'}",
    'write_files:',
    '  - path: /etc/bobble/token',
    '    permissions: "0600"',
    `    content: "${input.token}"`,
    '  - path: /usr/local/lib/bobble/agent.py',
    '    permissions: "0755"',
    '    encoding: b64',
    `    content: ${agent}`,
    '  - path: /etc/modules-load.d/bobble.conf',
    '    content: |',
    '      virtiofs',
    '      vmw_vsock_virtio_transport',
    // x86-64 Linux programs through Rosetta, when the Mac shares it (the helper's
    // `rosetta` virtio-fs tag): mounted, then registered as their interpreter.
    // The register line's \\x escapes are the kernel's, kept literal.
    '  - path: /usr/local/lib/bobble/rosetta.sh',
    '    permissions: "0755"',
    '    content: |',
    '      #!/bin/sh',
    '      mkdir -p /media/rosetta',
    '      mountpoint -q /media/rosetta || mount -t virtiofs rosetta /media/rosetta 2>/dev/null || exit 0',
    '      [ -x /media/rosetta/rosetta ] || exit 0',
    '      [ -e /proc/sys/fs/binfmt_misc/register ] || mount -t binfmt_misc binfmt_misc /proc/sys/fs/binfmt_misc',
    '      [ -e /proc/sys/fs/binfmt_misc/rosetta ] && exit 0',
    `      printf '%s' '${ROSETTA_BINFMT}' > /proc/sys/fs/binfmt_misc/register`,
    '  - path: /etc/systemd/system/bobble-rosetta.service',
    '    content: |',
    '      [Unit]',
    '      Description=x86-64 programs through Rosetta',
    '      After=local-fs.target',
    '      [Service]',
    '      Type=oneshot',
    '      ExecStart=/usr/local/lib/bobble/rosetta.sh',
    '      [Install]',
    '      WantedBy=multi-user.target',
    '  - path: /etc/systemd/system/bobble-agent.service',
    '    content: |',
    '      [Unit]',
    '      Description=Bobble sandbox agent',
    '      After=network-online.target',
    '      Wants=network-online.target',
    '      [Service]',
    '      ExecStart=/usr/bin/python3 /usr/local/lib/bobble/agent.py',
    '      Restart=always',
    '      RestartSec=1',
    '      [Install]',
    '      WantedBy=multi-user.target',
    // From the next boot on, the kernel and systemd talk to the console the Mac
    // keeps (hvc0); the image's own ttyS0 is a port this virtualizer lacks.
    'bootcmd:',
    '  - [sh, -c, "grep -q console=hvc0 /etc/default/grub || { sed -i \'s/^GRUB_CMDLINE_LINUX=\\"/GRUB_CMDLINE_LINUX=\\"console=hvc0 /\' /etc/default/grub && update-grub; } || true"]',
    'runcmd:',
    '  - [modprobe, virtiofs]',
    '  - [modprobe, vmw_vsock_virtio_transport]',
    '  - [systemctl, daemon-reload]',
    '  - [systemctl, enable, --now, bobble-agent.service]',
    '  - [systemctl, enable, --now, bobble-rosetta.service]',
    ...(packages.length > 0
      ? [
          // Repair first: a first start cut short (the app quit, the Mac slept)
          // leaves dpkg half-done, and apt then refuses everything — configure
          // what was unpacked, then let apt fix what that cannot.
          `  - [sh, -c, "dpkg --configure -a; apt-get -o Acquire::Retries=5 update && DEBIAN_FRONTEND=noninteractive apt-get -o Acquire::Retries=5 -y -f install && DEBIAN_FRONTEND=noninteractive apt-get -o Acquire::Retries=5 install -y --no-install-recommends ${packages.join(' ')}"]`,
        ]
      : []),
    '',
  ];
  return lines.join('\n');
}

/**
 * The network: DHCP on the one virtio card, identified to the Mac's DHCP server
 * by its MAC. Debian's default client id is a DUID, and the Mac's lease file
 * then records that instead of the card's address — so the helper, which finds
 * the guest by its MAC there, never saw it (MEASURED, first boot 2026-11-30).
 */
export function networkConfig(): string {
  return [
    'version: 2',
    'ethernets:',
    '  sandbox:',
    '    match:',
    '      name: "en*"',
    '    dhcp4: true',
    '    dhcp-identifier: mac',
    '',
  ].join('\n');
}

/** The NoCloud meta-data beside it. */
export function metaData(input: Pick<SeedInput, 'instanceId'>): string {
  if (!ID.test(input.instanceId)) throw new Error('bad instance id');
  return `instance-id: ${input.instanceId}\nlocal-hostname: bobble-sandbox\n`;
}
