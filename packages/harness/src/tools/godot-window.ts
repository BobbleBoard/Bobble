/**
 * GODOT RUNS HEADLESS, OR NOT AT ALL, FROM A SHELL.
 *
 * MEASURED, corp run 4 of 2026-10-25: an engineer checked its project with
 * `godot --editor --quit` — no `--headless` — and Godot opened its editor in a
 * real window on the person's screen ("OpenGL API 4.1 Metal … Using Device:
 * Apple M5 Pro"), taking focus while they were at the keyboard. Runs are
 * invisible by default here; the godot commands (`godot run`, `godot check`,
 * `godot shot`) already run it the quiet way. So a line that starts the binary
 * with flags and without --headless is answered with the flag. `--version` and
 * `--help` only print, and pass.
 */

/** The refusal for a windowed Godot run, or null to let the line through. */
export function godotWindowRefusal(command: string): string | null {
  for (const part of command.split(/;|&&|\|\||\||\n/)) {
    const words = part.trim().split(/\s+/);
    // `timeout 30 godot …`, `env X=1 godot …`: past the wrappers to the program.
    let i = 0;
    while (
      i < words.length &&
      /^(timeout|gtimeout|env|nice|time|exec)$|^\d+[smh]?$|^\w+=/.test(words[i] ?? '')
    )
      i++;
    const prog = words[i] ?? '';
    if (!/(^|\/)godot$/i.test(prog) && !/Godot\.app\/Contents\/MacOS\/Godot$/.test(prog)) continue;
    // Redirections (`2>&1`, `> log`) are the shell's, not Godot's flags.
    const args = words.slice(i + 1).filter((a) => !/^(\d?>>?|&>|<)/.test(a));
    // Bobble's own subcommands (`godot run`, `godot new`…) are not the binary.
    if (args.length === 0 || !args[0]?.startsWith('-')) continue;
    if (args.includes('--headless')) continue;
    if (args.every((a) => /^(--version|-v|--help|-h)$/.test(a))) continue;
    return (
      'Not run: that starts Godot in a window on the screen. Add `--headless` (for a check: ' +
      '`godot --headless --path <project> --quit`), or use the godot commands, which run it ' +
      'without a window — and `godot shot` for a picture.'
    );
  }
  return null;
}
