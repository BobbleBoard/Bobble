/**
 * THE PERSON'S OUTPUT STYLE — one line after their message, every turn it is set.
 *
 * The user (2026-11-30): "appending prompt to say 'user prefers you being <style>,
 * actively attempt to steer your responses in this direction'". The app writes the
 * line for the chosen style (Default writes none) to BOBBLE_OUTPUT_STYLE_FILE; it
 * is read at the start of each turn and rides in the turn's hidden note, at the
 * END of the prompt — a change applies to the next message, and the cached prefix
 * is untouched.
 */
import { readFileSync } from 'node:fs';

export function readOutputStyle(file: string | undefined): string | null {
  if (file === undefined || file === '') return null;
  try {
    const o = JSON.parse(readFileSync(file, 'utf8')) as { line?: unknown };
    const line = typeof o.line === 'string' ? o.line.trim() : '';
    return line === '' ? null : line.slice(0, 1200);
  } catch {
    return null;
  }
}
