/**
 * THE REAL THING, SEALED (MOTION_LIVE=1): a block from the module's registry,
 * set up by prepareBlockProject and rendered by HyperFrames through runSealed —
 * no network but localhost, its own home. Skipped where the module is not.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadBlocks, prepareBlockProject } from './blocks.js';
import { isInstalled, readMotionInstall } from './manifest.js';
import { prepareNewProject } from './project.js';
import { runSealed } from './seal.js';
import { describeRuntime, filmNote, runtimeFindings } from './tools.js';

const install = readMotionInstall();
const live = process.env.MOTION_LIVE === '1' && isInstalled(install);

describe.skipIf(!live)('motion, live', () => {
  it('renders a block with its variables set, to an MP4', async () => {
    if (!isInstalled(install)) return;
    const block = loadBlocks(install.registry).find((b) => b.name === 'weight-wave');
    expect(block).toBeDefined();
    const dir = mkdtempSync(path.join(tmpdir(), 'motion-live-'));
    const p = prepareBlockProject({
      block: block as never,
      values: { text: 'TIDEWELL', color: '#5eead4', background: '#062b30' },
      dir,
      vendorDir: install.vendor,
    });
    const r = await runSealed(
      install,
      [
        'render',
        '--quiet',
        '-c',
        p.entry,
        '--variables',
        JSON.stringify(p.variables),
        '-o',
        'renders/out.mp4',
      ],
      {
        cwd: dir,
        timeoutMs: 180_000,
      },
    );
    if (r.code !== 0) console.log(r.stdout.slice(-2000), r.stderr.slice(-2000));
    expect(r.code).toBe(0);
    const mp4 = path.join(dir, 'renders', 'out.mp4');
    expect(existsSync(mp4)).toBe(true);
    const probe = execFileSync(install.ffprobe, [
      '-v',
      'error',
      '-show_entries',
      'stream=codec_name,width,height,nb_frames',
      '-of',
      'compact',
      mp4,
    ]).toString();
    console.log(probe.trim(), readdirSync(dir));
    expect(probe).toContain('codec_name=h264');
    process.env.MOTION_LIVE_OUT = mp4;
    console.log(`MP4 ${mp4}`);
  }, 240_000);
  /* The page a model writes (motion_new, 2026-11-07): three.js from its CDN URL, drawn from
     the seek time, a GSAP title over it. Rendered sealed, so it only works if the URL became
     a local file and the frame is a function of time. */
  it('renders a page written from scratch, three.js drawn from hf-seek, offline', async () => {
    if (!isInstalled(install)) return;
    const dir = mkdtempSync(path.join(tmpdir(), 'motion-new-live-'));
    prepareNewProject({ dir, vendorDir: install.vendor, width: 640, height: 360, seconds: 2 });
    writeFileSync(
      path.join(dir, 'index.html'),
      `<!doctype html><html><head><meta charset="UTF-8">
<script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/three@0.147.0/build/three.min.js"></script>
<style>html,body{margin:0;width:640px;height:360px;overflow:hidden;background:#06121a}
#root{position:relative;width:640px;height:360px}canvas{position:absolute;inset:0}
#t{position:absolute;left:32px;bottom:28px;color:#f2f5f7;font:700 40px Inter}</style></head><body>
<div id="root" data-composition-id="main" data-start="0" data-duration="2" data-width="640" data-height="360">
<div id="t" class="clip" data-start="0" data-duration="2">Planet</div></div>
<script>
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(640, 360); document.getElementById('root').prepend(renderer.domElement);
const scene = new THREE.Scene(); const camera = new THREE.PerspectiveCamera(40, 640 / 360, 0.1, 50);
camera.position.z = 5; scene.add(new THREE.DirectionalLight(0xffffff, 1.2));
const planet = new THREE.Mesh(new THREE.IcosahedronGeometry(1.2, 1), new THREE.MeshStandardMaterial({ color: 0x2bb3a3, flatShading: true }));
scene.add(planet); scene.add(new THREE.AmbientLight(0x335566, 0.6));
function renderAt(t) { planet.rotation.y = t * 1.5; renderer.render(scene, camera); }
window.addEventListener('hf-seek', (e) => renderAt(e.detail.time)); renderAt(0);
const tl = gsap.timeline({ paused: true });
tl.fromTo('#t', { opacity: 0, y: 20 }, { opacity: 1, y: 0, duration: 0.6 }, 0.2);
window.__timelines = window.__timelines || {}; window.__timelines["main"] = tl;
</script></body></html>`,
    );
    // What motion_render does first: the CDN URLs become local files.
    const { localizeProject } = await import('./project.js');
    expect(localizeProject({ dir, vendorDir: install.vendor }).unvendored).toEqual([]);
    const r = await runSealed(
      install,
      ['render', '--quiet', '-c', 'index.html', '-o', 'renders/new.mp4'],
      {
        cwd: dir,
        timeoutMs: 180_000,
      },
    );
    if (r.code !== 0) console.log(r.stdout.slice(-2000), r.stderr.slice(-2000));
    expect(r.code).toBe(0);
    const mp4 = path.join(dir, 'renders', 'new.mp4');
    expect(existsSync(mp4)).toBe(true);
    console.log(`NEW MP4 ${mp4}`);
    // It moves, so nothing to say about it.
    expect(filmNote(install, mp4)).toBeNull();
  }, 240_000);

  it('says so when a render is one flat colour (the empty page motion_new makes)', async () => {
    if (!isInstalled(install)) return;
    const dir = mkdtempSync(path.join(tmpdir(), 'motion-blank-live-'));
    prepareNewProject({ dir, vendorDir: install.vendor, width: 640, height: 360, seconds: 2 });
    expect(existsSync(path.join(dir, 'assets/vendor/three@0.147.0/build/three.min.js'))).toBe(true);
    const r = await runSealed(
      install,
      ['render', '--quiet', '-c', 'index.html', '-o', 'renders/blank.mp4'],
      {
        cwd: dir,
        timeoutMs: 180_000,
      },
    );
    expect(r.code).toBe(0);
    const note = filmNote(install, path.join(dir, 'renders', 'blank.mp4'));
    console.log('BLANK NOTE', note);
    expect(note).toContain('one flat colour');
  }, 240_000);

  it('names a script that throws before its timeline registers (2026-11-26, the ad)', async () => {
    if (!isInstalled(install)) return;
    const dir = mkdtempSync(path.join(tmpdir(), 'motion-live-'));
    const p = prepareNewProject({
      dir,
      vendorDir: install.vendor,
      width: 320,
      height: 180,
      seconds: 2,
    });
    const page = readFileSync(path.join(dir, p.entry), 'utf8').replace(
      'const tl = gsap.timeline({ paused: true });',
      'const tl = gsap.timeline({ paused: true });\n      const len = document.getElementById("nope").getTotalLength();',
    );
    writeFileSync(path.join(dir, p.entry), page);
    const r = await runSealed(install, ['check', '.', '--json'], { cwd: dir, timeoutMs: 120_000 });
    const said = describeRuntime(runtimeFindings(r.stdout) ?? []);
    expect(said?.errors).toBeGreaterThan(0);
    expect(said?.text).toContain("reading 'getTotalLength'");
  }, 150_000);
});
