/**
 * The training gym's cheat sheet (tools/harness-train): a file whose text is
 * appended to the system prompt for TEACHER runs only. Null when the variable is
 * unset, the file is missing or empty — so a real chat never sees anything.
 */
import { readFileSync } from 'node:fs';

export function readTrainBrief(file: string | undefined): string | null {
  if (file === undefined || file === '') return null;
  try {
    const text = readFileSync(file, 'utf8').trim();
    return text === '' ? null : text;
  } catch {
    return null;
  }
}
