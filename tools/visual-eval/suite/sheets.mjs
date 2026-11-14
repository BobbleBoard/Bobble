#!/usr/bin/env node
/**
 * THE VISUAL SUITE, LAID OUT FOR LOOKING — after a run of visual-suite.json
 * through the headed deep-tasks probe (TASK_FILE=tools/visual-eval/suite/visual-suite.json).
 *
 * For every task the probe kept files for (`<run>/task-<id>-files/`): a film becomes a
 * 4×3 sheet of frames spread over its length with the time on each, a page or an SVG a
 * headless screenshot (desktop, and the page's phone width), a deck QuickLook's
 * thumbnails. One `index.html` puts them in the category × level grid with the turn's
 * time, the probe's verdicts and the suite's checklist for each task, to judge by eye.
 * No model; headless; touches nothing outside the run folder.
 *
 *   node tools/visual-eval/suite/sheets.mjs <run dir> [<run dir> ...]
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { launchChromium } from '../lib/env.mjs';

const HERE = path.dirname(new URL(import.meta.url).pathname);
const SUITE = JSON.parse(readFileSync(path.join(HERE, 'visual-suite.json'), 'utf8'));
const LEVELS = ['easy', 'medium', 'hard'];
const esc = (s) =>
  String(s).replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c],
  );

function filmSheet(file, out) {
  const dur = Number(
    execFileSync('ffprobe', [
      '-v',
      'error',
      '-show_entries',
      'format=duration',
      '-of',
      'csv=p=0',
      file,
    ])
      .toString()
      .trim(),
  );
  if (!(dur > 0)) return null;
  const n = 12;
  const tmp = `${out}.frames`;
  mkdirSync(tmp, { recursive: true });
  for (let i = 0; i < n; i++) {
    const t = (dur * (i + 0.5)) / n;
    const frame = path.join(tmp, `f${String(i).padStart(2, '0')}.png`);
    const label = `,drawtext=text='${t.toFixed(1)}s':x=8:y=8:fontsize=20:fontcolor=white:box=1:boxcolor=black@0.5`;
    // An ffmpeg built without freetype has no drawtext: the frame, unlabelled (times in the note).
    for (const vf of [`scale=480:-2${label}`, 'scale=480:-2']) {
      try {
        execFileSync(
          'ffmpeg',
          [
            '-v',
            'error',
            '-y',
            '-ss',
            t.toFixed(2),
            '-i',
            file,
            '-frames:v',
            '1',
            '-vf',
            vf,
            frame,
          ],
          { stdio: 'pipe' },
        );
        break;
      } catch {}
    }
  }
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-pattern_type',
    'glob',
    '-i',
    path.join(tmp, 'f*.png'),
    '-vf',
    'tile=4x3:padding=4:color=0x202020',
    '-frames:v',
    '1',
    out,
  ]);
  const [w, h] = execFileSync('ffprobe', [
    '-v',
    'error',
    '-select_streams',
    'v:0',
    '-show_entries',
    'stream=width,height',
    '-of',
    'csv=p=0',
    file,
  ])
    .toString()
    .trim()
    .split(',');
  return {
    kind: 'film',
    sheet: out,
    note: `${dur.toFixed(1)} s, ${w}×${h}; frames every ${(dur / n).toFixed(1)} s from ${(dur / n / 2).toFixed(1)} s`,
  };
}

async function pageShots(browser, file, out) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(pathToFileURL(file).href, { waitUntil: 'load', timeout: 20_000 }).catch(() => {});
  await page.waitForTimeout(1500);
  await page.screenshot({ path: out, fullPage: false });
  const phone = out.replace(/\.png$/, '-phone.png');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: phone, fullPage: false });
  const scrollW = await page.evaluate(() => document.documentElement.scrollWidth);
  await page.close();
  return {
    kind: 'page',
    sheet: out,
    extra: phone,
    note: scrollW > 392 ? `phone width scrolls sideways (${scrollW}px)` : '',
  };
}

function deckThumbs(file, out) {
  const dir = `${out}.ql`;
  mkdirSync(dir, { recursive: true });
  try {
    execFileSync('qlmanage', ['-t', '-s', '1200', '-o', dir, file], { stdio: 'ignore' });
  } catch {}
  const png = readdirSync(dir).find((f) => f.endsWith('.png'));
  return png ? { kind: 'deck', sheet: path.join(dir, png), note: 'first slide (QuickLook)' } : null;
}

async function main() {
  const runs = process.argv.slice(2);
  if (runs.length === 0) {
    console.error('sheets: name one or more run folders');
    process.exit(2);
  }
  const browser = await launchChromium();
  for (const run of runs) {
    const outDir = path.join(run, 'suite-sheets');
    mkdirSync(outDir, { recursive: true });
    const cells = {};
    for (const t of SUITE) {
      const filesDir = path.join(run, `task-${t.id}-files`);
      const verdicts = existsSync(path.join(run, `task-${t.id}.json`))
        ? (JSON.parse(readFileSync(path.join(run, `task-${t.id}.json`), 'utf8')).verdicts ?? [])
        : null;
      const made = [];
      if (existsSync(filesDir)) {
        const files = readdirSync(filesDir, { recursive: true })
          .map((f) => path.join(filesDir, String(f)))
          .filter((f) => statSync(f).isFile());
        for (const f of files) {
          const base = path.join(
            outDir,
            `${t.id}-${path.basename(f).replace(/[^\w.-]/g, '_')}.png`,
          );
          try {
            if (/\.mp4$/i.test(f)) made.push(filmSheet(f, base));
            else if (/\.(html?|svg)$/i.test(f)) made.push(await pageShots(browser, f, base));
            else if (/\.(pptx|docx)$/i.test(f)) made.push(deckThumbs(f, base));
          } catch (e) {
            made.push({ kind: 'error', note: `${path.basename(f)}: ${String(e).slice(0, 160)}` });
          }
        }
      }
      // Nothing kept: the probe's own end-of-turn shot of the window.
      const shot = path.join(run, `task-${t.id}.png`);
      if (made.filter(Boolean).length === 0 && existsSync(shot))
        made.push({ kind: 'window', sheet: shot, note: 'no file kept; the window at the end' });
      cells[t.id] = { t, verdicts, made: made.filter(Boolean) };
      console.log(
        `${t.id}: ${cells[t.id].made.map((m) => m.kind).join(', ') || (verdicts ? 'nothing made' : 'not run')}`,
      );
    }
    const cats = [...new Set(SUITE.map((t) => t.category))];
    const rel = (p) => path.relative(outDir, p);
    const cell = (t) => {
      const c = cells[t.id];
      if (c.verdicts === null) return `<td class="none">not run</td>`;
      const v = c.verdicts;
      const passed = v.filter((x) => x.pass).length;
      const turn = v.find((x) => x.name === 'turn ended');
      const imgs = c.made
        .map(
          (m) =>
            (m.sheet ? `<a href="${esc(rel(m.sheet))}"><img src="${esc(rel(m.sheet))}"></a>` : '') +
            (m.extra
              ? `<a href="${esc(rel(m.extra))}"><img class="phone" src="${esc(rel(m.extra))}"></a>`
              : '') +
            (m.note ? `<div class="note">${esc(m.note)}</div>` : ''),
        )
        .join('');
      return `<td><div class="head">${esc(t.level)} · ${passed}/${v.length} · ${esc(turn?.note ?? '')}</div>${imgs || '<div class="note">nothing made</div>'}
<details><summary>brief and checklist</summary><p>${esc(t.prompt)}</p><ul>${t.look.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
<p class="fails">${v
        .filter((x) => !x.pass)
        .map((x) => esc(`${x.name} ${x.note ?? ''}`))
        .join('<br>')}</p></details></td>`;
    };
    const rows = cats
      .map(
        (c) =>
          `<tr><th>${esc(c)}</th>${LEVELS.map((l) => {
            const t = SUITE.find((x) => x.category === c && x.level === l);
            return t ? cell(t) : '<td></td>';
          }).join('')}</tr>`,
      )
      .join('\n');
    writeFileSync(
      path.join(outDir, 'index.html'),
      `<!doctype html><meta charset="utf-8"><title>Visual suite: ${esc(path.basename(run))}</title>
<style>body{font:14px -apple-system,system-ui,sans-serif;margin:16px;background:#f6f6f4;color:#1b1b1b}
table{border-collapse:collapse;width:100%}th,td{border:1px solid #ddd;vertical-align:top;padding:8px;background:#fff}
th{width:140px;text-align:left}td img{max-width:100%;display:block;margin-bottom:4px}td img.phone{max-width:30%}
.head{font-weight:600;margin-bottom:6px}.note{color:#666;font-size:12px}.none{color:#aaa}.fails{color:#a33;font-size:12px}
@media (prefers-color-scheme:dark){body{background:#151515;color:#eee}th,td{background:#1f1f1f;border-color:#333}}</style>
<h1>Visual suite — ${esc(path.basename(run))}</h1>
<table><tr><th></th>${LEVELS.map((l) => `<th>${l}</th>`).join('')}</tr>
${rows}</table>`,
    );
    console.log(`→ ${path.join(outDir, 'index.html')}`);
  }
  await browser.close();
}

await main();
