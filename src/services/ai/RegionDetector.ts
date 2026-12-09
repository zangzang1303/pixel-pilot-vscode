import { FluxBox, FLUX_MAX_REGIONS } from '../../shared/tool-contracts';
import { GeminiFetch, geminiText, postGemini } from './geminiConfig';

/**
 * Gemini object detection → FLUX.3 Klein regions. Gemini returns `box_2d` as
 * [ymin, xmin, ymax, xmax] on a 0–1000 grid, which is exactly Klein's
 * [top, left, bottom, right] format, so boxes pass through without rescaling.
 */
export interface DetectedRegion {
  label: string;
  box: FluxBox;
}

export function buildDetectionPrompt(query: string): string {
  return [
    `Find every object in the image that matches: "${query}".`,
    `Return at most ${FLUX_MAX_REGIONS} objects as a JSON array, best match first.`,
    'Each item: {"box_2d": [ymin, xmin, ymax, xmax], "label": "..."}.',
    // The label becomes the region description in the English Klein prompt, so translate it.
    'The label is a short English noun phrase describing what you see, e.g. "brass floor lamp with white shade", even when the request is in another language.',
    'Coordinates are integers normalized to 0-1000.',
    // Live eval: asked for a vase that was not there, the model boxed the cup instead. A wrong box
    // leads to editing the wrong object, so an empty answer is preferred over a guess.
    'Be strict: include an object only if it really is the requested kind of object and satisfies any position given.',
    'Never substitute a different kind of object (a cup is not a vase). If nothing matches, return [].'
  ].join(' ');
}

const clampCoord = (value: unknown): number => Math.min(1000, Math.max(0, Math.round(Number(value))));

/** Parse Gemini's reply (raw JSON, or JSON inside a ```json fence) into valid, de-duplicated regions. */
export function parseDetectedRegions(text: string, fallbackLabel = 'object'): DetectedRegion[] {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const body = (fenced ? fenced[1] : text).trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    const start = body.indexOf('[');
    const end = body.lastIndexOf(']');
    if (start < 0 || end <= start) return [];
    try { parsed = JSON.parse(body.slice(start, end + 1)); } catch { return []; }
  }
  const items = Array.isArray(parsed) ? parsed : (parsed && typeof parsed === 'object' ? [parsed] : []);
  const regions: DetectedRegion[] = [];
  for (const item of items) {
    const raw = (item as any)?.box_2d ?? (item as any)?.box;
    if (!Array.isArray(raw) || raw.length !== 4 || raw.some(v => !Number.isFinite(Number(v)))) continue;
    const [top, left, bottom, right] = raw.map(clampCoord);
    // Klein needs top < bottom and left < right; ignore slivers under 1% of a side.
    if (bottom - top < 10 || right - left < 10) continue;
    const box: FluxBox = [top, left, bottom, right];
    if (regions.some(region => region.box.every((v, i) => Math.abs(v - box[i]) <= 5))) continue;
    const label = typeof (item as any).label === 'string' && (item as any).label.trim()
      ? (item as any).label.trim().slice(0, 120) : fallbackLabel;
    regions.push({ label, box });
    if (regions.length >= FLUX_MAX_REGIONS) break;
  }
  return regions;
}

/** True when the text is plain ASCII, i.e. most likely already English. */
export const looksEnglish = (text: string): boolean => /^[\x20-\x7E]*$/.test(text);

/**
 * Rewrite an edit request (often Vietnamese) as one short English instruction for the Klein
 * prompt. Text only, no image. Falls back to the original wording on any failure so an edit
 * never fails just because translation did.
 */
export async function toEnglishInstruction(
  apiKey: string,
  text: string,
  options: { signal?: AbortSignal; fetcher?: GeminiFetch; kind?: 'instruction' | 'object' } = {}
): Promise<{ instruction: string; translated: boolean }> {
  const clean = text.trim().slice(0, 500);
  if (!clean || looksEnglish(clean) || !apiKey) return { instruction: clean, translated: false };
  try {
    const { json } = await postGemini(apiKey, {
      contents: [{ parts: [{ text: (options.kind === 'object'
        ? 'Translate this description of an object in a photo into a short English noun phrase. Reply with the phrase only, no quotes.\n\nObject: '
        : 'Rewrite this image-editing request as one short English instruction for an image model. '
          + 'Keep colours, materials and object names exact. Reply with the instruction only, no quotes.\n\nRequest: ') + clean }] }],
      generationConfig: { temperature: 0, maxOutputTokens: 120 }
    }, { label: 'Gemini translate', timeoutMs: 15_000, signal: options.signal, fetcher: options.fetcher });
    const english = geminiText(json).trim().replace(/^["'`]+|["'`]+$/g, '').split('\n')[0].trim();
    return english && english.length <= 500 ? { instruction: english, translated: true } : { instruction: clean, translated: false };
  } catch {
    return { instruction: clean, translated: false };
  }
}

export async function detectRegions(
  apiKey: string,
  imageBuffer: Buffer,
  mimeType: string,
  query: string,
  options: { signal?: AbortSignal; fetcher?: GeminiFetch } = {}
): Promise<{ regions: DetectedRegion[]; model: string; latencyMs: number }> {
  const cleanQuery = query.trim().slice(0, 200);
  if (!cleanQuery) throw new Error('Hãy nhập đối tượng cần tìm.');
  const started = Date.now();
  const { json, model } = await postGemini(apiKey, {
    contents: [{ parts: [
      { text: buildDetectionPrompt(cleanQuery) },
      { inlineData: { mimeType: mimeType || 'image/png', data: imageBuffer.toString('base64') } }
    ] }],
    generationConfig: { responseMimeType: 'application/json', temperature: 0 }
  }, { label: 'Gemini region detection', timeoutMs: 45_000, signal: options.signal, fetcher: options.fetcher });
  return { regions: parseDetectedRegions(geminiText(json), cleanQuery), model, latencyMs: Date.now() - started };
}
