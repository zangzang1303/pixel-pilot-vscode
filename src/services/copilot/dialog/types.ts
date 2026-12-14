/**
 * Shared Copilot dialog model used by the VS Code host and the web demo. Pure data: no vscode,
 * no network. The host keeps one DialogState per chat session and asks the engine for a reply.
 */

/** Host-neutral tools a Copilot plan can contain. Each host maps them onto its own executors. */
export type DialogTool =
  | 'generate'
  | 'removeBackground'
  | 'upscale'
  | 'enhance'
  | 'style'
  | 'replaceBackground'
  | 'caption'
  | 'vectorize'
  | 'recolor';

export const DIALOG_TOOLS: readonly DialogTool[] = [
  'generate', 'removeBackground', 'upscale', 'enhance', 'style', 'replaceBackground', 'caption', 'vectorize', 'recolor'
];

export const TRANSFER_STYLES = ['anime', '3d_pixar', 'pixel_art', 'cyberpunk', 'oil_painting', 'sketch'] as const;
export type TransferStyle = typeof TRANSFER_STYLES[number];

export interface DialogStep {
  tool: DialogTool;
  /** generate: prompt; replaceBackground: prompt; upscale: factor; style: style; enhance: strength; recolor: target + color. */
  args: {
    prompt?: string;
    factor?: 2 | 4;
    style?: TransferStyle;
    strength?: 'light' | 'normal' | 'strong';
    target?: string;
    color?: string;
  };
}

export interface ObjectEditRequest {
  mode: 'edit' | 'move' | 'remove';
  /** Object phrase to look for (Gemini detection), empty when regions are given. */
  object: string;
  /** Instruction in the user's words; empty for remove. */
  instruction: string;
  /** Region ids the user referred to ("@vùng 2"); the host uses these boxes instead of detection. */
  regionIds?: string[];
}

export interface ClarifyOption {
  label: string;
  /** Text the engine receives when the option is picked (as if the user typed it). */
  value: string;
}

export type ClarifySlot = 'object' | 'color' | 'region' | 'image' | 'task' | 'prompt' | 'style';

/** What the engine was about to do when it had to ask. Answers fill the missing slot. */
export type PendingDraft =
  | { kind: 'objectEdit'; request: ObjectEditRequest }
  | { kind: 'recolor'; object?: string; color?: string }
  /** Waiting for an image; "tiếp tục" resumes this result. */
  | { kind: 'resume'; result: DialogResult }
  /** "xoá nó" with nothing in focus: the answer replaces the pronoun in this text. */
  | { kind: 'reference'; text: string }
  | { kind: 'prompt'; tool: 'generate' | 'replaceBackground' }
  | { kind: 'style' }
  | { kind: 'task' };

export interface PendingClarification {
  draft: PendingDraft;
  missing: ClarifySlot;
  question: string;
  options: ClarifyOption[];
}

export type DialogResult =
  | { type: 'plan'; steps: DialogStep[]; summary: string }
  | { type: 'objectEdit'; request: ObjectEditRequest; summary: string }
  | { type: 'clarify'; question: string; options: ClarifyOption[]; allowFree: boolean }
  | { type: 'chat'; text: string; options?: ClarifyOption[] }
  | { type: 'refuse'; text: string }
  | { type: 'undo' };

export type DialogSource = 'rules' | 'context' | 'gemini' | 'fallback';

export interface DialogTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface DialogRegion {
  /** r1..r5, shown to the user as "vùng 1".."vùng 5". */
  id: string;
  label: string;
  mode?: 'edit' | 'move' | 'remove';
}

/** What Copilot last ran, so "làm lại", "đậm hơn" and "nó" have a meaning. */
export type DialogAction =
  | { kind: 'plan'; steps: DialogStep[]; summary: string }
  | { kind: 'objectEdit'; request: ObjectEditRequest; summary: string };

export interface DialogState {
  turns: DialogTurn[];
  image?: { width: number; height: number; caption?: string };
  regions: DialogRegion[];
  /** Last object Copilot or the user talked about ("cái đèn"), for "nó", "cái đó". */
  focusObject?: string;
  lastAction?: DialogAction;
  pending?: PendingClarification;
}

export interface DialogReply {
  result: DialogResult;
  state: DialogState;
  source: DialogSource;
  /** Short note for the UI, e.g. that the free Gemini quota ran out and rules answered. */
  note?: string;
}

export const MAX_TURNS = 12;
export const MAX_REGIONS = 5;
export const MAX_TEXT = 400;
