import {
  DialogAction, DialogRegion, DialogResult, DialogState, DialogStep, DialogTool, DIALOG_TOOLS, MAX_REGIONS, MAX_TEXT, MAX_TURNS,
  TRANSFER_STYLES
} from './types';

export function newDialogState(): DialogState {
  return { turns: [], regions: [] };
}

const clip = (value: unknown, max: number) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);

/**
 * Accept context from a host or browser without trusting it: unknown fields are dropped and
 * every string is clipped, so a forged state can only change wording, never which tools run.
 */
export function sanitizeRegions(input: unknown): DialogRegion[] {
  if (!Array.isArray(input)) return [];
  // Keep the number the user sees on the image (r1..r5); anything else gets the first free one.
  const used = new Set<string>();
  return input.slice(0, MAX_REGIONS).map((region: any) => {
    let id = /^r[1-5]$/.test(String(region?.id)) && !used.has(region.id) ? String(region.id) : '';
    for (let n = 1; !id; n++) if (!used.has(`r${n}`)) id = `r${n}`;
    used.add(id);
    return { id, label: clip(region?.label, 60), mode: ['edit', 'move', 'remove'].includes(region?.mode) ? region.mode : undefined };
  });
}

export function sanitizeImage(input: unknown): DialogState['image'] {
  const image = input as any;
  const width = Math.round(Number(image?.width));
  const height = Math.round(Number(image?.height));
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1 || width > 20000 || height > 20000) return undefined;
  const caption = clip(image?.caption, 300);
  return caption ? { width, height, caption } : { width, height };
}

/** Update the per-turn context the host knows best: the open image and the regions on it. */
export function withContext(state: DialogState, context: { image?: unknown; regions?: unknown }): DialogState {
  const next: DialogState = { ...state };
  if ('image' in context) {
    const image = sanitizeImage(context.image);
    const changed = !image || !state.image || image.width !== state.image.width || image.height !== state.image.height;
    next.image = image ? { ...image, caption: image.caption || (changed ? undefined : state.image?.caption) } : undefined;
  }
  if ('regions' in context) next.regions = sanitizeRegions(context.regions);
  return next;
}

export function setCaption(state: DialogState, caption: string): DialogState {
  return state.image ? { ...state, image: { ...state.image, caption: clip(caption, 300) } } : state;
}

export function forgetContext(state: DialogState): DialogState {
  return { turns: [], regions: state.regions, image: state.image };
}

export function pushTurn(state: DialogState, role: 'user' | 'assistant', text: string): DialogState {
  const turns = [...state.turns, { role, text: clip(text, MAX_TEXT) }].slice(-MAX_TURNS);
  return { ...state, turns };
}

// ---------- Labels shared by both hosts ----------
const STYLE_LABELS: Record<string, string> = {
  anime: 'Anime', '3d_pixar': '3D hoạt hình', pixel_art: 'Pixel art', cyberpunk: 'Cyberpunk', oil_painting: 'Sơn dầu', sketch: 'Phác thảo chì'
};
const TOOL_LABELS: Record<DialogTool, string> = {
  generate: 'Sinh ảnh mới',
  removeBackground: 'Tách nền',
  upscale: 'Phóng to',
  enhance: 'Tăng nét và tương phản',
  style: 'Đổi phong cách',
  replaceBackground: 'Thay nền',
  caption: 'Mô tả ảnh',
  vectorize: 'Chuyển sang SVG',
  recolor: 'Đổi màu'
};

const TARGET_LABELS: Record<string, string> = { hair: 'tóc', clothes: 'trang phục', background: 'nền' };

export function recolorTargetLabel(target: string | undefined): string {
  return TARGET_LABELS[target || ''] || target || '';
}

export function styleLabel(style: string | undefined): string {
  return STYLE_LABELS[style || ''] || style || '';
}

export function stepLabel(step: DialogStep): string {
  const base = TOOL_LABELS[step.tool];
  switch (step.tool) {
    case 'upscale': return `${base} ×${step.args.factor === 4 ? 4 : 2}`;
    case 'style': return `${base}: ${styleLabel(step.args.style)}`;
    case 'generate': return `${base}: "${step.args.prompt}"`;
    case 'replaceBackground': return `${base}: ${step.args.prompt}`;
    case 'recolor': return `${base} ${recolorTargetLabel(step.args.target)} sang ${step.args.color}`;
    case 'enhance': return step.args.strength === 'strong' ? `${base} (mạnh)` : step.args.strength === 'light' ? `${base} (nhẹ)` : base;
    default: return base;
  }
}

export function planSummary(steps: DialogStep[]): string {
  return steps.length === 1 ? stepLabel(steps[0]) : `Kế hoạch ${steps.length} bước: ${steps.map(stepLabel).join(' → ')}`;
}

export function objectEditSummary(request: { mode: string; object: string; instruction: string; regionIds?: string[] }): string {
  const target = request.regionIds?.length ? request.regionIds.map(id => `vùng ${id.slice(1)}`).join(', ') : request.object;
  if (request.mode === 'remove') return `Xoá ${target}`;
  if (request.mode === 'move') return `Di chuyển ${target}: ${request.instruction}`;
  return `Sửa ${target}: ${request.instruction}`;
}

export function resultSummary(result: DialogResult): string {
  switch (result.type) {
    case 'plan': return result.summary;
    case 'objectEdit': return result.summary;
    case 'clarify': return result.question;
    case 'chat': return result.text;
    case 'refuse': return result.text;
    case 'undo': return 'Hoàn tác thao tác vừa rồi.';
  }
}

/** Steps a host may run; anything else from a model or a forged request is dropped. */
export function sanitizeStep(input: any): DialogStep | undefined {
  if (!input || !DIALOG_TOOLS.includes(input.tool)) return undefined;
  const tool = input.tool as DialogTool;
  const args = input.args && typeof input.args === 'object' ? input.args : input;
  const step: DialogStep = { tool, args: {} };
  if (tool === 'generate' || tool === 'replaceBackground') {
    const prompt = clip(args.prompt, 300);
    if (!prompt) return undefined;
    step.args.prompt = prompt;
  }
  if (tool === 'upscale') step.args.factor = Number(args.factor) === 4 ? 4 : 2;
  if (tool === 'style') {
    if (!TRANSFER_STYLES.includes(args.style)) return undefined;
    step.args.style = args.style;
  }
  if (tool === 'enhance') step.args.strength = ['light', 'normal', 'strong'].includes(args.strength) ? args.strength : 'normal';
  if (tool === 'recolor') {
    const target = clip(args.target, 40);
    const color = clip(args.color, 40);
    if (!target || !color) return undefined;
    step.args.target = target;
    step.args.color = color;
  }
  return step;
}

export function actionFromResult(result: DialogResult): DialogAction | undefined {
  if (result.type === 'plan') return { kind: 'plan', steps: result.steps, summary: result.summary };
  if (result.type === 'objectEdit') return { kind: 'objectEdit', request: result.request, summary: result.summary };
  return undefined;
}
