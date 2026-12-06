import sharp from 'sharp';
import type { FluxBox } from '../shared/tool-contracts';

/**
 * Build an inpaint mask from [top, left, bottom, right] boxes on the 0–1000 grid.
 * The result is transparent outside the boxes and opaque white inside, the convention
 * the ComfyUI and Sharp inpaint paths read from the alpha channel. `paddingRatio`
 * grows each box slightly so the model can blend the seam.
 */
export async function regionAlphaMask(width: number, height: number, boxes: FluxBox[], paddingRatio = 0.02): Promise<Buffer> {
  if (!(width > 0) || !(height > 0)) throw new Error('Mask size must be positive.');
  if (boxes.length === 0) throw new Error('Mask needs at least one box.');
  const padX = Math.round(width * paddingRatio);
  const padY = Math.round(height * paddingRatio);
  const rects = boxes.map(([top, left, bottom, right]) => {
    const x = Math.max(0, Math.floor(left / 1000 * width) - padX);
    const y = Math.max(0, Math.floor(top / 1000 * height) - padY);
    const x2 = Math.min(width, Math.ceil(right / 1000 * width) + padX);
    const y2 = Math.min(height, Math.ceil(bottom / 1000 * height) + padY);
    return `<rect x="${x}" y="${y}" width="${Math.max(1, x2 - x)}" height="${Math.max(1, y2 - y)}" fill="#fff"/>`;
  }).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${rects}</svg>`;
  return sharp(Buffer.from(svg)).ensureAlpha().png().toBuffer();
}

/** Opaque black/white version (white = edit) for providers that ignore alpha, such as Runware. */
export async function opaqueMask(alphaMask: Buffer): Promise<Buffer> {
  return sharp(alphaMask).flatten({ background: '#000000' }).png().toBuffer();
}

/** Blur the mask edge so generated content fades into the original instead of ending at a hard rectangle. */
export async function featherMask(alphaMask: Buffer, radiusPx: number): Promise<Buffer> {
  if (radiusPx < 1) return alphaMask;
  const alpha = await sharp(alphaMask).ensureAlpha().extractChannel('alpha').blur(radiusPx / 2).toBuffer();
  const { width, height } = await sharp(alphaMask).metadata();
  return sharp({ create: { width: width!, height: height!, channels: 3, background: '#ffffff' } })
    .joinChannel(alpha).png().toBuffer();
}

/**
 * Keep every pixel outside the (feathered) mask from the original and take the generated
 * pixels inside it. Providers repaint the whole frame; this guarantees the untouched area.
 */
export async function compositeInsideMask(original: Buffer, generated: Buffer, alphaMask: Buffer): Promise<Buffer> {
  const { width, height } = await sharp(original).metadata();
  const alpha = await sharp(alphaMask).resize(width!, height!, { fit: 'fill' }).ensureAlpha().extractChannel('alpha').toBuffer();
  const patch = await sharp(generated).resize(width!, height!, { fit: 'fill' }).removeAlpha().joinChannel(alpha).png().toBuffer();
  return sharp(original).composite([{ input: patch, blend: 'over' }]).png().toBuffer();
}
