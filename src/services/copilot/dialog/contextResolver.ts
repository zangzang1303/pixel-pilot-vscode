import { COLOR_OPTIONS, recolorResult, ruleReply } from './rules';
import { objectEditSummary, planSummary, recolorTargetLabel, stepLabel } from './state';
import {
  CANCEL, clean, COMMAND_VERB, CONTINUE, findColor, findStyle, fold, originalSlice, PRONOUN, REGION_REF, REPEAT, STRONGER, UNDO, WEAKER,
  wordCount
} from './text';
import { DialogAction, DialogResult, DialogState, DialogStep, ObjectEditRequest, PendingClarification } from './types';

export interface ContextOutcome {
  /** A finished answer (pending filled, undo, repeat, stronger/weaker…). */
  result?: DialogResult;
  /** A follow-up question when the answer still leaves something missing. */
  pending?: PendingClarification;
  /** The message rewritten with its references resolved ("xoá nó" → "xoá cái đèn"). */
  rewritten?: string;
  /** Regions the message referred to ("@vùng 2"). */
  regionIds?: string[];
  /** Pending question dropped because the user moved on. */
  dropPending?: boolean;
}

const actionResult = (action: DialogAction, prefix = ''): DialogResult => action.kind === 'plan'
  ? { type: 'plan', steps: action.steps, summary: `${prefix}${action.summary}` }
  : { type: 'objectEdit', request: action.request, summary: `${prefix}${action.summary}` };

function objectEdit(request: ObjectEditRequest, prefix = ''): DialogResult {
  return { type: 'objectEdit', request, summary: `${prefix}${objectEditSummary(request)}` };
}

function regionIdsIn(text: string, state: DialogState): string[] {
  const ids = new Set<string>();
  for (const match of clean(text).matchAll(REGION_REF)) {
    const id = `r${match[1]}`;
    if (state.regions.some(region => region.id === id)) ids.add(id);
  }
  return [...ids];
}

/** "@vùng 1 thành chậu cây" → "biến cái bàn thành chậu cây": FLUX reads object words, not region numbers. */
function regionInstruction(source: string, state: DialogState): string {
  const named = source.replace(REGION_REF, (_match, index: string) => {
    const label = state.regions.find(region => region.id === `r${index}`)?.label;
    return label || 'vật trong khung';
  }).trim();
  return COMMAND_VERB.test(fold(named)) ? named : `biến ${named}`;
}

/** Fill the slot the last question asked for. Returns undefined if the answer does not fit. */
function fillPending(state: DialogState, pending: PendingClarification, answer: string, hasImage: boolean): ContextOutcome | undefined {
  const draft = pending.draft;
  const folded = fold(answer);
  const short = wordCount(answer) <= 6;
  switch (draft.kind) {
    case 'recolor': {
      if (pending.missing === 'color') {
        const color = findColor(answer) || (short && !COMMAND_VERB.test(folded) ? clean(answer).replace(/^(?:màu|sang|thành)\s+/iu, '') : undefined);
        if (!color || !draft.object) return undefined;
        return { result: recolorResult(draft.object, color) };
      }
      if (!short || COMMAND_VERB.test(folded)) return undefined;
      const object = clean(answer).replace(/^(?:đổi màu|màu)\s+/iu, '');
      if (draft.color) return { result: recolorResult(object, draft.color) };
      const question = `Đổi ${object} sang màu gì?`;
      return { result: { type: 'clarify', question, options: COLOR_OPTIONS, allowFree: true }, pending: { draft: { kind: 'recolor', object }, missing: 'color', question, options: COLOR_OPTIONS } };
    }
    case 'objectEdit': {
      const regionIds = regionIdsIn(answer, state);
      if (regionIds.length) return { result: objectEdit({ ...draft.request, object: '', regionIds }) };
      if (!short || COMMAND_VERB.test(folded)) return undefined;
      return { result: objectEdit({ ...draft.request, object: clean(answer) }) };
    }
    case 'prompt': {
      if (wordCount(answer) < 2 && draft.tool === 'generate') return undefined;
      if (COMMAND_VERB.test(folded) && wordCount(answer) <= 3) return undefined;
      const steps: DialogStep[] = [{ tool: draft.tool, args: { prompt: clean(answer).slice(0, 300) } }];
      return { result: { type: 'plan', steps, summary: planSummary(steps) } };
    }
    case 'style': {
      const style = findStyle(answer);
      if (!style) return undefined;
      const steps: DialogStep[] = [{ tool: 'style', args: { style } }];
      return { result: { type: 'plan', steps, summary: planSummary(steps) } };
    }
    case 'resume': {
      if (!CONTINUE.test(folded)) return undefined;
      if (!hasImage) return { result: { type: 'chat', text: 'Mình vẫn chưa thấy ảnh. Hãy mở hoặc sinh một ảnh trước, rồi bấm "Tiếp tục".', options: pending.options }, pending };
      return { result: draft.result };
    }
    case 'reference': {
      const regionIds = regionIdsIn(answer, state);
      if (!regionIds.length && (!short || COMMAND_VERB.test(folded))) return undefined;
      const replacement = regionIds.length ? `vùng ${regionIds[0].slice(1)}` : clean(answer);
      return { rewritten: draft.text.replace(PRONOUN, replacement), dropPending: true };
    }
    case 'task':
      // The option values are ordinary commands: let the rules read the answer.
      return { rewritten: answer, dropPending: true };
  }
}

function intensify(action: DialogAction, stronger: boolean): DialogResult {
  const prefix = stronger ? 'Mạnh hơn: ' : 'Nhẹ hơn: ';
  if (action.kind === 'objectEdit') {
    const request = action.request;
    if (request.mode !== 'edit') {
      return { type: 'chat', text: `Thao tác "${action.summary}" không có mức độ để chỉnh. Bạn có thể nói "làm lại" để chạy lần nữa.` };
    }
    const base = request.instruction.replace(/\s*\((?:đậm|nhẹ)[^)]*\)$/u, '');
    return objectEdit({ ...request, instruction: `${base} (${stronger ? 'đậm hơn, rõ rệt hơn nữa' : 'nhẹ nhàng, tinh tế hơn'})` }, prefix);
  }
  const steps: DialogStep[] = [];
  for (const step of action.steps) {
    const next: DialogStep = { tool: step.tool, args: { ...step.args } };
    if (step.tool === 'enhance') next.args.strength = stronger ? 'strong' : 'light';
    else if (step.tool === 'upscale' && stronger) next.args.factor = 4;
    else if (step.tool === 'generate' || step.tool === 'replaceBackground') {
      next.args.prompt = `${String(step.args.prompt).replace(/,\s*(?:more vivid|softer)[^,]*$/u, '')}, ${stronger ? 'more vivid, dramatic lighting' : 'softer, more subtle tones'}`.slice(0, 300);
    } else if (step.tool === 'recolor') {
      const request: ObjectEditRequest = { mode: 'edit', object: recolorTargetLabel(step.args.target), instruction: `đổi ${recolorTargetLabel(step.args.target)} sang màu ${step.args.color} ${stronger ? 'đậm hơn' : 'nhạt hơn'}` };
      return objectEdit(request, prefix);
    } else if (['removeBackground', 'caption', 'vectorize'].includes(step.tool)) {
      return { type: 'chat', text: `"${stepLabel(step)}" không có mức độ để chỉnh. Bạn muốn làm gì khác trên ảnh?` };
    }
    steps.push(next);
  }
  return { type: 'plan', steps, summary: `${prefix}${planSummary(steps)}` };
}

/**
 * Read a message against the conversation so far. Deterministic and offline: it works without a
 * Gemini key and is what the multi-turn eval scores.
 */
export function resolveContext(state: DialogState, text: string, hasImage: boolean): ContextOutcome {
  const source = clean(text);
  const folded = fold(source);

  if (state.pending) {
    if (CANCEL.test(folded)) return { result: { type: 'chat', text: 'Ok, mình huỷ yêu cầu đó.' }, dropPending: true };
    const option = state.pending.options.find(item => fold(item.label) === folded || fold(item.value) === folded);
    const filled = fillPending(state, state.pending, option ? option.value : source, hasImage);
    if (filled) return filled;
    // Not an answer to the question: treat it as a new request.
  }

  if (!state.pending && CANCEL.test(folded)) return { result: { type: 'chat', text: 'Ok, mình dừng ở đây. Nếu muốn quay lại ảnh trước đó, hãy nhắn "hoàn tác".' } };

  if (UNDO.test(folded)) return { result: { type: 'undo' }, dropPending: true };

  if (REPEAT.test(folded)) {
    if (!state.lastAction) return { result: { type: 'chat', text: 'Chưa có thao tác nào để làm lại. Bạn muốn làm gì với ảnh?' }, dropPending: true };
    return { result: actionResult(state.lastAction, 'Làm lại: '), dropPending: true };
  }

  const isShort = wordCount(source) <= 6;
  const stronger = STRONGER.test(folded);
  const weaker = !stronger && WEAKER.test(folded);
  if ((stronger || weaker) && isShort && !ruleReply(source, state, hasImage)) {
    if (state.lastAction) return { result: intensify(state.lastAction, stronger), dropPending: true };
    return { result: { type: 'chat', text: 'Bạn muốn làm gì đậm hay nhẹ hơn? Hãy chạy một thao tác trước, ví dụ "tăng nét ảnh".' }, dropPending: true };
  }

  // "làm tương tự với cái ghế": repeat the last object edit on another object.
  const similar = /^(?:lam |cung )?(?:tuong tu|cung vay|nhu vay|y vay|giong vay|the same|same)\s+(?:voi|cho|for|with|on)\s+(.+?)\s*[.!]*$/.exec(folded);
  if (similar && state.lastAction?.kind === 'objectEdit') {
    const object = originalSlice(source, similar[1]);
    const ids = regionIdsIn(object, state);
    const request = { ...state.lastAction.request, object: ids.length ? '' : object, regionIds: ids.length ? ids : undefined };
    if (request.instruction) request.instruction = request.instruction.replace(state.lastAction.request.object, object);
    return { result: objectEdit(request), dropPending: true };
  }

  // "à nhầm, ý mình là cái cốc": same request, other object. Frequent enough to not depend on Gemini.
  const correction = /^(?:a |u |oi |khong |no )?(?:nham(?: roi)?|y (?:minh|toi|em) la|i mean(?:t)?|sorry)[\s,.]+(?:(?:y )?(?:minh|toi|em) (?:noi|muon noi)? ?(?:la )?|y (?:minh|toi|em) la |i mean(?:t)? )?(.+?)\s*[.!]*$/.exec(folded);
  if (correction && state.lastAction?.kind === 'objectEdit' && state.lastAction.request.object
    && wordCount(correction[1]) <= 4 && !COMMAND_VERB.test(correction[1]) && !regionIdsIn(correction[1], state).length && !findColor(correction[1])) {
    const object = originalSlice(source, correction[1]);
    const previous = state.lastAction.request;
    return { result: objectEdit({ ...previous, object, regionIds: undefined, instruction: previous.instruction.replace(previous.object, object) }), dropPending: true };
  }

  // Regions: "@vùng 1 thành chậu cây", "xoá vùng 2", "đổi vùng 1 sang màu đỏ".
  const regionIds = regionIdsIn(source, state);
  if (regionIds.length) {
    const removal = /^(?:hay\s+)?(?:xoa|bo|loai bo|remove|delete|erase)\b/.test(folded);
    const move = /^(?:hay\s+)?(?:di chuyen|dich|keo|doi|move)\b.*\b(?:sang|toi|qua|ve|to)\b\s+(?:ben\s+)?(?:trai|phai|tren|duoi|giua|goc|left|right|top|bottom|center)/.test(folded);
    const request: ObjectEditRequest = {
      mode: removal ? 'remove' : move ? 'move' : 'edit',
      object: '',
      instruction: removal ? '' : regionInstruction(source, state),
      regionIds
    };
    return { result: objectEdit(request), dropPending: true };
  }

  // Pronouns: "xoá nó đi", "đổi cái đó sang màu xanh" mean the object in focus.
  if (PRONOUN.test(source) && state.focusObject) {
    return { rewritten: source.replace(PRONOUN, state.focusObject), dropPending: Boolean(state.pending) };
  }

  return { dropPending: Boolean(state.pending) };
}
