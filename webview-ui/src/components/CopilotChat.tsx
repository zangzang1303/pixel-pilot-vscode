import React, { useEffect, useRef, useState } from 'react';
import { Bot, ChevronDown, Cloud, CloudOff, Code2, ImagePlus, Loader2, MessageSquarePlus, MoreHorizontal, Send, Sparkles, Wand2 } from 'lucide-react';
import type { StudioTab } from './SettingsSidebar';
import type { RunState } from '../state/runReducer';
import { ToolRunCard } from './copilot/ToolRunCard';

export interface CopilotMessage {
  id?: string;
  role: 'user' | 'assistant';
  text: string;
  operation?: string;
  outputImageUri?: string;
  suggestions?: Array<{ label: string; reason: string }>;
  resumePlanId?: string;
  /** Answers to a question Copilot asked; picking one sends its value. */
  options?: Array<{ label: string; value: string }>;
  source?: CopilotSource;
  note?: string;
}

export type CopilotSource = 'rules' | 'context' | 'gemini' | 'fallback';
/** What Copilot remembers about this session, shown so the user can see what "nó" will mean. */
export interface CopilotContext { focusObject: string; lastAction: string; waiting: boolean }

const SOURCE_LABELS: Record<CopilotSource, string> = { gemini: 'Gemini', rules: 'Luật', context: 'Ngữ cảnh', fallback: 'Chế độ cơ bản' };

interface SessionSummary { sessionId: string; title: string; updatedAt: number; messageCount: number; }
interface HistoryNodeSummary { nodeId: string; parentId?: string; operation: string; operationLabel: string; timestamp: number; outputImageUri?: string; }
interface CopilotChatProps {
  messages: CopilotMessage[]; isThinking: boolean; runState: RunState; hasImage: boolean; currentImageUrl?: string | null;
  sessions: SessionSummary[]; activeSessionId: string;
  onSend: (text: string) => void; onOpenImage: () => void; onNewSession: () => void; onSwitchSession: (sessionId: string) => void;
  history: HistoryNodeSummary[]; currentNodeId: string; onSelectNode: (nodeId: string) => void;
  onNavigate: (tab: StudioTab) => void;
  hasApiKey: boolean; onConfigureApiKey: () => void;
  onCancelRun?: (requestId: string) => void;
  /** Vision LLM behind Copilot reasoning and smart select. */
  llmStatus?: { provider: string; hasKey: boolean };
  context?: CopilotContext | null;
  /** Boxes drawn on the Canvas; "@" in the composer inserts one. */
  regions?: Array<{ id: string; description: string }>;
}

/** `fill` chips put a template in the composer for the user to finish; the others send at once. */
interface QuickPrompt { label: string; text: string; fill?: boolean }

const IMAGE_PROMPTS: QuickPrompt[] = [
  { label: 'Phân tích ảnh và đề xuất 3 chỉnh sửa tốt nhất', text: 'Phân tích ảnh và đề xuất 3 chỉnh sửa tốt nhất' },
  { label: 'Xoá một vật thể…', text: 'Xoá ', fill: true },
  { label: 'Đổi màu một đồ vật…', text: 'Đổi  sang màu ', fill: true },
  { label: 'Tách nền, giữ chi tiết chủ thể', text: 'Tách nền, giữ lại chi tiết chủ thể' },
  { label: 'Làm ảnh sắc nét hơn', text: 'Tăng nét ảnh' },
  { label: 'Tạo caption và alt text', text: 'Tạo caption và alt text cho ảnh này' }
];

const NO_IMAGE_PROMPTS: QuickPrompt[] = [
  { label: 'Tạo ảnh hero cho landing page…', text: 'Tạo ảnh hero cho landing page về ', fill: true },
  { label: 'Tạo icon ứng dụng…', text: 'Tạo icon ứng dụng phong cách phẳng cho ', fill: true }
];

/** Short follow-up chips shown above the composer once a conversation has started. */
const FOLLOW_UP_PROMPTS: QuickPrompt[] = [
  { label: 'Xoá…', text: 'Xoá ', fill: true },
  { label: 'Đổi màu…', text: 'Đổi  sang màu ', fill: true },
  { label: 'Tách nền', text: 'Tách nền, giữ lại chi tiết chủ thể' },
  { label: 'Phân tích lại', text: 'Phân tích ảnh và đề xuất 3 chỉnh sửa tốt nhất' }
];

/** Once something ran, the useful next words refer back to it. */
const AFTER_ACTION_PROMPTS: QuickPrompt[] = [
  { label: 'Mạnh hơn', text: 'mạnh hơn' },
  { label: 'Nhẹ hơn', text: 'nhẹ hơn' },
  { label: 'Làm lại', text: 'làm lại' },
  { label: 'Hoàn tác', text: 'hoàn tác' }
];

function formatMessage(text: string): React.ReactNode {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, index) => part.startsWith('**') && part.endsWith('**')
    ? <strong key={index} className="font-semibold text-white">{part.slice(2, -2)}</strong>
    : <React.Fragment key={index}>{part}</React.Fragment>);
}

export const CopilotChat: React.FC<CopilotChatProps> = ({ messages, isThinking, runState, hasImage, currentImageUrl, sessions, activeSessionId, onSend, onOpenImage, onNewSession, onSwitchSession, history, currentNodeId, onSelectNode, onNavigate, hasApiKey, onConfigureApiKey, onCancelRun, llmStatus = { provider: 'local', hasKey: false }, context = null, regions = [] }) => {
  const [draft, setDraft] = useState('');
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const geminiReady = llmStatus.provider === 'gemini' && llmStatus.hasKey;
  const llmReady = llmStatus.provider !== 'local' && llmStatus.hasKey;
  const usePrompt = (prompt: QuickPrompt) => {
    if (isThinking) return;
    if (!prompt.fill) { onSend(prompt.text); return; }
    setDraft(prompt.text);
    // Put the caret where the object name goes ("Đổi | sang màu ").
    requestAnimationFrame(() => {
      const input = inputRef.current;
      if (!input) return;
      input.focus();
      const caret = prompt.text.indexOf('  ') >= 0 ? prompt.text.indexOf('  ') + 1 : prompt.text.length;
      input.setSelectionRange(caret, caret);
    });
  };
  const quickPrompts = hasImage ? IMAGE_PROMPTS : NO_IMAGE_PROMPTS;
  const activeSession = sessions.find((session) => session.sessionId === activeSessionId);
  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [messages.length, isThinking]);

  const mention = /@[^\s@]*$/.test(draft);
  const insertMention = (id: string) => {
    setDraft(draft.replace(/@[^\s@]*$/, `@vùng ${id.slice(1)} `));
    inputRef.current?.focus();
  };
  /** An option ending in a space ("xoá ") is a sentence to finish; the others answer at once. */
  const pickOption = (option: { label: string; value: string }) => usePrompt({ label: option.label, text: option.value, fill: /\s$/.test(option.value) });
  const contextItems = [
    regions.length ? `${regions.length} vùng` : '',
    context?.focusObject ? `Đang nói về: ${context.focusObject}` : '',
    context?.lastAction ? `Gần nhất: ${context.lastAction}` : ''
  ].filter(Boolean);

  const send = () => {
    const text = draft.trim();
    if (!text || isThinking) return;
    onSend(text);
    setDraft('');
  };

  return (
    <section className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[#0b1020]" aria-label="Pixel Pilot image editing agent">
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-800/90 bg-slate-950/50 px-4 py-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-cyan-400 shadow-lg shadow-violet-500/20"><Bot className="h-5 w-5 text-white" /></div>
          <div className="min-w-0"><div className="flex items-center gap-2"><h2 className="truncate text-sm font-semibold text-white">Pixel Pilot Agent</h2><span className="rounded-full border border-emerald-400/20 bg-emerald-400/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-emerald-300">Image editing</span></div><p className="truncate text-[11px] text-slate-400">{hasImage ? 'Đang hiểu ngữ cảnh của ảnh hiện tại' : 'Sẵn sàng nhận ảnh và yêu cầu chỉnh sửa'}</p></div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span role="status" title={geminiReady ? 'Câu rõ ràng chạy bằng luật trên máy; câu khó và việc tự khoanh vùng dùng Gemini (hỏi bạn trước mỗi lần gửi)' : llmReady ? `Đang dùng ${llmStatus.provider} để hiểu yêu cầu` : 'Chưa có LLM: Agent dùng luật cục bộ. Thêm GEMINI_API_KEY vào .env để hiểu câu tự nhiên và tự khoanh vùng.'}
            className={`hidden h-8 items-center gap-1.5 rounded-lg border px-2 text-[10px] font-medium lg:inline-flex ${llmReady ? 'border-sky-400/25 bg-sky-400/10 text-sky-200' : 'border-slate-700 bg-slate-900 text-slate-400'}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${llmReady ? 'bg-sky-400' : 'bg-slate-500'}`} />
            {geminiReady ? 'Gemini' : llmReady ? llmStatus.provider : 'Agent cơ bản'}
          </span>
          <button type="button" onClick={onConfigureApiKey} title={hasApiKey ? 'Runware Cloud sẵn sàng' : 'Thiết lập Runware API key'} className={`hidden h-8 items-center gap-1.5 rounded-lg border px-2 text-[10px] font-medium transition lg:inline-flex ${hasApiKey ? 'border-emerald-400/20 bg-emerald-400/10 text-emerald-300 hover:bg-emerald-400/15' : 'border-amber-400/25 bg-amber-400/10 text-amber-200 hover:bg-amber-400/15'}`}>
            {hasApiKey ? <Cloud className="h-3.5 w-3.5" /> : <CloudOff className="h-3.5 w-3.5" />}
            {hasApiKey ? 'Runware' : 'Thiết lập AI'}
          </button>
          <div className="hidden items-center rounded-lg border border-slate-800 bg-slate-900/70 p-0.5 md:flex">
            <button type="button" onClick={() => onNavigate('generate')} title="Sinh ảnh" className="rounded-md p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-white"><Sparkles className="h-3.5 w-3.5" /></button>
            <button type="button" onClick={() => onNavigate('edit')} title="Chỉnh sửa" className="rounded-md p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-white"><Wand2 className="h-3.5 w-3.5" /></button>
            <button type="button" onClick={() => onNavigate('dev')} title="Dev tools" className="rounded-md p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-white"><Code2 className="h-3.5 w-3.5" /></button>
          </div>
          <label className="relative block w-24 sm:w-36 lg:w-48"><span className="sr-only">Phiên trò chuyện</span><select value={activeSessionId} onChange={(event) => onSwitchSession(event.target.value)} className="w-full appearance-none rounded-lg border border-slate-700 bg-slate-900 py-1.5 pl-2.5 pr-7 text-xs text-slate-200 outline-none hover:border-slate-600 focus:border-violet-500">{sessions.length === 0 && <option value="">Phiên mới</option>}{sessions.map((session) => <option key={session.sessionId} value={session.sessionId}>{session.title}</option>)}</select><ChevronDown className="pointer-events-none absolute right-2 top-2 h-3.5 w-3.5 text-slate-400" /></label>
          <button type="button" onClick={onNewSession} title="Tạo phiên mới" className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2 text-xs text-slate-300 transition hover:border-violet-500/60 hover:bg-violet-500/10 hover:text-white"><MessageSquarePlus className="h-4 w-4" /><span className="hidden sm:inline">Phiên mới</span></button>
        </div>
      </header>
      {history.length > 1 && <nav aria-label="Image edit history" className="shrink-0 border-b border-slate-800 bg-slate-950/50 px-4 py-2 sm:px-6"><div className="flex gap-2 overflow-x-auto">{history.slice().sort((a, b) => a.timestamp - b.timestamp).map((node) => <button key={node.nodeId} type="button" onClick={() => onSelectNode(node.nodeId)} aria-current={node.nodeId === currentNodeId ? 'step' : undefined} className={`min-w-28 rounded-lg border px-2 py-1.5 text-left text-[11px] transition ${node.nodeId === currentNodeId ? 'border-cyan-400/60 bg-cyan-400/10 text-cyan-100' : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-violet-400/60 hover:bg-violet-500/10'}`}><span className="block truncate font-medium">{node.operationLabel || node.operation}</span><span className="mt-0.5 block text-[9px] text-slate-500">{node.nodeId === currentNodeId ? 'Current version' : 'Restore version'}</span></button>)}</div></nav>}

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain"><div className="mx-auto flex w-full max-w-4xl flex-col gap-5 px-4 py-6 sm:px-8">
        {hasImage && currentImageUrl && <div className="flex items-center gap-3 rounded-2xl border border-cyan-400/15 bg-gradient-to-r from-cyan-500/[0.08] to-violet-500/[0.06] p-3"><img src={currentImageUrl} alt="Ảnh đang chỉnh sửa" className="h-14 w-14 rounded-lg border border-white/10 object-cover" /><div className="min-w-0 flex-1"><p className="text-xs font-medium text-slate-100">Ảnh hiện tại đã được thêm vào ngữ cảnh</p><p className="mt-0.5 text-[11px] text-slate-400">Agent có thể đề xuất và thực hiện thao tác chỉnh ảnh trong cuộc trò chuyện này.</p></div><span className="hidden rounded-lg bg-cyan-400/10 px-2 py-1 text-[10px] font-medium text-cyan-300 sm:block">Context active</span></div>}
        {messages.length === 0 && <div className="py-8 text-center"><div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-violet-400/20 bg-violet-500/10"><Wand2 className="h-6 w-6 text-violet-300" /></div><h3 className="text-base font-semibold text-white">Bạn muốn chỉnh ảnh như thế nào?</h3><p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-400">Hãy nói tự nhiên như đang làm việc với một designer. Agent sẽ phân tích ảnh, chọn công cụ phù hợp và trả kết quả trên canvas.</p><div className="mx-auto mt-5 flex max-w-xl flex-wrap justify-center gap-2">{quickPrompts.map((prompt) => <button key={prompt.label} type="button" disabled={isThinking} onClick={() => usePrompt(prompt)} title={prompt.fill ? 'Điền mẫu vào ô nhập để bạn gõ nốt' : 'Gửi ngay'} className="rounded-xl border border-slate-700 bg-slate-900/80 px-3 py-2 text-xs text-slate-300 transition hover:border-violet-400/50 hover:bg-violet-500/10 hover:text-violet-100 disabled:opacity-40">{prompt.label}</button>)}</div>
          {hasImage && geminiReady && <p className="mx-auto mt-4 max-w-md text-[11px] leading-5 text-slate-500">Mẹo: gõ “xoá cái đèn” hoặc “đổi chiếc ghế sang màu vàng”. Gemini tự khoanh vùng, bạn kiểm tra trên Canvas rồi mới chạy FLUX.3 Klein.</p>}</div>}
        {messages.map((item, index) => <article key={item.id || index} className={`flex gap-3 ${item.role === 'user' ? 'justify-end' : 'justify-start'}`}>
          {item.role === 'assistant' && <div className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-violet-500/90 to-cyan-500/90"><Bot className="h-4 w-4 text-white" /></div>}
          <div className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-6 shadow-sm ${item.role === 'user' ? 'rounded-tr-md bg-violet-600 text-white shadow-violet-950/30' : 'rounded-tl-md border border-slate-800 bg-slate-900/90 text-slate-200'}`}>
            {item.operation && <div className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-cyan-300"><Sparkles className="h-3 w-3" />{item.operation.replace(/_/g, ' ')}</div>}<div className="whitespace-pre-wrap break-words">{formatMessage(item.text)}</div>
            {item.outputImageUri && item.operation !== 'original' && <div className="mt-3 overflow-hidden rounded-xl border border-slate-700 bg-slate-950"><div className="flex items-center justify-between border-b border-slate-800 px-3 py-1.5 text-[10px] font-medium text-slate-400"><span>Kết quả chỉnh sửa</span><span className="text-emerald-300">Sẵn sàng</span></div><div className="canvas-checkerboard flex max-h-64 min-h-36 items-center justify-center overflow-hidden"><img src={item.outputImageUri} alt={`Kết quả ${(item.operation || 'ảnh').replace(/_/g, ' ')}`} className="max-h-64 max-w-full object-contain" /></div></div>}
            {item.suggestions && item.suggestions.length > 0 && index === messages.length - 1 && <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-700/70 pt-3">{item.suggestions.map((suggestion, suggestionIndex) => <button key={suggestionIndex} type="button" disabled={isThinking} title={suggestion.reason} onClick={() => onSend(`/apply ${suggestionIndex + 1}`)} className="rounded-lg border border-cyan-400/25 bg-cyan-400/10 px-2.5 py-1.5 text-xs text-cyan-100 transition hover:bg-cyan-400/20 disabled:opacity-40">{suggestion.label}</button>)}</div>}
            {item.options && item.options.length > 0 && <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Lựa chọn trả lời">{item.options.map((option) => <button key={option.label} type="button" disabled={isThinking || index !== messages.length - 1} onClick={() => pickOption(option)} className="rounded-full border border-violet-400/40 bg-violet-500/10 px-3 py-1.5 text-xs text-violet-100 transition hover:bg-violet-500/25 disabled:opacity-40">{option.label}</button>)}</div>}
            {item.role === 'assistant' && (item.source || item.note) && <p className="mt-2 text-[10px] text-slate-500">{[item.source ? SOURCE_LABELS[item.source] : '', item.note].filter(Boolean).join(' · ')}</p>}
            {item.role === 'assistant' && item.resumePlanId && <div className="mt-3 border-t border-slate-700/70 pt-3"><button type="button" disabled={isThinking} onClick={() => onSend(`/resume ${item.resumePlanId}`)} className="rounded-lg border border-cyan-400/30 bg-cyan-400/10 px-3 py-1.5 text-xs font-medium text-cyan-100 hover:bg-cyan-400/20 disabled:opacity-40">Tiếp tục từ bước chưa hoàn tất</button></div>}
          </div>
        </article>)}
        {runState.phase !== 'idle' && (
          <ToolRunCard runState={runState} onCancel={onCancelRun} />
        )}
        {isThinking && runState.phase === 'idle' && (
          <div className="flex items-center gap-3 self-start rounded-2xl rounded-tl-md border border-violet-400/20 bg-violet-500/[0.08] px-4 py-3 text-sm text-violet-200">
            <Loader2 className="h-4 w-4 animate-spin text-cyan-400" />
            <span>Agent đang phân tích và chuẩn bị thao tác...</span>
          </div>
        )}
        <div ref={bottomRef} />
      </div></div>

      <div className="shrink-0 border-t border-slate-800/90 bg-slate-950/40 px-4 py-4 sm:px-8"><div className="mx-auto max-w-4xl">
        {(contextItems.length > 0 || context?.waiting) && <div className="mb-2 flex flex-wrap gap-1.5 text-[11px]" role="status" aria-label="Copilot đang nhớ">{contextItems.map((item) => <span key={item} className="max-w-full truncate rounded-md bg-slate-800/80 px-2 py-0.5 text-slate-300">{item}</span>)}{context?.waiting && <span className="rounded-md bg-amber-400/15 px-2 py-0.5 text-amber-200">Đang chờ bạn trả lời</span>}</div>}
        {mention && <div className="mb-2 flex flex-wrap gap-1.5" role="group" aria-label="Chọn vùng">{regions.length === 0 ? <span className="text-[11px] text-slate-400">Chưa có vùng nào. Mở tab Chỉnh sửa, bấm FLUX.3 Box và kéo khung quanh vật.</span> : regions.map((region) => <button key={region.id} type="button" onClick={() => insertMention(region.id)} className="rounded-lg border border-violet-400/40 bg-violet-500/10 px-2 py-1 text-[11px] text-violet-100 hover:bg-violet-500/25">{`Vùng ${region.id.slice(1)}${region.description ? `: ${region.description}` : ''}`}</button>)}</div>}
        {hasImage && messages.length > 0 && !context?.waiting && <div className="mb-2 flex flex-wrap gap-1.5" aria-label="Gợi ý nhanh">{(context?.lastAction ? [...AFTER_ACTION_PROMPTS, ...FOLLOW_UP_PROMPTS.slice(0, 2)] : FOLLOW_UP_PROMPTS).map((prompt) => <button key={prompt.label} type="button" disabled={isThinking} onClick={() => usePrompt(prompt)} className="rounded-lg border border-slate-700 bg-slate-900/70 px-2 py-1 text-[11px] text-slate-300 transition hover:border-violet-400/50 hover:text-violet-100 disabled:opacity-40">{prompt.label}</button>)}</div>}
        {!hasImage && <button type="button" onClick={onOpenImage} className="mb-3 inline-flex items-center gap-2 rounded-lg border border-cyan-400/30 bg-cyan-400/10 px-3 py-2 text-xs font-medium text-cyan-100 transition hover:bg-cyan-400/20"><ImagePlus className="h-4 w-4" /> Thêm ảnh để bắt đầu</button>}
        <form onSubmit={(event) => { event.preventDefault(); send(); }} className="rounded-2xl border border-slate-700 bg-slate-900 p-2 shadow-xl shadow-black/10 transition focus-within:border-violet-400/70 focus-within:ring-2 focus-within:ring-violet-500/10"><div className="flex items-end gap-2"><button type="button" onClick={onOpenImage} title="Đổi hoặc thêm ảnh" className="mb-0.5 rounded-xl p-2 text-slate-400 transition hover:bg-slate-800 hover:text-cyan-300"><ImagePlus className="h-5 w-5" /></button><textarea ref={inputRef} value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.nativeEvent.isComposing || event.keyCode === 229) return; if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); send(); } }} rows={1} placeholder={hasImage ? 'Ví dụ: đổi màu cái ghế, xoá cái đèn, @vùng 1 thành chậu cây…' : 'Mô tả ảnh hoặc yêu cầu bạn muốn thực hiện...'} className="max-h-40 min-h-11 flex-1 resize-none bg-transparent py-2.5 text-sm text-white outline-none placeholder:text-slate-500" /><button type="button" title="Thêm tuỳ chọn" className="mb-0.5 rounded-xl p-2 text-slate-500 transition hover:bg-slate-800 hover:text-slate-300"><MoreHorizontal className="h-5 w-5" /></button><button type="submit" disabled={!draft.trim() || isThinking} aria-label="Gửi yêu cầu" className="mb-0.5 rounded-xl bg-violet-600 p-2.5 text-white shadow-lg shadow-violet-900/30 transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-40"><Send className="h-4 w-4" /></button></div></form>
        <p className="mt-2 text-center text-[10px] text-slate-500">Enter để gửi · Shift + Enter để xuống dòng · {activeSession?.messageCount || 0} tin nhắn trong phiên này</p>
      </div></div>
    </section>
  );
};
