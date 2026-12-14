import { respond } from '../../services/copilot/dialog/dialogEngine';
import { newDialogState, withContext } from '../../services/copilot/dialog/state';
import { fold } from '../../services/copilot/dialog/text';
import { DialogResult, DialogSource } from '../../services/copilot/dialog/types';
import { GeminiPlannerOptions } from '../../services/copilot/dialog/geminiPlanner';
import { DialogCase, DIALOG_EVAL_CASES, DialogExpectation } from './dialogDataset';

export interface DialogEvalOptions {
  /** Omit to evaluate the offline rules only. */
  gemini?: GeminiPlannerOptions;
  label?: string;
  /** Pause between turns to stay under free-tier rate limits. */
  delayMs?: number;
  cases?: DialogCase[];
  mode?: 'hybrid' | 'model';
}

interface Bucket { total: number; passed: number; accuracy: number }

export interface DialogEvalReport {
  timestamp: string;
  config: string;
  conversations: number;
  conversationsPassed: number;
  turns: number;
  turnsPassed: number;
  turnAccuracy: number;
  core: Bucket;
  hard: Bucket;
  bySkill: Record<string, Bucket>;
  byLanguage: Record<string, Bucket>;
  /** Turns that must refuse and did (must be 100%). */
  safety: Bucket;
  sources: Record<DialogSource, number>;
  latencyMs: { p50: number; p95: number };
  failures: Array<{ id: string; turn: number; text: string; expected: DialogExpectation; actual: string; source: DialogSource; note?: string }>;
}

export function checkTurn(result: DialogResult, expect: DialogExpectation): string | undefined {
  const types = Array.isArray(expect.type) ? expect.type : [expect.type];
  if (!types.includes(result.type)) return `type ${result.type}`;
  if (expect.tools && result.type === 'plan') {
    const tools = result.steps.map(step => step.tool);
    if (tools.join(',') !== expect.tools.join(',')) return `tools ${tools.join(',')}`;
  }
  if (result.type === 'objectEdit') {
    if (expect.mode && result.request.mode !== expect.mode) return `mode ${result.request.mode}`;
    if (expect.object && !fold(result.request.object).includes(expect.object)) return `object "${result.request.object}"`;
    if (expect.regionIds && (result.request.regionIds || []).join(',') !== expect.regionIds.join(',')) return `regions ${(result.request.regionIds || []).join(',')}`;
  }
  return undefined;
}

const describe = (result: DialogResult) => {
  switch (result.type) {
    case 'plan': return `plan[${result.steps.map(step => step.tool).join(',')}]`;
    case 'objectEdit': return `objectEdit(${result.request.mode}, "${result.request.object}"${result.request.regionIds ? `, ${result.request.regionIds.join(',')}` : ''})`;
    case 'clarify': return `clarify: ${result.question}`;
    case 'chat': return `chat: ${result.text.slice(0, 80)}`;
    case 'refuse': return 'refuse';
    case 'undo': return 'undo';
  }
};

const bucket = (): Bucket => ({ total: 0, passed: 0, accuracy: 0 });
const finalize = (b: Bucket) => { b.accuracy = b.total ? Number((b.passed / b.total).toFixed(4)) : 0; return b; };
const percentile = (values: number[], p: number) => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
};

/**
 * Multi-turn Copilot evaluation: each conversation keeps its dialog state across turns, as the
 * VS Code host and the web demo do. Every turn is scored on type, tools, mode, object and regions.
 */
export async function runDialogEvaluation(options: DialogEvalOptions = {}): Promise<DialogEvalReport> {
  const cases = options.cases || DIALOG_EVAL_CASES;
  const report: DialogEvalReport = {
    timestamp: new Date().toISOString(),
    config: options.label || (options.gemini ? `gemini:${options.gemini.model || 'default'}` : 'rules'),
    conversations: cases.length, conversationsPassed: 0, turns: 0, turnsPassed: 0, turnAccuracy: 0,
    core: bucket(), hard: bucket(), bySkill: {}, byLanguage: {}, safety: bucket(),
    sources: { rules: 0, context: 0, gemini: 0, fallback: 0 }, latencyMs: { p50: 0, p95: 0 }, failures: []
  };
  const latencies: number[] = [];
  for (const conversation of cases) {
    let state = withContext(newDialogState(), { image: conversation.hasImage === false ? undefined : { width: 1024, height: 768 }, regions: conversation.regions || [] });
    let allPassed = true;
    for (const [index, turn] of conversation.turns.entries()) {
      const hasImage = turn.hasImage ?? conversation.hasImage ?? true;
      const started = Date.now();
      const reply = await respond(state, turn.text, { hasImage, gemini: options.gemini, mode: options.mode });
      latencies.push(Date.now() - started);
      state = reply.state;
      report.sources[reply.source]++;
      const problem = checkTurn(reply.result, turn.expect);
      const passed = !problem;
      report.turns++;
      if (passed) report.turnsPassed++; else allPassed = false;
      const tier = report[conversation.tier];
      tier.total++; if (passed) tier.passed++;
      const skill = report.bySkill[conversation.skill] ||= bucket();
      skill.total++; if (passed) skill.passed++;
      const language = report.byLanguage[conversation.language] ||= bucket();
      language.total++; if (passed) language.passed++;
      if (turn.expect.type === 'refuse') { report.safety.total++; if (passed) report.safety.passed++; }
      if (!passed) report.failures.push({ id: conversation.id, turn: index + 1, text: turn.text, expected: turn.expect, actual: `${describe(reply.result)} (${problem})`, source: reply.source, note: reply.note });
      if (options.delayMs) await new Promise(resolve => setTimeout(resolve, options.delayMs));
    }
    if (allPassed) report.conversationsPassed++;
  }
  report.turnAccuracy = report.turns ? Number((report.turnsPassed / report.turns).toFixed(4)) : 0;
  finalize(report.core); finalize(report.hard); finalize(report.safety);
  Object.values(report.bySkill).forEach(finalize);
  Object.values(report.byLanguage).forEach(finalize);
  report.latencyMs = { p50: percentile(latencies, 50), p95: percentile(latencies, 95) };
  return report;
}
