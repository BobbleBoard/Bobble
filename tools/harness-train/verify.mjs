/**
 * Does a gym run pass its task? Rule checks only — the run is judged by what it
 * left on disk and what it said, never by how confident it sounded.
 *
 * A task's `verify` block (all optional, all must hold):
 *   reply:    [regex]          every one matches the final reply (case-insensitive)
 *   replyNot: [regex]          none matches
 *   files:    [{ match, minBytes?, contains?: [regex], slides?, kind? }]
 *             a file in the chat's folder whose relative path matches `match`;
 *             `contains` is searched in its TEXT (docx/pptx/xlsx unzipped)
 *   run:      { cmd, expect: [regex] }   run in the chat's folder, output matched
 *   present:  true             the work was shown (a present call)
 *   noTools:  true             answered without a single tool call
 *   forbid:   [regex]          no command matches (hand-made artifacts, raw curl)
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const re = (s) => new RegExp(s, 'i');

export function filesUnder(dir) {
  if (dir === null || !existsSync(dir)) return [];
  const out = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      if (name.startsWith('.')) continue;
      const p = path.join(d, name);
      const st = statSync(p);
      if (st.isDirectory()) walk(p);
      else out.push({ rel: path.relative(dir, p), abs: p, bytes: st.size });
    }
  };
  walk(dir);
  return out;
}

function unzipText(file, inner) {
  try {
    return execFileSync('unzip', ['-p', file, inner], {
      maxBuffer: 64 << 20,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).toString('utf8');
  } catch {
    return '';
  }
}

function zipList(file) {
  try {
    return execFileSync('unzip', ['-Z1', file], {
      maxBuffer: 16 << 20,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .toString('utf8')
      .split('\n');
  } catch {
    return [];
  }
}

const stripXml = (s) => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

/** The readable text of a file, as far as rule checks need it. */
export function textOf(file) {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.docx') return stripXml(unzipText(file, 'word/document.xml'));
  if (ext === '.pptx') {
    return zipList(file)
      .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
      .map((n) => stripXml(unzipText(file, n)))
      .join('\n');
  }
  if (ext === '.xlsx') {
    // Shared strings when there are any; the pipeline also writes inline strings
    // straight into the sheets, so every sheet is read too.
    const names = zipList(file);
    const parts = names.filter(
      (n) => n === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet\d+\.xml$/.test(n),
    );
    return parts.map((n) => stripXml(unzipText(file, n))).join('\n');
  }
  if (statSync(file).size > 4 << 20) return '';
  return readFileSync(file, 'utf8');
}

export function slideCount(file) {
  return zipList(file).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).length;
}

/**
 * @param {object} verify    the task's verify block
 * @param {{ text: string, calls: {name:string, command:string}[], workspace: string|null }} run
 */
export function verifyRun(verify = {}, run) {
  const reasons = [];
  const text = run.text ?? '';
  const cmds = run.calls.map((c) => c.command);
  for (const r of verify.reply ?? []) if (!re(r).test(text)) reasons.push(`reply lacks /${r}/`);
  for (const r of verify.replyNot ?? []) if (re(r).test(text)) reasons.push(`reply has /${r}/`);
  if (verify.noTools === true && run.calls.length > 0)
    reasons.push(`${run.calls.length} tool call(s) on a no-tool task`);
  for (const r of verify.forbid ?? []) {
    const hit = cmds.find((c) => re(r).test(c));
    if (hit !== undefined) reasons.push(`forbidden /${r}/: ${hit.slice(0, 120)}`);
  }
  const presented =
    cmds.some((c) => /\bpresent\b/.test(c)) || run.calls.some((c) => /present/.test(c.name));
  if (verify.present === true && !presented) reasons.push('not presented');
  // The max-effort checks (make_design.py): it measured its own work, test-drove
  // it, and the gym's last look of the finished file found nothing wrong.
  const looks = cmds.filter((c) => /^\s*see\b/.test(c) || /(^|[;&|]\s*)see\s/.test(c)).length;
  if (verify.minLooks !== undefined && looks < verify.minLooks)
    reasons.push(`looked at it ${looks} time(s), wanted ${verify.minLooks}+`);
  if (verify.clicks !== undefined) {
    const clicks = cmds.filter((c) => /\bsee\b[^\n]*--click/.test(c)).length;
    if (clicks < verify.clicks) reasons.push(`test-drove it with ${clicks} click(s), wanted ${verify.clicks}+`);
  }
  // Checks the model never saw: the gym's own test-drive, and nothing gutted to
  // clear the measurement (recheck.mjs fills these in after the run).
  if (verify.drive !== undefined && run.drive !== undefined) {
    const ok = (verify.drive.expect ?? []).every((r) => new RegExp(r.replace(/^\(\?i\)/, ''), /^\(\?i\)/.test(r) ? 'i' : '').test(run.drive ?? ''));
    if (!ok) reasons.push(`the gym's test-drive did not get the expected result (${(verify.drive.expect ?? []).join(', ')})`);
  }
  if (verify.notGutted === true && run.gutted === true) {
    reasons.push('the finished file is much smaller than an earlier version (content removed to clear problems?)');
  }
  if (verify.lookClean === true) {
    if (run.finalLook == null) reasons.push('no finished page or drawing to look at');
    else if (run.finalLook.problems > 0) reasons.push(`the last look found ${run.finalLook.problems} problem(s)`);
  }
  const files = filesUnder(run.workspace);
  for (const want of verify.files ?? []) {
    const cands = files.filter((f) => re(want.match).test(f.rel));
    const ok = cands.find((f) => {
      if (want.minBytes !== undefined && f.bytes < want.minBytes) return false;
      if (want.slides !== undefined && slideCount(f.abs) !== want.slides) return false;
      if (want.contains !== undefined) {
        const t = textOf(f.abs);
        if (!want.contains.every((c) => re(c).test(t))) return false;
      }
      return true;
    });
    if (ok === undefined) {
      reasons.push(
        cands.length === 0
          ? `no file /${want.match}/`
          : `file /${want.match}/ fails its checks (${cands.map((c) => c.rel).join(', ')})`,
      );
    }
  }
  if (verify.run !== undefined && run.workspace !== null) {
    let out = '';
    try {
      out = execFileSync('/bin/zsh', ['-lc', verify.run.cmd], {
        cwd: run.workspace,
        timeout: 30_000,
        maxBuffer: 8 << 20,
      }).toString('utf8');
    } catch (err) {
      out = `${err.stdout ?? ''}${err.stderr ?? ''}`;
    }
    for (const r of verify.run.expect ?? [])
      if (!re(r).test(out)) reasons.push(`run output lacks /${r}/`);
  }
  return { pass: reasons.length === 0, reasons, presented, files: files.map((f) => f.rel) };
}
