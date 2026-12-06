/**
 * Standard typed contracts for the prioritized image tools (Section 10 of COPILOT_DEVELOPMENT_PLAN.md).
 * Kept dependency-free so both Extension Host and Webview can consume these contracts.
 */

export type PriorityToolName =
  | 'image.analyze'
  | 'image.remove_background'
  | 'image.recolor'
  | 'image.inpaint'
  | 'image.generate'
  | 'image.flux_box_edit';

export const RECOLOR_COLORS = ['cyan', 'blue', 'red', 'green', 'purple', 'pink', 'yellow', 'orange', 'black', 'white', 'brown', 'gray'] as const;

export interface ImageAnalyzeInput {
  imageId: string;
  includeCaption?: boolean;
}

export interface ImageMeasurements {
  width: number;
  height: number;
  meanLight: number;
  darkPercent: number;
  brightPercent: number;
  contrast: number;
}

export interface ImageAnalyzeOutput {
  imageId: string;
  measurements: ImageMeasurements;
  limitations: string[];
  suggestions: Array<{ label: string; reason: string }>;
}

export interface ImageRemoveBackgroundInput {
  imageId: string;
  quality?: 'model' | 'basic';
  preserveDetails?: boolean;
}

export interface ImageRemoveBackgroundOutput {
  artifactId: string;
  previewArtifactId?: string;
  alphaFraction?: number;
}

export interface ImageRecolorInput {
  imageId: string;
  target: 'hair' | 'clothes' | 'background';
  color: string;
}

export interface ImageRecolorOutput {
  artifactId: string;
  previewArtifactId?: string;
  selectionMaskId?: string;
}

export interface ImageInpaintInput {
  imageId: string;
  maskId?: string;
  prompt: string;
  seed?: number;
}

export interface ImageInpaintOutput {
  artifactId: string;
  previewArtifactId?: string;
  maskId?: string;
}

/** [top,left,bottom,right] integer coordinates in the provider's 0–1000 scale. */
export type FluxBox = [number, number, number, number];

/**
 * How FLUX.3 Klein treats one region of the reference image:
 * - edit: change the element in place (sourceBox == targetBox)
 * - move: move or resize the element (sourceBox -> targetBox)
 * - remove: delete the element and fill the background (targetBox = null)
 */
export type FluxRegionMode = 'edit' | 'move' | 'remove';

export interface FluxRegion {
  id: string;
  description: string;
  mode: FluxRegionMode;
  sourceBox: FluxBox;
  /** Required for move; ignored for edit (equals sourceBox) and remove (null). */
  targetBox?: FluxBox;
}

export const FLUX_MAX_REGIONS = 5;

export interface ImageFluxBoxEditInput {
  imageId: string;
  regions: FluxRegion[];
  /** Overall change request. Required when any region uses mode "edit". */
  instruction: string;
}

export interface ImageFluxBoxEditOutput {
  artifactId: string;
  provider: 'runware';
  model: string;
  latencyMs: number;
  costUsd?: number;
  costStatus: 'actual' | 'unknown';
}

export interface ImageGenerateInput {
  prompt: string;
  width?: number;
  height?: number;
  seed?: number;
  negativePrompt?: string;
}

export interface ImageGenerateOutput {
  artifactId: string;
  previewArtifactId?: string;
  seed?: number;
}

export type PriorityToolInputs = {
  'image.analyze': ImageAnalyzeInput;
  'image.remove_background': ImageRemoveBackgroundInput;
  'image.recolor': ImageRecolorInput;
  'image.inpaint': ImageInpaintInput;
  'image.generate': ImageGenerateInput;
  'image.flux_box_edit': ImageFluxBoxEditInput;
};

export type PriorityToolOutputs = {
  'image.analyze': ImageAnalyzeOutput;
  'image.remove_background': ImageRemoveBackgroundOutput;
  'image.recolor': ImageRecolorOutput;
  'image.inpaint': ImageInpaintOutput;
  'image.generate': ImageGenerateOutput;
  'image.flux_box_edit': ImageFluxBoxEditOutput;
};

const FLUX_REGION_MODES: readonly FluxRegionMode[] = ['edit', 'move', 'remove'];
const FLUX_REGION_ID = /^[a-z0-9_]{1,32}$/;

export function validateFluxBox(raw: unknown, label = 'FLUX box'): FluxBox {
  if (!Array.isArray(raw) || raw.length !== 4 || !raw.every(value => Number.isInteger(value))) {
    throw new Error(`${label} must contain four integer coordinates [top, left, bottom, right] on the 0–1000 scale.`);
  }
  const [top, left, bottom, right] = raw as number[];
  if (top < 0 || left < 0 || bottom > 1000 || right > 1000 || bottom <= top || right <= left) {
    throw new Error(`${label} must be a non-empty [top, left, bottom, right] box inside [0,1000].`);
  }
  return [top, left, bottom, right];
}

/** Validate a list of FLUX.3 Klein regions; ids must be unique because prompts reference them as <id>. */
export function validateFluxRegions(raw: unknown): FluxRegion[] {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > FLUX_MAX_REGIONS) {
    throw new Error(`FLUX box edit requires between 1 and ${FLUX_MAX_REGIONS} regions.`);
  }
  const seen = new Set<string>();
  return raw.map((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error(`FLUX region ${index + 1} must be an object.`);
    const region = item as Record<string, unknown>;
    const id = typeof region.id === 'string' ? region.id.trim() : '';
    if (!FLUX_REGION_ID.test(id)) throw new Error(`FLUX region ${index + 1} id must match [a-z0-9_] (1–32 characters).`);
    if (seen.has(id)) throw new Error(`FLUX region id "${id}" is used more than once.`);
    seen.add(id);
    const mode = (region.mode ?? 'edit') as FluxRegionMode;
    if (!FLUX_REGION_MODES.includes(mode)) throw new Error(`FLUX region "${id}" mode must be edit, move or remove.`);
    if (typeof region.description !== 'string' || !region.description.trim()) {
      throw new Error(`FLUX region "${id}" requires a description of the object.`);
    }
    const sourceBox = validateFluxBox(region.sourceBox, `FLUX region "${id}" sourceBox`);
    const result: FluxRegion = { id, description: region.description.trim(), mode, sourceBox };
    if (mode === 'move') {
      const targetBox = validateFluxBox(region.targetBox, `FLUX region "${id}" targetBox`);
      if (targetBox.every((value, i) => value === sourceBox[i])) {
        throw new Error(`FLUX region "${id}" uses move but the target box equals the source box.`);
      }
      result.targetBox = targetBox;
    }
    return result;
  });
}

/** Normalize a FLUX instruction against its regions: edit regions need an instruction to know what to change. */
export function validateFluxInstruction(regions: FluxRegion[], raw: unknown): string {
  const instruction = typeof raw === 'string' ? raw.trim() : '';
  if (!instruction && regions.some(region => region.mode === 'edit')) {
    throw new Error('FLUX box edit requires an edit instruction for regions in edit mode.');
  }
  return instruction;
}

/**
 * Accepts { imageId, regions, instruction } or the legacy single-box form
 * { imageId, box, description, instruction }, which maps to one edit region.
 */
export function validateFluxBoxEditInput(raw: unknown): ImageFluxBoxEditInput {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('FLUX box edit input must be an object.');
  const input = raw as Record<string, unknown>;
  if (typeof input.imageId !== 'string' || !input.imageId.trim()) throw new Error('FLUX box edit requires imageId.');
  const regions = input.regions !== undefined
    ? validateFluxRegions(input.regions)
    : validateFluxRegions([{ id: 'selected_1', mode: 'edit', description: input.description, sourceBox: input.box }]);
  return { imageId: input.imageId, regions, instruction: validateFluxInstruction(regions, input.instruction) };
}

export function validatePriorityToolInput<K extends PriorityToolName>(tool: K, raw: unknown): PriorityToolInputs[K] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`Tool input for ${tool} must be an object.`);
  }
  const input = raw as Record<string, unknown>;

  switch (tool) {
    case 'image.analyze': {
      if (typeof input.imageId !== 'string' || !input.imageId.trim()) {
        throw new Error('image.analyze requires imageId.');
      }
      return {
        imageId: input.imageId,
        includeCaption: input.includeCaption === true
      } as PriorityToolInputs[K];
    }
    case 'image.remove_background': {
      if (typeof input.imageId !== 'string' || !input.imageId.trim()) {
        throw new Error('image.remove_background requires imageId.');
      }
      const quality = input.quality === 'basic' ? 'basic' : 'model';
      return {
        imageId: input.imageId,
        quality,
        preserveDetails: input.preserveDetails !== false
      } as PriorityToolInputs[K];
    }
    case 'image.recolor': {
      if (typeof input.imageId !== 'string' || !input.imageId.trim()) {
        throw new Error('image.recolor requires imageId.');
      }
      const validTargets = new Set(['hair', 'clothes', 'background']);
      if (typeof input.target !== 'string' || !validTargets.has(input.target)) {
        throw new Error('image.recolor requires target of "hair", "clothes", or "background".');
      }
      if (typeof input.color !== 'string' || !RECOLOR_COLORS.includes(input.color.trim().toLowerCase() as typeof RECOLOR_COLORS[number])) {
        throw new Error(`image.recolor requires a supported color: ${RECOLOR_COLORS.join(', ')}.`);
      }
      return {
        imageId: input.imageId,
        target: input.target as 'hair' | 'clothes' | 'background',
        color: input.color.trim().toLowerCase()
      } as PriorityToolInputs[K];
    }
    case 'image.inpaint': {
      if (typeof input.imageId !== 'string' || !input.imageId.trim()) {
        throw new Error('image.inpaint requires imageId.');
      }
      if (typeof input.prompt !== 'string' || !input.prompt.trim()) {
        throw new Error('image.inpaint requires non-empty prompt.');
      }
      return {
        imageId: input.imageId,
        maskId: typeof input.maskId === 'string' ? input.maskId : undefined,
        prompt: input.prompt.trim(),
        seed: Number.isInteger(input.seed) ? Number(input.seed) : undefined
      } as PriorityToolInputs[K];
    }
    case 'image.generate': {
      if (typeof input.prompt !== 'string' || !input.prompt.trim()) {
        throw new Error('image.generate requires non-empty prompt.');
      }
      return {
        prompt: input.prompt.trim(),
        width: Number.isInteger(input.width) ? Number(input.width) : 512,
        height: Number.isInteger(input.height) ? Number(input.height) : 512,
        seed: Number.isInteger(input.seed) ? Number(input.seed) : undefined,
        negativePrompt: typeof input.negativePrompt === 'string' ? input.negativePrompt : undefined
      } as PriorityToolInputs[K];
    }
    case 'image.flux_box_edit':
      return validateFluxBoxEditInput(input) as PriorityToolInputs[K];
    default:
      throw new Error(`Unsupported priority tool: ${String(tool)}`);
  }
}
