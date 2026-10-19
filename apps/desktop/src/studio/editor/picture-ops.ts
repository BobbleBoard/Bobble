/**
 * PIXEL WORK THE EDITOR DOES ITSELF — crop, scale, putting a region edit back,
 * a new background behind a cutout, text set on the picture.
 *
 * None of these needs a model, so none goes to the engines: the window has a
 * canvas, and the result is saved as a new file by main (`editor:save-picture`)
 * so it is a real version with a real path, like a generated one.
 *
 * Pictures are FETCHED (pd-file:// or a dropped file's object URL) and decoded
 * to bitmaps rather than drawn from <img>, so the canvas is never tainted and
 * can always be read back.
 */
import { pdFileUrl } from '../../chat/canvas/file-preview';
import type { PixelBox } from './editor-model';

/** The URL a version is drawn with. */
export function srcOf(path: string, src?: string): string {
  return src ?? pdFileUrl(path);
}

async function bitmap(url: string): Promise<ImageBitmap> {
  /* A data: URL (a Vision mask) is decoded here, not fetched: the window's
     CSP lets `fetch` reach pd-file: and blob: only. */
  if (url.startsWith('data:')) {
    const comma = url.indexOf(',');
    const type = url.slice(5, comma).split(';')[0] || 'image/png';
    const bin = atob(url.slice(comma + 1));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return createImageBitmap(new Blob([bytes], { type }));
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error("Couldn't read the picture. It may have been moved.");
  return createImageBitmap(await res.blob());
}

function canvasOf(
  width: number,
  height: number,
): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext('2d');
  if (ctx === null) throw new Error("This window couldn't draw the picture.");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  return { canvas, ctx };
}

function pngBase64(canvas: HTMLCanvasElement): Promise<string> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob === null) {
        reject(new Error("Couldn't make the picture."));
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const url = String(reader.result);
        resolve(url.slice(url.indexOf(',') + 1));
      };
      reader.onerror = () => reject(new Error("Couldn't make the picture."));
      reader.readAsDataURL(blob);
    }, 'image/png');
  });
}

/** Keep a canvas as a new picture file; resolves to its path. */
async function keep(canvas: HTMLCanvasElement, name: string): Promise<string> {
  const res = await window.piDesktop.invoke('editor:save-picture', {
    base64: await pngBase64(canvas),
    name,
  });
  if (!res.ok) throw new Error(res.reason);
  return res.path;
}

export interface Source {
  readonly path: string;
  readonly src?: string;
}

/** A box of the picture, as its own file — a crop, or a region for the engine. */
export async function cropPicture(source: Source, box: PixelBox, name: string): Promise<string> {
  const img = await bitmap(srcOf(source.path, source.src));
  const { canvas, ctx } = canvasOf(box.width, box.height);
  ctx.drawImage(img, box.x, box.y, box.width, box.height, 0, 0, box.width, box.height);
  img.close();
  return keep(canvas, name);
}

/** The picture at a new size (no new detail — that is what Upscale would add). */
export async function scalePicture(
  source: Source,
  size: { readonly width: number; readonly height: number },
  name: string,
): Promise<string> {
  const img = await bitmap(srcOf(source.path, source.src));
  const { canvas, ctx } = canvasOf(size.width, size.height);
  ctx.drawImage(img, 0, 0, size.width, size.height);
  img.close();
  return keep(canvas, name);
}

/** How a region edit is let into the picture. */
export type RegionMask =
  /** The object Vision found: a grey mask the picture's size, white = the object. */
  | { readonly kind: 'mask'; readonly dataUrl: string }
  /** No object under the pin: a disc around it, in picture pixels. */
  | { readonly kind: 'disc'; readonly cx: number; readonly cy: number; readonly r: number };

/** A grey mask (luminance) as an alpha mask, at a size — the canvas only masks by alpha. */
async function alphaMask(
  dataUrl: string,
  width: number,
  height: number,
): Promise<HTMLCanvasElement> {
  const img = await bitmap(dataUrl);
  const { canvas, ctx } = canvasOf(width, height);
  ctx.drawImage(img, 0, 0, width, height);
  img.close();
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const px = data.data;
  for (let i = 0; i < px.length; i += 4) {
    const v = px[i] ?? 0;
    px[i] = 255;
    px[i + 1] = 255;
    px[i + 2] = 255;
    px[i + 3] = v;
  }
  ctx.putImageData(data, 0, 0);
  return canvas;
}

/**
 * PUT A REGION EDIT BACK. The engine redrew the crop `box`; this lays its
 * result over the original through the region's mask — feathered a little so
 * the seam is not a line — and leaves every pixel outside the region exactly
 * as it was.
 */
export async function compositeRegion(
  original: Source,
  patchPath: string,
  box: PixelBox,
  mask: RegionMask,
  name: string,
): Promise<string> {
  const base = await bitmap(srcOf(original.path, original.src));
  const patch = await bitmap(pdFileUrl(patchPath));
  const { canvas, ctx } = canvasOf(base.width, base.height);
  ctx.drawImage(base, 0, 0);

  // The patch, laid into its box on a layer the picture's size…
  const layer = canvasOf(base.width, base.height);
  layer.ctx.drawImage(patch, box.x, box.y, box.width, box.height);
  patch.close();

  // …cut to the region, with a soft edge.
  const feather = Math.max(2, Math.round(Math.min(box.width, box.height) * 0.015));
  const cut = canvasOf(base.width, base.height);
  cut.ctx.filter = `blur(${feather}px)`;
  if (mask.kind === 'mask') {
    cut.ctx.drawImage(await alphaMask(mask.dataUrl, base.width, base.height), 0, 0);
  } else {
    cut.ctx.fillStyle = '#fff';
    cut.ctx.beginPath();
    cut.ctx.arc(mask.cx, mask.cy, Math.max(1, mask.r - feather), 0, Math.PI * 2);
    cut.ctx.fill();
  }
  cut.ctx.filter = 'none';
  // Nothing outside the box can change, whatever the blur reached.
  cut.ctx.globalCompositeOperation = 'destination-in';
  cut.ctx.fillStyle = '#fff';
  cut.ctx.fillRect(box.x, box.y, box.width, box.height);

  layer.ctx.globalCompositeOperation = 'destination-in';
  layer.ctx.drawImage(cut.canvas, 0, 0);
  ctx.drawImage(layer.canvas, 0, 0);
  base.close();
  return keep(canvas, name);
}

/** What goes behind a cutout. */
export type Backdrop =
  | { readonly kind: 'white' }
  | { readonly kind: 'colour'; readonly colour: string }
  /** The original picture, blurred: the subject stays sharp in its own scene. */
  | { readonly kind: 'blur'; readonly original: Source }
  /** A picture made for it (Scene: a generated background). */
  | { readonly kind: 'picture'; readonly path: string };

/** A cutout on a new background, the cutout's own size. */
export async function backdropPicture(
  cutoutPath: string,
  backdrop: Backdrop,
  name: string,
): Promise<string> {
  const cut = await bitmap(pdFileUrl(cutoutPath));
  const { canvas, ctx } = canvasOf(cut.width, cut.height);
  if (backdrop.kind === 'white' || backdrop.kind === 'colour') {
    ctx.fillStyle = backdrop.kind === 'white' ? '#ffffff' : backdrop.colour;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  } else if (backdrop.kind === 'blur') {
    const orig = await bitmap(srcOf(backdrop.original.path, backdrop.original.src));
    const r = Math.max(8, Math.round(Math.min(cut.width, cut.height) * 0.02));
    ctx.filter = `blur(${r}px)`;
    // Drawn a little larger so the blur does not pull transparent edges in.
    ctx.drawImage(orig, -r * 2, -r * 2, canvas.width + r * 4, canvas.height + r * 4);
    ctx.filter = 'none';
    orig.close();
  } else {
    const bg = await bitmap(pdFileUrl(backdrop.path));
    // Cover: fill the frame, cropping the background rather than stretching it.
    const s = Math.max(canvas.width / bg.width, canvas.height / bg.height);
    const w = bg.width * s;
    const h = bg.height * s;
    ctx.drawImage(bg, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
    bg.close();
  }
  ctx.drawImage(cut, 0, 0);
  cut.close();
  return keep(canvas, name);
}

/** Text set on the picture. Position is the text's centre, as fractions of the picture. */
export interface TextLayer {
  readonly text: string;
  readonly fx: number;
  readonly fy: number;
  /** Cap size as a fraction of the picture's height. */
  readonly size: number;
  readonly colour: string;
}

export async function textOnPicture(
  source: Source,
  layer: TextLayer,
  name: string,
): Promise<string> {
  const img = await bitmap(srcOf(source.path, source.src));
  const { canvas, ctx } = canvasOf(img.width, img.height);
  ctx.drawImage(img, 0, 0);
  img.close();
  const px = Math.max(8, Math.round(layer.size * canvas.height));
  const family = getComputedStyle(document.body).fontFamily || 'system-ui, sans-serif';
  ctx.font = `700 ${px}px ${family}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = layer.colour;
  ctx.shadowColor = 'rgba(0, 0, 0, 0.25)';
  ctx.shadowBlur = Math.round(px * 0.4);
  ctx.shadowOffsetY = Math.round(px * 0.05);
  const lines = layer.text.split('\n');
  const lh = px * 1.15;
  const top = layer.fy * canvas.height - ((lines.length - 1) * lh) / 2;
  lines.forEach((line, i) => {
    ctx.fillText(line, layer.fx * canvas.width, top + i * lh);
  });
  return keep(canvas, name);
}

/**
 * A Vision mask as two alpha masks for the canvas overlay — a light fill and a
 * crisp edge — at the size the picture is drawn. The edge is the mask minus
 * itself shrunk by a couple of pixels.
 */
export async function regionOverlay(
  maskDataUrl: string,
  width: number,
  height: number,
): Promise<{ readonly fill: string; readonly edge: string }> {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const fill = await alphaMask(maskDataUrl, w, h);
  const edge = canvasOf(w, h);
  edge.ctx.drawImage(fill, 0, 0);
  const shrink = canvasOf(w, h);
  shrink.ctx.filter = 'blur(1.5px)';
  shrink.ctx.drawImage(fill, 0, 0);
  shrink.ctx.filter = 'none';
  // A hard threshold of the blurred copy is the mask eroded by ~2px.
  const d = shrink.ctx.getImageData(0, 0, w, h);
  for (let i = 3; i < d.data.length; i += 4) d.data[i] = (d.data[i] ?? 0) > 235 ? 255 : 0;
  shrink.ctx.putImageData(d, 0, 0);
  edge.ctx.globalCompositeOperation = 'destination-out';
  edge.ctx.drawImage(shrink.canvas, 0, 0);
  return { fill: fill.toDataURL('image/png'), edge: edge.canvas.toDataURL('image/png') };
}
