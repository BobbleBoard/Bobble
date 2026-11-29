/**
 * The background-job wire: the status key, the tool names and the payload the
 * panel reads. Dependency-free (the same discipline as tool-cli-groups.ts), so
 * the renderer can import it without the job runner's child_process.
 */

/** setStatus key the harness publishes the live job list under. */
export const HARNESS_JOBS_STATUS_KEY = 'harness-jobs';

/**
 * The tools that manage jobs. In CLI mode they are one group, `job`, and read
 * `job list`, `job output 3`, `job input 3 "y"`, `job stop 3`, `job wait 3` —
 * the group name is their prefix, so the CLI derives the words itself.
 */
export const JOB_TOOL_NAMES = [
  'job_list',
  'job_output',
  'job_input',
  'job_stop',
  'job_wait',
] as const;
export type JobToolName = (typeof JOB_TOOL_NAMES)[number];

export type JobState = 'running' | 'done' | 'error' | 'stopped';

/**
 * Why a command became a background task. Words the model and the panel both
 * read, so each is a cause a person would recognise.
 */
export type JobReason =
  /** The command's clock ran out. */
  | 'clock'
  /** A process it started is listening on a port and the command went quiet. */
  | 'server'
  /** It printed a prompt (a line with no end) and went quiet. */
  | 'prompt'
  /** It printed nothing and used no CPU for a long stretch. */
  | 'idle'
  /** The person pressed "Run in background". */
  | 'person'
  /** The model asked for it (`background: true`). */
  | 'asked'
  /** One of Bobble's own commands said its job is waiting for memory (memory-wait.ts). */
  | 'waiting';

/** One job as the renderer sees it. */
export interface JobStatusItem {
  readonly id: number;
  /** The tool call that started it (keys the chat row's button). */
  readonly callId: string;
  /** The command as the model wrote it. */
  readonly command: string;
  readonly state: JobState;
  readonly reason?: JobReason;
  readonly startedAt: number;
  /** When it stopped belonging to its tool call. */
  readonly backgroundedAt?: number;
  readonly endedAt?: number;
  readonly exitCode?: number | null;
  readonly pid?: number;
  /** The log, relative to `cwd` (absent while it is still in the foreground). */
  readonly log?: string;
  /** Absolute folder it runs in. */
  readonly cwd: string;
  /** The last lines it printed. */
  readonly tail: string;
  /** A port a process of this job listens on, when known. */
  readonly port?: string;
  /** It looks like it is waiting for an answer. */
  readonly waiting?: boolean;
  /** The pi session that started it. */
  readonly session?: string;
}

/** The JSON payload published under {@link HARNESS_JOBS_STATUS_KEY}. */
export interface HarnessJobsStatus {
  readonly jobs: readonly JobStatusItem[];
}
