import { resolveNamedColor } from '../planner/RulePlanner';
import { ParsedIntent } from '../session/types';
import type { CopilotRegionContext } from '../../shared/protocol';
import {
  DialogResult, DialogState, DialogStep, newDialogState, objectEditSummary, ObjectEditRequest, recolorTargetLabel, stepLabel
} from './dialog';

/** Glue between the shared dialog core and the VS Code executors. Pure, so it can be unit tested. */

const STYLE_NAMES: Record<string, string> = { '3d_pixar': 'pixar', pixel_art: 'pixel' };

/** One dialog step as the intent `runCopilotOperation` understands. */
export function intentFromStep(step: DialogStep, text = ''): ParsedIntent {
  const label = stepLabel(step);
  switch (step.tool) {
    case 'generate': return { operation: 'generate', label, promptText: step.args.prompt };
    case 'removeBackground': return { operation: 'remove_background', label };
    case 'replaceBackground': return { operation: 'replace_bg', label, promptText: step.args.prompt };
    case 'upscale': return { operation: 'upscale', label, factor: step.args.factor === 4 ? 4 : 2 };
    case 'caption': return { operation: 'caption', label };
    case 'vectorize': return { operation: 'vectorize', label };
    case 'style': return { operation: 'style_transfer', label, style: STYLE_NAMES[step.args.style || ''] || step.args.style };
    case 'recolor': return {
      operation: 'recolor', label, colorTarget: step.args.target as ParsedIntent['colorTarget'],
      targetColor: (resolveNamedColor(step.args.color || '') || step.args.color) as ParsedIntent['targetColor']
    };
    // "sáng lên" asks for light, not for sharper edges.
    case 'enhance': return { operation: 'enhance', label, enhanceType: /sáng|tối|bright|dark/iu.test(text) ? 'hdr' : 'clarity', strength: step.args.strength };
  }
}

/**
 * The local recolor model knows a fixed colour list and three subjects. Anything else
 * ("đổi áo sang xanh rêu") is a FLUX.3 region edit instead of an error.
 */
export function forExtension(result: DialogResult): DialogResult {
  if (result.type !== 'plan' || result.steps.length !== 1 || result.steps[0].tool !== 'recolor') return result;
  const { target, color } = result.steps[0].args;
  if (['hair', 'clothes', 'background'].includes(target || '') && resolveNamedColor(color || '')) return result;
  const object = recolorTargetLabel(target);
  const request: ObjectEditRequest = { mode: 'edit', object, instruction: `đổi ${object} sang màu ${color}` };
  return { type: 'objectEdit', request, summary: objectEditSummary(request) };
}

/** Boxes the user already drew, with the mode and labels the request needs; undefined when one has no box. */
export function proposalFromRegions(request: ObjectEditRequest, regions: CopilotRegionContext[]): CopilotRegionContext[] | undefined {
  const chosen = (request.regionIds || []).map(id => regions.find(region => region.id === id));
  if (!chosen.length || chosen.some(region => !region?.sourceBox)) return undefined;
  return chosen.map(region => ({
    ...region!, mode: request.mode, description: region!.description.trim() || 'vật trong khung',
    targetBox: request.mode === 'move' ? region!.targetBox : null
  }));
}

/** Dialog memory is in-process; after a reload the saved chat gives Copilot back the recent turns. */
export function dialogStateFromMessages(messages: Array<{ sender: string; text: string }>): DialogState {
  const turns = messages.filter(item => item.sender === 'user' || item.sender === 'assistant')
    .slice(-12).map(item => ({ role: item.sender as 'user' | 'assistant', text: item.text.slice(0, 400) }));
  return { ...newDialogState(), turns };
}

export interface CopilotContextView {
  focusObject: string;
  lastAction: string;
  waiting: boolean;
}

export const contextView = (state: DialogState): CopilotContextView => ({
  focusObject: state.focusObject || '', lastAction: state.lastAction?.summary || '', waiting: Boolean(state.pending)
});
