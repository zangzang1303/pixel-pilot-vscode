/**
 * Pixel work around FLUX.3 results (Sharp only, free): put the untouched area of a region edit back,
 * and prepare / finish an outpaint so the visitor's own picture stays exactly as it was.
 */
const path = require('path');
const sharp = require('sharp');
const { httpError } = require('./core.cjs');

const { regionAlphaMask, featherMask } = require(path.join(__dirname, '..', '..', 'out', 'utils', 'regionMask'));

const clampByte = value => (value < 0 ? 0 : value > 255 ? 255 : Math.round(value));
const rawRgba = (buffer, width, height) => sharp(buffer).resize(width, height, { fit: 'fill' }).ensureAlpha().raw().toBuffer();
const median = values => values.sort((a, b) => a - b)[values.length >> 1] || 0;

/**
 * Klein repaints the whole frame, sometimes a little brighter or warmer. The median difference over
 * pixels that should be identical gives that shift; it is capped so real changes are never "corrected".
 */
function toneShift(original, generated, isReference) {
  const diffs = [[], [], []];
  const step = Math.max(1, Math.floor(original.length / 4 / 40_000));
  for (let pixel = 0; pixel < original.length / 4; pixel += step) {
    if (!isReference(pixel)) continue;
    for (let c = 0; c < 3; c += 1) diffs[c].push(original[pixel * 4 + c] - generated[pixel * 4 + c]);
  }
  return diffs.map(list => Math.max(-12, Math.min(12, median(list))));
}

/**
 * Keep the visitor's pixels outside the boxes (source and target, slightly enlarged with a soft edge).
 * changedPct: share of outside pixels the model had visibly altered, i.e. what was put back.
 */
async function keepOutsideRegions(originalPng, generatedPng, regions) {
  const { width, height } = await sharp(originalPng).metadata();
  const boxes = regions.flatMap(region => [region.sourceBox, region.targetBox].filter(Boolean));
  // The padding leaves room for contact shadows; the blur stays inside it so boxes are fully replaced.
  const hard = await regionAlphaMask(width, height, boxes, 0.04);
  const soft = await featherMask(hard, Math.max(2, Math.min(width, height) * 0.03));
  const mask = await sharp(soft).extractChannel('alpha').raw().toBuffer();
  const before = await rawRgba(originalPng, width, height);
  const after = await rawRgba(generatedPng, width, height);
  const shift = toneShift(before, after, pixel => mask[pixel] === 0);
  const result = Buffer.from(before);
  let outside = 0;
  let changed = 0;
  for (let pixel = 0; pixel < width * height; pixel += 1) {
    const at = pixel * 4;
    const weight = mask[pixel] / 255;
    if (weight === 0) {
      outside += 1;
      const diff = (Math.abs(before[at] - after[at]) + Math.abs(before[at + 1] - after[at + 1]) + Math.abs(before[at + 2] - after[at + 2])) / 3;
      if (diff > 25) changed += 1;
      continue;
    }
    for (let c = 0; c < 3; c += 1) result[at + c] = clampByte(before[at + c] * (1 - weight) + (after[at + c] + shift[c]) * weight);
    result[at + 3] = clampByte(before[at + 3] * (1 - weight) + after[at + 3] * weight);
  }
  return {
    png: await sharp(result, { raw: { width, height, channels: 4 } }).png().toBuffer(),
    outsidePct: Number((100 * outside / (width * height)).toFixed(1)),
    changedPct: outside ? Number((100 * changed / outside).toFixed(1)) : 0
  };
}

const RATIOS = { '1:1': 1, '16:9': 16 / 9, '9:16': 9 / 16, '4:5': 4 / 5, '3:2': 3 / 2 };
const GROW = 0.25;

/** New canvas size and where the picture sits. Only grows: nothing is cropped or scaled. */
function outpaintLayout(width, height, target) {
  let w = width;
  let h = height;
  if (RATIOS[target]) {
    const ratio = RATIOS[target];
    if (Math.abs(width / height / ratio - 1) < 0.03) throw httpError(400, `Ảnh đã ở tỉ lệ ${target}, không cần mở rộng.`);
    if (width / height < ratio) w = Math.round(height * ratio); else h = Math.round(width / ratio);
    if (w > width * 2.2 || h > height * 2.2) throw httpError(400, `Tỉ lệ ${target} cần vẽ thêm quá nhiều so với ảnh này. Hãy chọn tỉ lệ gần hơn.`);
  } else if (['all', 'horizontal', 'vertical'].includes(target)) {
    if (target !== 'vertical') w = Math.round(width * (1 + 2 * GROW));
    if (target !== 'horizontal') h = Math.round(height * (1 + 2 * GROW));
  } else throw httpError(400, 'Hướng mở rộng không hợp lệ.');
  const left = Math.floor((w - width) / 2);
  const top = Math.floor((h - height) / 2);
  return { width: w, height: h, left, top, right: w - width - left, bottom: h - height - top };
}

/** The model is asked for slightly more than needed, so straightening its result never leaves empty edges. */
function withOverscan(layout) {
  const x = Math.round(layout.width * 0.06);
  const y = Math.round(layout.height * 0.06);
  const pad = (side, extra) => (side > 0 ? side + extra : 0);
  const sides = { left: pad(layout.left, x), right: pad(layout.right, x), top: pad(layout.top, y), bottom: pad(layout.bottom, y) };
  return { ...sides, width: layout.width - layout.left - layout.right + sides.left + sides.right, height: layout.height - layout.top - layout.bottom + sides.top + sides.bottom };
}

/** Canvas sent to the model: the picture in place, its edge colours smeared and blurred over the area to paint. */
async function outpaintCanvas(png, layout) {
  const { width, height } = await sharp(png).metadata();
  // Repeated edge pixels carry colour but no shapes: a mirrored copy made the model draw a second chair.
  const extended = await sharp(png).flatten({ background: '#ffffff' })
    .extend({ top: layout.top, bottom: layout.bottom, left: layout.left, right: layout.right, extendWith: 'copy' }).png().toBuffer();
  return sharp(extended).blur(Math.max(8, Math.min(width, height) * 0.04))
    .composite([{ input: png, left: layout.left, top: layout.top }]).png().toBuffer();
}
/** Pins the picture to its place: without it Klein zooms in when all four sides grow. */
const outpaintKeep = (layout, width, height) => ({
  id: 'photo', description: 'the original sharp picture',
  box: [layout.top / layout.height, layout.left / layout.width, (layout.top + height) / layout.height, (layout.left + width) / layout.width].map(value => Math.round(value * 1000))
});

/**
 * Klein often zooms or shifts the picture by a few percent. Find the scale and offset (per axis) that map the
 * original onto its place in the result, coarse to fine on small greyscale copies.
 */
async function findDrift(originalPng, generatedPng, layout, width, height) {
  const unit = Math.max(layout.width, layout.height) / 384;
  const gw = Math.round(layout.width / unit);
  const gh = Math.round(layout.height / unit);
  const ow = Math.round(width / unit);
  const oh = Math.round(height / unit);
  const grey = (buffer, w, h) => sharp(buffer).flatten({ background: '#ffffff' }).greyscale().resize(w, h, { fit: 'fill' }).blur(1).raw().toBuffer();
  const [a, b] = await Promise.all([grey(originalPng, ow, oh), grey(generatedPng, gw, gh)]);
  const score = (sx, sy, dx, dy, step) => {
    let sum = 0;
    let bias = 0;
    let n = 0;
    for (let y = step >> 1; y < oh; y += step) {
      const gy = Math.round((y - oh / 2) * sy + oh / 2 + layout.top / unit + dy);
      if (gy < 0 || gy >= gh) continue;
      for (let x = step >> 1; x < ow; x += step) {
        const gx = Math.round((x - ow / 2) * sx + ow / 2 + layout.left / unit + dx);
        if (gx < 0 || gx >= gw) continue;
        const diff = a[y * ow + x] - b[gy * gw + gx];
        sum += Math.abs(diff);
        bias += diff;
        n += 1;
      }
    }
    return n ? sum / n + Math.abs(bias / n) * 0.1 : Infinity;
  };
  let best = { sx: 1, sy: 1, dx: 0, dy: 0 };
  best.score = score(1, 1, 0, 0, 3);
  for (let s = 0.9; s <= 1.301; s += 0.02) for (let dy = -36; dy <= 36; dy += 3) for (let dx = -36; dx <= 36; dx += 3) {
    const value = score(s, s, dx, dy, 7);
    if (value < best.score) best = { sx: s, sy: s, dx, dy, score: value };
  }
  best.score = score(best.sx, best.sy, best.dx, best.dy, 3);
  for (const [ds, dd] of [[0.01, 1], [0.005, 1], [0.0025, 0.5]]) {
    for (let improved = true, round = 0; improved && round < 20; round += 1) {
      improved = false;
      for (const move of [{ sx: ds }, { sx: -ds }, { sy: ds }, { sy: -ds }, { dx: dd }, { dx: -dd }, { dy: dd }, { dy: -dd }, { sx: ds, sy: ds }, { sx: -ds, sy: -ds }]) {
        const next = { sx: best.sx + (move.sx || 0), sy: best.sy + (move.sy || 0), dx: best.dx + (move.dx || 0), dy: best.dy + (move.dy || 0) };
        next.score = score(next.sx, next.sy, next.dx, next.dy, 2);
        if (next.score < best.score - 0.01) { best = next; improved = true; }
      }
    }
  }
  return { sx: best.sx, sy: best.sy, dx: best.dx * unit, dy: best.dy * unit, error: Number(best.score.toFixed(1)) };
}

/**
 * Two ways the model fails without moving the picture: it leaves the blurred filler in place, or it paints the new
 * area as a separate panel. grey: the finished picture.
 * seam: largest share of pixels along one line just outside an old edge that jump together (0-1). A straight object
 * such as a door frame also scores high, so a high value only means "worth a closer look" (check.cjs then asks Gemini).
 * detail: fine detail of the new area compared with the neighbouring strip of the picture (1 = the same).
 */
function inspectNewArea(grey, layout, width, height) {
  const W = layout.width;
  const H = layout.height;
  const reach = Math.round(Math.min(width, height) * 0.09);
  const fade = Math.max(4, Math.round(Math.min(width, height) * 0.03));
  const edges = [['top', layout.top], ['bottom', layout.top + height], ['left', layout.left], ['right', layout.left + width]].filter(([side]) => layout[side] > 0);
  let seam = 0;
  let detail = Infinity;
  for (const [side, edge] of edges) {
    const across = side === 'top' || side === 'bottom';
    const length = across ? W : H;
    const limit = across ? H : W;
    const value = (line, along) => grey[across ? line * W + along : along * W + line];
    const outward = side === 'top' || side === 'left' ? [edge - reach, edge + fade] : [edge - fade, edge + reach];
    for (let line = Math.max(3, outward[0]); line < Math.min(limit - 3, outward[1]); line += 1) {
      let up = 0;
      for (let along = 0; along < length; along += 2) {
        const jump = Math.abs(value(line + 2, along) - value(line - 2, along));
        const usual = Math.max(Math.abs(value(line - 2, along) - value(line - 3, along)), Math.abs(value(line + 3, along) - value(line + 2, along)));
        if (jump > 14 && jump > usual * 3) up += 1;
      }
      seam = Math.max(seam, up / (length / 2));
    }
    const energy = (from, to) => {
      let sum = 0;
      let n = 0;
      for (let line = Math.max(1, from); line < Math.min(limit - 1, to); line += 2) for (let along = 1; along < length - 1; along += 2) {
        const v = value(line, along);
        sum += Math.abs(4 * v - value(line - 1, along) - value(line + 1, along) - value(line, along - 1) - value(line, along + 1));
        n += 1;
      }
      return n ? sum / n : 0;
    };
    const span = Math.min(Math.round(layout[side] * 0.8), Math.round((across ? height : width) / 3));
    const before = side === 'top' || side === 'left';
    const fresh = before ? energy(edge - span, edge - 4) : energy(edge + 4, edge + span);
    const own = before ? energy(edge + 4, edge + span) : energy(edge - span, edge - 4);
    detail = Math.min(detail, (fresh + 0.5) / (own + 0.5));
  }
  return { seam: Number(seam.toFixed(2)), detail: Number(detail.toFixed(2)) };
}

/** A thin strip the model did not cover is mirrored; repeating the last pixel would leave streaks. */
const inside = (value, size) => Math.min(size - 1.001, Math.max(0, value < 0 ? -value : value > size - 1.001 ? 2 * (size - 1.001) - value : value));

/**
 * Straighten the result, crop the overscan and paste the original picture back at full size,
 * fading only at the sides that were extended. wide: the layout the model painted.
 */
async function finishOutpaint(originalPng, generatedPng, wide, layout) {
  const { width, height } = await sharp(originalPng).metadata();
  const drift = await findDrift(originalPng, generatedPng, wide, width, height);
  const painted = await sharp(generatedPng).resize(wide.width, wide.height, { fit: 'fill' }).removeAlpha().raw().toBuffer();
  const before = await rawRgba(originalPng, width, height);
  const result = Buffer.alloc(layout.width * layout.height * 4, 255);
  for (let y = 0; y < layout.height; y += 1) {
    const sy = inside((y - layout.top - height / 2) * drift.sy + height / 2 + wide.top + drift.dy, wide.height);
    const y0 = Math.floor(sy);
    const fy = sy - y0;
    for (let x = 0; x < layout.width; x += 1) {
      const sx = inside((x - layout.left - width / 2) * drift.sx + width / 2 + wide.left + drift.dx, wide.width);
      const x0 = Math.floor(sx);
      const fx = sx - x0;
      const i = (y0 * wide.width + x0) * 3;
      const j = i + wide.width * 3;
      const to = (y * layout.width + x) * 4;
      for (let c = 0; c < 3; c += 1) {
        result[to + c] = (painted[i + c] * (1 - fx) + painted[i + 3 + c] * fx) * (1 - fy) + (painted[j + c] * (1 - fx) + painted[j + 3 + c] * fx) * fy;
      }
    }
  }
  const at = (x, y) => ((y + layout.top) * layout.width + x + layout.left) * 4;
  const centre = Buffer.alloc(before.length);
  for (let y = 0; y < height; y += 1) result.copy(centre, y * width * 4, at(0, y), at(0, y) + width * 4);
  // Light and colour often differ slightly along the old edge. Measure that difference just inside the edge
  // (smoothed, so only tone is corrected) and let it fade out over the new area; otherwise a faint line shows.
  const tone = Buffer.alloc(width * height * 3);
  for (let p = 0; p < width * height; p += 1) for (let c = 0; c < 3; c += 1) tone[p * 3 + c] = clampByte(128 + Math.max(-60, Math.min(60, before[p * 4 + c] - centre[p * 4 + c])));
  const short = Math.min(width, height);
  const smooth = await sharp(tone, { raw: { width, height, channels: 3 } }).median(5).blur(Math.max(2, short * 0.025)).raw().toBuffer();
  for (let y = 0; y < layout.height; y += 1) for (let x = 0; x < layout.width; x += 1) {
    const ix = Math.max(0, Math.min(width - 1, x - layout.left));
    const iy = Math.max(0, Math.min(height - 1, y - layout.top));
    const keep = Math.exp(-Math.hypot(x - layout.left - ix, y - layout.top - iy) / (short * 0.2));
    const to = (y * layout.width + x) * 4;
    for (let c = 0; c < 3; c += 1) result[to + c] = clampByte(result[to + c] + (smooth[(iy * width + ix) * 3 + c] - 128) * keep);
  }
  const fade = Math.max(4, Math.round(Math.min(width, height) * 0.03));
  const ramp = (distance, extended) => (extended ? Math.min(1, (distance + 1) / fade) : 1);
  for (let y = 0; y < height; y += 1) {
    const vertical = Math.min(ramp(y, layout.top), ramp(height - 1 - y, layout.bottom));
    for (let x = 0; x < width; x += 1) {
      const from = (y * width + x) * 4;
      const to = at(x, y);
      const weight = Math.min(vertical, ramp(x, layout.left), ramp(width - 1 - x, layout.right)) * (before[from + 3] / 255);
      for (let c = 0; c < 3; c += 1) result[to + c] = clampByte(before[from + c] * weight + result[to + c] * (1 - weight));
    }
  }
  const png = await sharp(result, { raw: { width: layout.width, height: layout.height, channels: 4 } }).removeAlpha().png().toBuffer();
  const look = inspectNewArea(await sharp(png).greyscale().raw().toBuffer(), layout, width, height);
  // Share of the picture the model did not cover, in both directions: a zoom also pushes out the sides that did not grow.
  const uncovered = (size, origin, full, scale, offset, wideOrigin, wideFull) => Math.max(0,
    (origin + size / 2) * scale - size / 2 - wideOrigin - offset,
    (full - origin - size / 2) * scale + size / 2 + wideOrigin + offset - wideFull) / wideFull;
  const missing = Math.max(uncovered(width, layout.left, layout.width, drift.sx, drift.dx, wide.left, wide.width),
    uncovered(height, layout.top, layout.height, drift.sy, drift.dy, wide.top, wide.height));
  return { png, drift, ...look, usable: missing < 0.03 && drift.error < 25, filled: look.detail >= 0.15, suspicious: look.seam > 0.35 };
}

const SIDES = { top: 'Across the top', bottom: 'Across the bottom', left: 'On the left side', right: 'On the right side' };
const grownSides = layout => Object.keys(SIDES).filter(side => layout[side] > 0);

/** Asks what lies beyond each edge: told only to "continue the scene", Klein often repeats the subject or leaves a blur. */
const describePrompt = layout => `This photo will be extended beyond its edges. Reply with JSON only: {"scene":"one short sentence naming the main subject and setting","style":"light, colours and look in a few words",${grownSides(layout)
  .map(side => `"${side}":"what naturally continues just beyond the ${side} edge: plain background only (sky, wall, floor, water, ground, street...), never the main subject, max 15 words"`).join(',')}}`;

const phrase = (value, fallback) => (typeof value === 'string' && value.trim() ? value.replace(/\s+/g, ' ').trim().replace(/[.\s]+$/, '').slice(0, 160) : fallback);
/** about: the parsed answer, or null when Gemini is unavailable. */
function outpaintPrompt(layout, about) {
  const known = about && typeof about === 'object' ? about : {};
  const beyond = grownSides(layout).map(side => `${SIDES[side]}: ${phrase(known[side], 'the same background simply carries on')}.`).join(' ');
  return `${phrase(known.scene, 'The scene of the reference photo')}. ${phrase(known.style, 'Same light, colours and style')}. One continuous photo taken from further back, filling the whole frame edge to edge. ${beyond} `
    + 'The middle matches the reference picture exactly, same place and size, and flows into the rest without any edge. The smeared colour bands of the reference are gone, replaced by sharp real detail. '
    + 'No borders, panels, seams or frames; the main subject appears only once.';
}

module.exports = { inspectNewArea, keepOutsideRegions, outpaintLayout, withOverscan, outpaintCanvas, outpaintKeep, finishOutpaint, describePrompt, outpaintPrompt, OUTPAINT_TARGETS: ['all', 'horizontal', 'vertical', ...Object.keys(RATIOS)] };
