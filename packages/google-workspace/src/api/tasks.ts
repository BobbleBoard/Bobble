/** Google Tasks — list a task list, add a task. */
import { type GoogleClient, GoogleRequestError } from '../http.js';

const API = 'https://tasks.googleapis.com/tasks/v1';

export interface TaskItem {
  readonly id: string;
  readonly title: string;
  readonly done: boolean;
  readonly due?: string;
  readonly notes?: string;
}

interface TaskList {
  readonly id: string;
  readonly title: string;
}

async function findList(
  g: GoogleClient,
  name: string | undefined,
  signal?: AbortSignal,
): Promise<TaskList> {
  const r = await g.json<{ items?: TaskList[] }>('tasks', 'GET', `${API}/users/@me/lists`, {
    query: { maxResults: 100 },
    ...(signal !== undefined ? { signal } : {}),
  });
  const lists = r.items ?? [];
  if (name === undefined || name.trim() === '') {
    const first = lists[0];
    if (first === undefined)
      throw new GoogleRequestError('This Google account has no task lists yet.');
    return first;
  }
  const want = name.trim().toLowerCase();
  const found = lists.find((l) => l.title.toLowerCase() === want);
  if (found === undefined) {
    throw new GoogleRequestError(
      `No task list called "${name}". The lists are: ${lists.map((l) => l.title).join(', ') || 'none'}.`,
    );
  }
  return found;
}

export async function listTasks(
  g: GoogleClient,
  opts: { list?: string; done?: boolean; limit?: number },
  signal?: AbortSignal,
): Promise<{ list: string; tasks: TaskItem[] }> {
  const list = await findList(g, opts.list, signal);
  const r = await g.json<{
    items?: { id: string; title?: string; status?: string; due?: string; notes?: string }[];
  }>('tasks', 'GET', `${API}/lists/${encodeURIComponent(list.id)}/tasks`, {
    query: {
      showCompleted: opts.done === true,
      showHidden: opts.done === true,
      maxResults: Math.min(Math.max(opts.limit ?? 50, 1), 100),
    },
    ...(signal !== undefined ? { signal } : {}),
  });
  return {
    list: list.title,
    tasks: (r.items ?? []).map((t) => ({
      id: t.id,
      title: t.title ?? '(untitled)',
      done: t.status === 'completed',
      ...(t.due !== undefined ? { due: t.due.slice(0, 10) } : {}),
      ...(t.notes !== undefined ? { notes: t.notes } : {}),
    })),
  };
}

export async function addTask(
  g: GoogleClient,
  input: { title: string; due?: string; notes?: string; list?: string },
  signal?: AbortSignal,
): Promise<{ list: string; task: TaskItem }> {
  const list = await findList(g, input.list, signal);
  const due = input.due?.trim();
  const body = {
    title: input.title,
    ...(input.notes !== undefined ? { notes: input.notes } : {}),
    // Tasks keeps a date only; it wants RFC 3339 at midnight UTC.
    ...(due !== undefined && due !== '' ? { due: `${due.slice(0, 10)}T00:00:00.000Z` } : {}),
  };
  const t = await g.json<{ id: string; title?: string; due?: string }>(
    'tasks',
    'POST',
    `${API}/lists/${encodeURIComponent(list.id)}/tasks`,
    { json: body, ...(signal !== undefined ? { signal } : {}) },
  );
  return {
    list: list.title,
    task: {
      id: t.id,
      title: t.title ?? input.title,
      done: false,
      ...(t.due !== undefined ? { due: t.due.slice(0, 10) } : {}),
    },
  };
}
