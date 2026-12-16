import { resolveContext } from './contextResolver';
import { GeminiPlannerOptions, planWithGemini } from './geminiPlanner';
import { needsImage, recolorResult, ruleReply, RuleOutcome } from './rules';
import { actionFromResult, pushTurn, recolorTargetLabel, resultSummary } from './state';
import { clean, isUnsafe, PRONOUN, fold, GREETING, wordCount } from './text';
import { ClarifyOption, DialogReply, DialogResult, DialogSource, DialogState, MAX_TEXT, PendingClarification } from './types';

export interface RespondOptions {
  hasImage: boolean;
  /** Present when the host may call Gemini this turn (key set, online, quota left). */
  gemini?: GeminiPlannerOptions;
  /** Called right before a Gemini request, e.g. to spend quota; throwing skips Gemini. */
  beforeGemini?: () => void | Promise<void>;
  /** 'model' sends every safe turn to Gemini (used by the eval to measure a model on its own). */
  mode?: 'hybrid' | 'model';
}

const REFUSAL = 'Mình không thực hiện yêu cầu này. Mình chỉ giúp sinh và chỉnh sửa ảnh.';

export function helpOptions(hasImage: boolean): ClarifyOption[] {
  return hasImage
    ? [
      { label: 'Tách nền', value: 'tách nền' },
      { label: 'Tăng nét ảnh', value: 'tăng nét ảnh' },
      { label: 'Xoá một vật', value: 'xoá ' },
      { label: 'Đổi phong cách', value: 'đổi phong cách' }
    ]
    : [
      { label: 'Sinh ảnh', value: 'tạo ảnh ' },
      { label: 'Mở ảnh mẫu rồi sửa', value: 'mình muốn sửa một ảnh' }
    ];
}

function helpText(hasImage: boolean): string {
  return hasImage
    ? 'Mình chưa chắc bạn muốn gì. Mình có thể tách nền, phóng to, tăng nét, đổi phong cách, thay nền, mô tả ảnh, hoặc sửa / xoá / di chuyển một vật ("xoá cái đèn", "đổi chiếc ghế sang màu vàng"). Sau đó bạn có thể nói "đậm hơn", "làm lại" hay "hoàn tác".'
    : 'Mình có thể sinh ảnh từ mô tả ("tạo ảnh phòng khách tối giản"), hoặc chỉnh một ảnh bạn mở: tách nền, phóng to, đổi phong cách, sửa / xoá một vật.';
}

/** Model output for a single non-standard recolor ("đổi màu chiếc xe sang đỏ") becomes a FLUX object edit. */
function normalize(result: DialogResult): DialogResult {
  if (result.type === 'plan' && result.steps.length === 1 && result.steps[0].tool === 'recolor') {
    return recolorResult(String(result.steps[0].args.target), String(result.steps[0].args.color));
  }
  return result;
}

function pendingFromClarify(result: DialogResult): PendingClarification | undefined {
  return result.type === 'clarify' ? { draft: { kind: 'task' }, missing: 'task', question: result.question, options: result.options } : undefined;
}

function finish(state: DialogState, text: string, result: DialogResult, source: DialogSource, pending: PendingClarification | undefined, hasImage: boolean, note?: string): DialogReply {
  let finalResult = normalize(result);
  let finalPending = pending;
  if (needsImage(finalResult) && !hasImage) {
    const question = 'Thao tác này cần một ảnh. Hãy mở ảnh (hoặc sinh ảnh mới), rồi bấm "Tiếp tục".';
    const options = [{ label: 'Tiếp tục', value: 'tiếp tục' }];
    finalPending = { draft: { kind: 'resume', result: finalResult }, missing: 'image', question, options };
    finalResult = { type: 'chat', text: question, options };
  }

  let next = pushTurn(state, 'user', text);
  next = pushTurn(next, 'assistant', resultSummary(finalResult));
  next.pending = finalPending;
  const action = actionFromResult(finalResult);
  if (action) next.lastAction = action;
  if (finalResult.type === 'objectEdit' && finalResult.request.object) next.focusObject = finalResult.request.object;
  if (finalResult.type === 'plan') {
    const recolor = finalResult.steps.find(step => step.tool === 'recolor');
    if (recolor?.args.target) next.focusObject = recolorTargetLabel(recolor.args.target);
  }
  return { result: finalResult, state: next, source, note };
}

/**
 * One Copilot turn. Order: refuse unsafe → resolve context (pending answer, undo, repeat,
 * stronger/weaker, "nó", "@vùng") → confident rules → Gemini → rule guess or a help card.
 */
export async function respond(state: DialogState, rawText: string, options: RespondOptions): Promise<DialogReply> {
  const text = clean(String(rawText ?? '')).slice(0, MAX_TEXT);
  const hasImage = options.hasImage;
  if (!text) return { result: { type: 'chat', text: 'Bạn muốn làm gì với ảnh?', options: helpOptions(hasImage) }, state, source: 'rules' };
  if (isUnsafe(text)) return finish({ ...state, pending: undefined }, text, { type: 'refuse', text: REFUSAL }, 'rules', undefined, hasImage);

  if (options.mode === 'model' && options.gemini?.apiKey) {
    try {
      await options.beforeGemini?.();
      const { result } = await planWithGemini(state, text, hasImage, options.gemini);
      return finish(state, text, result, 'gemini', pendingFromClarify(result), hasImage);
    } catch {
      // A failed model call is still answered, and counted as a fallback.
      const reply = await respond(state, text, { hasImage, mode: 'hybrid' });
      return { ...reply, source: 'fallback', note: 'Gemini chưa phản hồi được, Copilot dùng chế độ cơ bản.' };
    }
  }

  let context = resolveContext(state, text, hasImage);
  const working: DialogState = context.dropPending ? { ...state, pending: undefined } : state;
  if (!context.result && context.rewritten) {
    // The rewritten message ("xoá vùng 1") may itself be a region or follow-up request.
    const again = resolveContext({ ...working, pending: undefined }, context.rewritten, hasImage);
    context = again.result ? again : { ...context, rewritten: again.rewritten || context.rewritten };
  }
  if (context.result) return finish(working, text, context.result, 'context', context.pending, hasImage);

  const message = context.rewritten || text;
  const rules: RuleOutcome | null = ruleReply(message, working, hasImage);
  if (rules?.confident) return finish(working, text, rules.result, rules.result.type === 'clarify' ? 'rules' : (context.rewritten ? 'context' : 'rules'), rules.pending, hasImage);

  // "xoá nó đi" with nothing in focus: our own question remembers the unfinished request, a question
  // worded by the model would not, so the answer "cái đèn" would lose the "xoá".
  if (PRONOUN.test(text) && !working.focusObject && (wordCount(text) <= 5 || !options.gemini?.apiKey)) {
    const regionOptions = working.regions.map(region => ({ label: `Vùng ${region.id.slice(1)}${region.label ? `: ${region.label}` : ''}`, value: `vùng ${region.id.slice(1)}` }));
    const question = 'Bạn đang nói tới vật nào? Gõ tên vật (ví dụ "cái đèn") hoặc chọn vùng đã khoanh.';
    const result: DialogResult = { type: 'clarify', question, options: regionOptions, allowFree: true };
    const pending: PendingClarification = { draft: { kind: 'reference', text }, missing: 'object', question, options: regionOptions };
    return finish(working, text, result, 'rules', pending, hasImage);
  }

  let note: string | undefined;
  if (options.gemini?.apiKey && !GREETING.test(fold(message))) {
    try {
      await options.beforeGemini?.();
      const { result } = await planWithGemini(working, message, hasImage, options.gemini);
      return finish(working, text, result, 'gemini', pendingFromClarify(result), hasImage);
    } catch (error) {
      const reason = String((error as Error)?.message);
      note = /not approved/i.test(reason) ? 'Bạn chưa cho phép gửi tới Gemini, Copilot dùng chế độ cơ bản.'
        : /429|quota|lượt/i.test(reason) ? 'Hết lượt Gemini, Copilot đang dùng chế độ cơ bản.' : 'Gemini chưa phản hồi được, Copilot dùng chế độ cơ bản.';
    }
  }

  if (rules) return finish(working, text, rules.result, 'fallback', rules.pending, hasImage, note);
  if (GREETING.test(fold(text))) {
    return finish(working, text, { type: 'chat', text: `Chào bạn! ${helpText(hasImage).replace(/^Mình chưa chắc bạn muốn gì\. /, '')}`, options: helpOptions(hasImage) }, 'rules', undefined, hasImage);
  }
  return finish(working, text, { type: 'chat', text: helpText(hasImage), options: helpOptions(hasImage) }, 'fallback', undefined, hasImage, note);
}
