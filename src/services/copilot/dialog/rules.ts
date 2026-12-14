import { RulePlanner } from '../../planner/RulePlanner';
import { parseObjectEditIntent } from '../ObjectEditIntent';
import { objectEditSummary, planSummary } from './state';
import { clean, findColor, findStyle, fold, GREETING, originalSlice, wordCount } from './text';
import { ClarifyOption, DialogResult, DialogState, DialogStep, ObjectEditRequest, PendingClarification } from './types';

export interface RuleOutcome {
  result: DialogResult;
  pending?: PendingClarification;
  /** False when the rules only guessed: the engine asks Gemini first if it can. */
  confident: boolean;
}

export const COLOR_OPTIONS: ClarifyOption[] = [
  { label: 'Đỏ', value: 'đỏ' }, { label: 'Xanh navy', value: 'xanh navy' }, { label: 'Đen', value: 'đen' }, { label: 'Trắng', value: 'trắng' }
];
export const STYLE_OPTIONS: ClarifyOption[] = [
  { label: 'Anime', value: 'anime' }, { label: '3D hoạt hình', value: '3D hoạt hình' }, { label: 'Sơn dầu', value: 'sơn dầu' }, { label: 'Phác thảo chì', value: 'phác thảo chì' }
];
export const BACKGROUND_OPTIONS: ClarifyOption[] = [
  { label: 'Bãi biển hoàng hôn', value: 'bãi biển lúc hoàng hôn' }, { label: 'Studio trắng', value: 'studio nền trắng, ánh sáng mềm' }, { label: 'Văn phòng hiện đại', value: 'văn phòng hiện đại sáng sủa' }
];
export const TASK_OPTIONS: ClarifyOption[] = [
  { label: 'Tăng nét & tương phản', value: 'tăng nét ảnh' }, { label: 'Phóng to 2x', value: 'phóng to 2x' },
  { label: 'Đổi phong cách', value: 'đổi phong cách' }, { label: 'Thay nền', value: 'thay nền' }
];

const RECOLOR_TARGETS: Array<[RegExp, string]> = [
  [/^(?:mai |bo |cai )?toc\b|^hair\b/, 'hair'],
  [/^(?:cai |chiec |bo )?(?:ao|quan ao|quan|vay|dam|trang phuc)\b|^(?:shirt|clothes|dress|outfit)\b/, 'clothes'],
  [/^(?:phong nen|phong|nen|background)\b/, 'background']
];

/** Hair, clothes and background use the dedicated recolor tool; any other object is a FLUX.3 edit. */
export function recolorResult(object: string, color: string): DialogResult {
  const folded = fold(object);
  const target = RECOLOR_TARGETS.find(([pattern]) => pattern.test(folded))?.[1];
  if (target) {
    const steps: DialogStep[] = [{ tool: 'recolor', args: { target, color } }];
    return { type: 'plan', steps, summary: planSummary(steps) };
  }
  const request: ObjectEditRequest = { mode: 'edit', object, instruction: `đổi ${object} sang màu ${color}` };
  return { type: 'objectEdit', request, summary: objectEditSummary(request) };
}

const ENHANCE = /\b(?:lam net|tang net|sac net|net hon|ro net|lam ro|lam sang|sang hon|tang sang|nang chat luong|tang chat luong|cai thien chat luong|khu mo|chong mo|enhance|sharpen|brighten|clarity)\b/;
const STYLE_VERB = /\b(?:phong cach|kieu|style|chuyen|doi|bien|lam|ve lai|thanh tranh)\b/;
const STYLE_ONLY = /^(?:hay\s+)?(?:doi|chuyen|thay|ap dung|them)?\s*(?:phong cach|style|kieu ve|hieu ung)(?:\s+(?:khac|moi|cho anh|anh))?\s*[.!]*$/;
const REPLACE_BG = /^(?:hay\s+)?(?:thay|doi|chuyen|lam|dat)\s+(?:phong\s+)?nen\s+(?:thanh|sang|bang|la|o|ra|thanh canh)\s+(.+?)\s*[.!]*$|^(?:please\s+)?(?:replace|change|swap)\s+(?:the\s+)?background\s+(?:with|to|for)\s+(.+?)\s*[.!]*$/;
const REPLACE_BG_ONLY = /^(?:hay\s+)?(?:thay|doi)\s+(?:phong\s+)?nen(?:\s+(?:moi|khac|di|cho anh))*\s*[.!]*$|^(?:replace|change) (?:the )?background\s*[.!]*$/;
const VECTORIZE = /\b(?:svg|vector|vecto|vectorize)\b/;
const CAPTION = /\b(?:mo ta (?:anh|buc anh|hinh)|anh nay co gi|trong anh co gi|describe (?:the |this )?(?:image|photo|picture)|caption)\b/;
const GENERATE = /^(?:hay\s+|giup (?:minh|toi|em)\s+|please\s+)?(?:tao|ve|sinh|generate|create|draw|make)\s+(?:cho (?:minh|toi|em)\s+)?(?:mot\s+|an?\s+)?(?:buc\s+|tam\s+)?(?:anh|hinh|image|picture|photo)(?:\s+(?:ve|cua|of|about))?\s*(.*?)\s*[.!]*$/;
const VAGUE = /^(?:hay\s+)?(?:lam dep|dep hon|lam (?:cho )?anh dep hon|cai thien(?: anh)?|chinh anh|chinh sua anh|sua anh|chinh(?: sua)? giup|edit (?:this |the )?(?:image|photo)|make it (?:look )?better|improve(?: it| this)?)(?:\s+(?:anh|buc anh|cho anh|hinh|anh nay|hinh nay))?(?:\s+(?:di|nhe|giup (?:minh|toi|em)|di ban))*\s*[.!]*$/;
const RECOLOR_VERB = /^(?:hay\s+)?(?:doi mau|thay mau|nhuom|to mau|son|recolou?r|change (?:the )?colou?r(?: of)?)\s*(.*?)\s*[.!]*$/;
/** Whole-image properties the object parser may read as an object ("đổi phong cách sang sơn dầu"). */
const NOT_AN_OBJECT = /^(?:phong cach|style|kieu(?: ve)?|hieu ung|bo loc|filter|do net|do sang|chat luong|kich thuoc|size|svg|vector)\b/;
const SPLIT = /\s*(?:,\s*)?\s+(?:rồi|roi|sau đó|sau do|xong rồi|then|and then)\s+/iu;

function clarify(question: string, options: ClarifyOption[], pending: PendingClarification['draft'], missing: PendingClarification['missing']): RuleOutcome {
  return {
    result: { type: 'clarify', question, options, allowFree: true },
    pending: { draft: pending, missing, question, options },
    confident: true
  };
}

/** One step of a sequence. 'unknown' means the rules could not read it. */
type StepParse = { step: DialogStep } | { outcome: RuleOutcome } | 'unknown';

function parseStep(piece: string, hasImage: boolean): StepParse {
  const folded = fold(piece);
  if (VAGUE.test(folded)) return { outcome: clarify('Bạn muốn cải thiện ảnh theo hướng nào?', TASK_OPTIONS, { kind: 'task' }, 'task') };
  const generate = GENERATE.exec(folded);
  if (generate && !/\b(?:net|sang|ro)\b/.test(folded)) {
    const prompt = generate[1] ? originalSlice(piece, generate[1]) : '';
    if (wordCount(prompt) < 2) return { outcome: clarify('Bạn muốn sinh ảnh gì? Mô tả chủ thể, bối cảnh, phong cách.', [
      { label: 'Phi hành gia mèo', value: 'chú mèo phi hành gia trên mặt trăng' },
      { label: 'Phòng khách tối giản', value: 'phòng khách tối giản ánh sáng tự nhiên' },
      { label: 'Logo cà phê', value: 'logo quán cà phê phong cách tối giản' }
    ], { kind: 'prompt', tool: 'generate' }, 'prompt') };
    return { step: { tool: 'generate', args: { prompt } } };
  }
  const background = REPLACE_BG.exec(folded);
  if (background) {
    const prompt = originalSlice(piece, (background[1] || background[2]).trim());
    if (!/^(?:mau\s|trong suot|transparent)/.test(fold(prompt))) return { step: { tool: 'replaceBackground', args: { prompt } } };
  }
  if (REPLACE_BG_ONLY.test(folded)) return { outcome: clarify('Bạn muốn thay nền thành cảnh gì?', BACKGROUND_OPTIONS, { kind: 'prompt', tool: 'replaceBackground' }, 'prompt') };
  if (STYLE_ONLY.test(folded)) return { outcome: clarify('Bạn muốn phong cách nào?', STYLE_OPTIONS, { kind: 'style' }, 'style') };
  const style = findStyle(piece);
  if (style && STYLE_VERB.test(folded) && !GENERATE.test(folded)) return { step: { tool: 'style', args: { style } } };
  if (VECTORIZE.test(folded)) return { step: { tool: 'vectorize', args: {} } };
  if (CAPTION.test(folded)) return { step: { tool: 'caption', args: {} } };
  if (ENHANCE.test(folded) && !/\b(?:phong to|upscale|[24] ?x|x ?[24])\b/.test(folded)) {
    const strength = /\b(?:manh|nhieu|that net|strong)\b/.test(folded) ? 'strong' : /\b(?:nhe|chut|it|light|slightly)\b/.test(folded) ? 'light' : 'normal';
    return { step: { tool: 'enhance', args: { strength } } };
  }
  const recolor = RECOLOR_VERB.exec(folded);
  if (recolor) {
    const rest = recolor[1] || '';
    const color = findColor(piece);
    const objectPart = rest.split(/\s+(?:sang|thanh|thanh mau|sang mau|mau|to|into)\s+/)[0].replace(/^(?:cho|cua)\s+/, '').trim();
    const object = objectPart && !findColor(objectPart) ? originalSlice(piece, objectPart) : '';
    if (object && color) return { outcome: { result: recolorResult(object, color), confident: true } };
    if (!object) return { outcome: clarify(color ? `Bạn muốn đổi màu đối tượng nào sang ${color}?` : 'Bạn muốn đổi màu đối tượng nào?', [
      { label: 'Tóc', value: 'tóc' }, { label: 'Áo', value: 'áo' }, { label: 'Nền', value: 'nền' }
    ], { kind: 'recolor', color }, 'object') };
    return { outcome: clarify(`Đổi ${object} sang màu gì?`, COLOR_OPTIONS, { kind: 'recolor', object }, 'color') };
  }

  const plan = RulePlanner.plan(piece, hasImage ? { currentImageId: 'image' } : {});
  if (plan.intent === 'analyze') return { step: { tool: 'caption', args: {} } };
  if (plan.intent !== 'edit' || plan.steps.length !== 1) return 'unknown';
  const step = plan.steps[0];
  switch (step.toolName) {
    case 'image.remove_background': return { step: { tool: 'removeBackground', args: {} } };
    case 'upscale_image': return { step: { tool: 'upscale', args: { factor: step.args.factor === 4 ? 4 : 2 } } };
    case 'image.generate': return { step: { tool: 'generate', args: { prompt: String(step.args.prompt) } } };
    case 'image.recolor': return { step: { tool: 'recolor', args: { target: String(step.args.target), color: String(step.args.color) } } };
    default: return 'unknown';
  }
}

/**
 * Rules first: fast, free and predictable. Returns null when the message is not a request the
 * rules understand, so the engine can ask Gemini or answer with a help card.
 */
export function ruleReply(text: string, state: DialogState, hasImage: boolean): RuleOutcome | null {
  const source = clean(text);
  const folded = fold(source);
  if (GREETING.test(folded)) return null;

  const plan = RulePlanner.plan(source, hasImage ? { currentImageId: 'image', maskId: state.regions.length ? 'regions' : undefined } : {});
  if (plan.intent === 'chat' && /giữ nguyên/.test(plan.summary)) {
    return { result: { type: 'chat', text: 'Ok, mình giữ nguyên ảnh.' }, confident: true };
  }

  const intent = parseObjectEditIntent(source);
  if (intent && !SPLIT.test(source) && !NOT_AN_OBJECT.test(fold(intent.object))) {
    // "đổi màu tóc sang đỏ": the recolor tool is better than a FLUX box for hair, clothes and background.
    const color = intent.mode === 'edit' ? findColor(intent.instruction) : undefined;
    if (color && /\b(?:doi mau|nhuom|thay mau|recolou?r)\b/.test(folded)) return { result: recolorResult(intent.object.replace(/^màu\s+(?:của\s+)?/iu, ''), color), confident: true };
    const request: ObjectEditRequest = { ...intent };
    return { result: { type: 'objectEdit', request, summary: objectEditSummary(request) }, confident: true };
  }

  // A clear inpaint request with no object named: use drawn regions, or ask for them.
  if (plan.intent === 'clarify' && /mask|khoanh/.test(plan.clarificationMessage || '')) {
    if (state.regions.length) {
      const request: ObjectEditRequest = { mode: 'remove', object: '', instruction: '', regionIds: state.regions.map(region => region.id) };
      return { result: { type: 'objectEdit', request, summary: objectEditSummary(request) }, confident: true };
    }
    return clarify('Bạn muốn xoá vật nào? Gõ tên vật (ví dụ "cái đèn") hoặc khoanh vùng trên ảnh rồi nhắn "xoá vùng 1".', [], { kind: 'objectEdit', request: { mode: 'remove', object: '', instruction: '' } }, 'object');
  }

  const pieces = source.split(SPLIT).map(piece => piece.trim()).filter(Boolean);
  if (pieces.length > 5) {
    return { result: { type: 'chat', text: 'Mỗi lần mình chạy tối đa 5 bước. Hãy chia yêu cầu thành các lượt ngắn hơn.' }, confident: true };
  }
  const steps: DialogStep[] = [];
  for (const piece of pieces) {
    const parsed = parseStep(piece, hasImage);
    if (parsed === 'unknown') return null;
    if ('outcome' in parsed) {
      // A question inside a sequence: ask it, and keep the steps read so far for later.
      if (pieces.length === 1 || parsed.outcome.result.type !== 'clarify') return parsed.outcome;
      return null;
    }
    steps.push(parsed.step);
  }
  if (!steps.length) return null;
  return { result: { type: 'plan', steps, summary: planSummary(steps) }, confident: true };
}

/** Steps that need an open image (everything except generating a new one). */
export function needsImage(result: DialogResult): boolean {
  if (result.type === 'objectEdit') return true;
  if (result.type !== 'plan') return false;
  return result.steps[0]?.tool !== 'generate' && result.steps.some(step => step.tool !== 'generate');
}
