import React, { useState } from 'react';
import {
  Sparkles,
  RefreshCw,
  Layers,
  Wand2,
  Code2,
  MessageSquare,
  Scissors,
  ZoomIn,
  Zap,
  Paintbrush,
  Palette,
  Image as ImageIcon,
  FileCode,
  FileText,
  Sliders,
  Download,
  FolderOpen,
  FolderArchive,
  Settings,
  Maximize2,
  Scan,
  Eye,
  PenTool,
  Plus,
  Pencil,
  Trash2,
  X
} from 'lucide-react';

export interface ModelItem {
  key: string;
  name: string;
  base_model?: string;
  type?: string;
  description?: string;
}

export interface GenerationSettings {
  width: number;
  height: number;
  steps: number;
  cfgScale: number;
  seed: number;
  randomSeed: boolean;
  imageCount: 1 | 2 | 3 | 4;
  /** local = InvokeAI/ComfyUI on this machine; cloud = Runware FLUX.1 schnell. */
  engine: 'local' | 'cloud';
}

export interface LastGenerationInfo {
  model?: string;
  latencyMs?: number;
  costUsd?: number;
  seed?: number;
}

export interface GenerationCandidate extends LastGenerationInfo {
  sessionId: string;
  dataUrl: string;
}

export type StudioTab = 'generate' | 'edit' | 'dev' | 'chat';

interface SettingsSidebarProps {
  isOnline: boolean;
  comfyOnline: boolean;
  serverUrl: string;
  models: ModelItem[];
  selectedModel: string;
  setSelectedModel: (modelKey: string) => void;
  settings: GenerationSettings;
  setSettings: React.Dispatch<React.SetStateAction<GenerationSettings>>;
  onGenerate: () => void;
  isGenerating: boolean;
  supportsGenerationCancellation: boolean;
  canCancelGeneration: boolean;
  onCancelGeneration: () => void;
  onRefreshModels: () => void;
  onPing: () => void;
  hasActiveImage: boolean;
  // New Unified Props
  activeTab: StudioTab;
  setActiveTab: (tab: StudioTab) => void;
  onApplyAction: (action: string, options?: any) => void;
  isProcessingAction: boolean;
  processingLabel: string;
  canCancelAction: boolean;
  onCancelAction: () => void;
  onOpenImage: () => void;
  // Chat Props
  sessions: Array<{ sessionId: string; title: string; updatedAt: number; messageCount: number }>;
  activeSessionId: string;
  onNewSession: () => void;
  onSwitchSession: (sessionId: string) => void;
  onRenameSession: (sessionId: string, title: string) => void;
  onDeleteSession: (sessionId: string) => void;
  // API Key Status
  hasApiKey?: boolean;
  apiKeyMasked?: string;
  lastGeneration?: LastGenerationInfo | null;
  generationCandidates?: GenerationCandidate[];
  onSelectGenerationCandidate?: (sessionId: string) => void;
  /** Vision LLM used by OCR, image-to-code and Copilot. */
  llmStatus?: { provider: string; hasKey: boolean };
  onBatchFolder?: () => void;
}

const RESOLUTION_PRESETS = [
  { label: '1:1 Square (512x512)', width: 512, height: 512 },
  { label: '1:1 SDXL (1024x1024)', width: 1024, height: 1024 },
  { label: '3:4 Portrait (512x768)', width: 512, height: 768 },
  { label: '4:3 Landscape (768x512)', width: 768, height: 512 },
  { label: '16:9 Banner (1024x576)', width: 1024, height: 576 },
];

type BadgeTone = 'model' | 'cloud' | 'basic' | 'warn';
interface ToolBadge { text: string; tone: BadgeTone }

const BADGE_CLASS: Record<BadgeTone, string> = {
  model: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  cloud: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  basic: 'bg-slate-700/40 text-slate-300 border-slate-600/60',
  warn: 'bg-amber-500/15 text-amber-300 border-amber-500/30'
};

const modeBadge = (mode: 'model' | 'cloud' | 'basic'): ToolBadge =>
  mode === 'model' ? { text: 'Model', tone: 'model' } : mode === 'cloud' ? { text: 'Cloud', tone: 'cloud' } : { text: 'Cơ bản', tone: 'basic' };

/** Collapsible tool section; keeps the long tool list scannable in a narrow sidebar. */
const ToolGroup: React.FC<{ title: string; icon: React.ReactNode; defaultOpen?: boolean; children: React.ReactNode }> = ({ title, icon, defaultOpen = false, children }) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="rounded-xl border border-slate-800 bg-slate-950/70">
      <button type="button" onClick={() => setOpen(value => !value)} aria-expanded={open}
        className="w-full flex items-center gap-1.5 px-2.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-900/60 rounded-xl">
        {icon}<span>{title}</span><span className="ml-auto text-slate-500 text-[10px]">{open ? '▾' : '▸'}</span>
      </button>
      {open && <div className="flex flex-col gap-1 px-1.5 pb-2">{children}</div>}
    </section>
  );
};

/** One-line tool button with a mode badge (what will run with the current setup). */
const ToolRow: React.FC<{ label: string; hint: string; badge: ToolBadge; disabled: boolean; onClick: () => void }> = ({ label, hint, badge, disabled, onClick }) => (
  <button type="button" onClick={onClick} disabled={disabled} title={hint}
    className="w-full flex items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-slate-800/70 disabled:opacity-50 disabled:hover:bg-transparent">
    <span className="min-w-0 text-[11px] font-medium text-slate-200 truncate">{label}</span>
    <span className={`ml-auto shrink-0 rounded border px-1.5 py-px text-[9px] font-semibold ${BADGE_CLASS[badge.tone]}`}>{badge.text}</span>
  </button>
);

export const SettingsSidebar: React.FC<SettingsSidebarProps> = ({
  isOnline,
  comfyOnline,
  serverUrl,
  models,
  selectedModel,
  setSelectedModel,
  settings,
  setSettings,
  onGenerate,
  isGenerating,
  supportsGenerationCancellation,
  canCancelGeneration,
  onCancelGeneration,
  onRefreshModels,
  onPing,
  hasActiveImage,
  activeTab,
  setActiveTab,
  onApplyAction,
  isProcessingAction,
  processingLabel,
  canCancelAction,
  onCancelAction,
  onOpenImage,
  sessions,
  activeSessionId,
  onNewSession,
  onSwitchSession,
  onRenameSession,
  onDeleteSession,
  hasApiKey,
  apiKeyMasked,
  lastGeneration,
  generationCandidates = [],
  onSelectGenerationCandidate,
  llmStatus = { provider: 'local', hasKey: false },
  onBatchFolder
}) => {
  const visionReady = (llmStatus.provider === 'gemini' || llmStatus.provider === 'openai') && llmStatus.hasKey;
  const visionBadge: ToolBadge = visionReady
    ? { text: llmStatus.provider === 'gemini' ? 'Gemini' : 'OpenAI', tone: 'cloud' }
    : { text: 'Cần key Gemini', tone: 'warn' };
  const [codeFramework, setCodeFramework] = useState('react-tailwind');
  const [compressFormat, setCompressFormat] = useState('webp');
  const [compressQuality, setCompressQuality] = useState(80);
  const [compressMaxWidth, setCompressMaxWidth] = useState(0);
  const [iconPlatform, setIconPlatform] = useState('web');
  const cloud = settings.engine === 'cloud';
  const toolDisabled = isProcessingAction || !hasActiveImage;
  const localReady = isOnline || comfyOnline;
  const canGenerate = cloud ? Boolean(hasApiKey) : localReady;
  const generateBlockedReason = cloud
    ? (hasApiKey ? '' : 'Cần Runware API key để sinh ảnh trên cloud.')
    : (localReady ? '' : 'Chưa có server local (InvokeAI/ComfyUI). Bật server hoặc chọn Cloud.');
  const [recolorSubject, setRecolorSubject] = useState('hair');
  const [recolorColor, setRecolorColor] = useState('cyan');
  const [selectedStyle, setSelectedStyle] = useState('anime');

  const randomizeSeed = () => {
    setSettings((prev) => ({
      ...prev,
      seed: Math.floor(Math.random() * 2147483647),
    }));
  };

  return (
    <aside className="w-[21rem] shrink-0 overflow-hidden h-full flex flex-col bg-slate-900 border-r border-slate-800 text-slate-200 select-none">
      {/* Studio Brand Header */}
      <div className="p-3 border-b border-slate-800 flex items-center justify-between bg-slate-950/40">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-indigo-500 via-purple-500 to-cyan-400 flex items-center justify-center shadow-lg shadow-indigo-500/20">
            <Sparkles className="w-4 h-4 text-white" />
          </div>
          <div>
            <h1 className="text-sm font-bold tracking-tight text-white flex items-center gap-1.5">
              Pixel Pilot
              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                PRO
              </span>
            </h1>
            <p className="text-[10px] text-slate-400">All-in-One Visual AI Assistant</p>
          </div>
        </div>

        <div className="flex items-center gap-1">
          {/* Cloud AI Key Status Pill */}
          <button
            onClick={() => onApplyAction('openApiKeyPrompt')}
            title={hasApiKey ? `Đã kết nối Runware AI Key: ${apiKeyMasked}` : 'Chưa cấu hình API Key (Bấm để nhập)'}
            className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium transition-colors border ${
              hasApiKey
                ? 'bg-purple-950/60 text-purple-300 border-purple-800/80 hover:bg-purple-900/60'
                : 'bg-slate-900 text-slate-400 border-slate-800 hover:bg-slate-800'
            }`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${hasApiKey ? 'bg-purple-400 animate-pulse' : 'bg-slate-500'}`} />
            {hasApiKey ? (apiKeyMasked || 'Cloud Key') : 'No Key'}
          </button>

          {/* Settings / API Key Button */}
          <button
            onClick={() => onApplyAction('openApiKeyPrompt')}
            title="Cấu hình API Key (Runware / AI)"
            className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition-colors border border-slate-800"
          >
            <Settings className="w-3 h-3" />
          </button>

          {/* Local GPU InvokeAI status pill */}
          <button
            onClick={onPing}
            title={`InvokeAI: ${isOnline ? 'đang chạy' : 'chưa chạy'} (${serverUrl}) · ComfyUI: ${comfyOnline ? 'đang chạy' : 'chưa chạy'} (127.0.0.1:8188)`}
            className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium transition-colors border ${
              isOnline || comfyOnline
                ? 'bg-emerald-950/60 text-emerald-400 border-emerald-800/80 hover:bg-emerald-900/60'
                : 'bg-rose-950/60 text-rose-400 border-rose-800/80 hover:bg-rose-900/60'
            }`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${isOnline || comfyOnline ? 'bg-emerald-400 animate-pulse' : 'bg-rose-500'}`} />
            {isOnline ? 'InvokeAI' : comfyOnline ? 'ComfyUI' : 'Offline'}
          </button>
        </div>
      </div>

      {/* Main Studio Navigation Tabs */}
      <div className="grid grid-cols-4 border-b border-slate-800 bg-slate-950/80 text-xs">
        <button
          onClick={() => setActiveTab('generate')}
          className={`py-2.5 flex flex-col items-center justify-center gap-1 font-medium transition-all border-b-2 ${
            activeTab === 'generate'
              ? 'text-indigo-400 border-indigo-500 bg-indigo-500/10'
              : 'text-slate-400 border-transparent hover:text-slate-200 hover:bg-slate-900'
          }`}
          title="Sinh ảnh mới từ văn bản"
        >
          <Sparkles className="w-4 h-4" />
          <span className="text-[10px]">Sinh ảnh</span>
        </button>

        <button
          onClick={() => setActiveTab('edit')}
          className={`py-2.5 flex flex-col items-center justify-center gap-1 font-medium transition-all border-b-2 ${
            activeTab === 'edit'
              ? 'text-purple-400 border-purple-500 bg-purple-500/10'
              : 'text-slate-400 border-transparent hover:text-slate-200 hover:bg-slate-900'
          }`}
          title="Bộ công cụ chỉnh sửa ảnh AI (Tách nền, Inpaint, Upscale...)"
        >
          <Wand2 className="w-4 h-4" />
          <span className="text-[10px]">Chỉnh sửa</span>
        </button>

        <button
          onClick={() => setActiveTab('dev')}
          className={`py-2.5 flex flex-col items-center justify-center gap-1 font-medium transition-all border-b-2 ${
            activeTab === 'dev'
              ? 'text-cyan-400 border-cyan-500 bg-cyan-500/10'
              : 'text-slate-400 border-transparent hover:text-slate-200 hover:bg-slate-900'
          }`}
          title="Tiện ích Code, OCR, Nén ảnh"
        >
          <Code2 className="w-4 h-4" />
          <span className="text-[10px]">Dev Tools</span>
        </button>

        <button
          onClick={() => setActiveTab('chat')}
          className={`py-2.5 flex flex-col items-center justify-center gap-1 font-medium transition-all border-b-2 ${
            activeTab === 'chat'
              ? 'text-emerald-400 border-emerald-500 bg-emerald-500/10'
              : 'text-slate-400 border-transparent hover:text-slate-200 hover:bg-slate-900'
          }`}
          title="Trò chuyện và điều khiển AI bằng câu lệnh tự nhiên"
        >
          <MessageSquare className="w-4 h-4" />
          <span className="text-[10px]">Copilot</span>
        </button>
      </div>

      {/* Tab Contents Area */}
      <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-4">
        {/* Quick Open Image Button across all tabs */}
        {!hasActiveImage && activeTab !== 'generate' && (
          <div className="p-3 bg-indigo-950/30 border border-indigo-800/40 rounded-xl text-center flex flex-col items-center gap-2">
            <p className="text-xs text-indigo-200">Chưa có ảnh trên Canvas</p>
            <button
              onClick={onOpenImage}
              className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-medium flex items-center gap-1.5 shadow transition-colors"
            >
              <FolderOpen className="w-3.5 h-3.5" /> Mở ảnh từ máy tính
            </button>
          </div>
        )}

        {/* ========================================================================= */}
        {/* TAB 1: SINH ẢNH AI (TEXT-TO-IMAGE)                                        */}
        {/* ========================================================================= */}
        {activeTab === 'generate' && (
          <div className="flex flex-col gap-4 animate-in fade-in duration-200">
            {/* Engine */}
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-slate-300">Engine</span>
              <div role="radiogroup" aria-label="Engine sinh ảnh" className="grid grid-cols-2 gap-1.5">
                {([
                  ['local', 'Local', isOnline ? 'InvokeAI sẵn sàng' : comfyOnline ? 'ComfyUI sẵn sàng' : 'Chưa bật server', localReady],
                  ['cloud', 'Cloud · Runware', hasApiKey ? 'FLUX.1 schnell ≈ $0.001/ảnh' : 'Chưa có API key', Boolean(hasApiKey)]
                ] as const).map(([value, label, status, ready]) => (
                  <button key={value} type="button" role="radio" aria-checked={settings.engine === value}
                    onClick={() => setSettings(prev => ({ ...prev, engine: value, steps: value === 'cloud' ? 4 : Math.max(prev.steps, 20) }))}
                    className={`px-2 py-1.5 rounded-lg border text-left transition-all ${settings.engine === value ? 'bg-indigo-600/20 border-indigo-500 text-indigo-100' : 'bg-slate-950 border-slate-800 text-slate-400 hover:bg-slate-800'}`}>
                    <span className="block text-[11px] font-semibold">{label}</span>
                    <span className="flex items-center gap-1 text-[10px]">
                      <span className={`w-1.5 h-1.5 rounded-full ${ready ? 'bg-emerald-400' : 'bg-slate-600'}`} />{status}
                    </span>
                  </button>
                ))}
              </div>
              {!cloud && !isOnline && comfyOnline && (
                <p className="text-[10px] text-slate-500">ComfyUI local dùng SD 1.5 (tối ưu 512px). Cần ảnh lớn hoặc nhanh hơn thì chọn Cloud.</p>
              )}
            </div>

            {/* Model Selection */}
            {!cloud && <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-300">
                <span className="flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-indigo-400" />
                  Diffusion Model
                </span>
                <button
                  onClick={onRefreshModels}
                  title="Tải lại danh sách models"
                  className="text-slate-400 hover:text-white p-1 rounded hover:bg-slate-800 transition-colors"
                >
                  <RefreshCw className="w-3 h-3" />
                </button>
              </div>

              <select
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700/80 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
              >
                {models.length > 0 ? (
                  models.map((m) => (
                    <option key={m.key} value={m.key}>
                      {m.name} ({m.base_model || 'sd-1'})
                    </option>
                  ))
                ) : (
                  <option value="">{comfyOnline ? 'Stable Diffusion 1.5 (ComfyUI, tối đa 512px)' : 'Không tìm thấy model (Bật ComfyUI hoặc InvokeAI)'}</option>
                )}
              </select>
            </div>}

            {/* Dimension Selection */}
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-slate-300">Kích thước & Tỉ lệ</span>
              <div className="grid grid-cols-2 gap-1.5">
                {RESOLUTION_PRESETS.map((preset) => {
                  const isSelected = settings.width === preset.width && settings.height === preset.height;
                  return (
                    <button
                      key={preset.label}
                      onClick={() => setSettings((prev) => ({ ...prev, width: preset.width, height: preset.height }))}
                      className={`px-2 py-1.5 text-[11px] rounded-lg border text-left font-medium transition-all ${
                        isSelected
                          ? 'bg-indigo-600/20 border-indigo-500 text-indigo-200 shadow-sm'
                          : 'bg-slate-950 border-slate-800 text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Steps & CFG */}
            <div className="flex flex-col gap-3 p-3 bg-slate-950/60 rounded-xl border border-slate-800/80">
              <div className="flex flex-col gap-1">
                <div className="flex justify-between text-xs text-slate-300">
                  <span>Sampling Steps</span>
                  <span className="font-mono text-indigo-400">{settings.steps}</span>
                </div>
                <input
                  type="range"
                  min={cloud ? 1 : 10}
                  max={cloud ? 8 : 50}
                  value={settings.steps}
                  onChange={(e) => setSettings((prev) => ({ ...prev, steps: Number(e.target.value) }))}
                  className="accent-indigo-500 cursor-pointer h-1.5 bg-slate-800 rounded-lg"
                />
              </div>

              {!cloud && <div className="flex flex-col gap-1">
                <div className="flex justify-between text-xs text-slate-300">
                  <span>CFG Scale</span>
                  <span className="font-mono text-indigo-400">{settings.cfgScale}</span>
                </div>
                <input
                  type="range"
                  min="1"
                  max="20"
                  step="0.5"
                  value={settings.cfgScale}
                  onChange={(e) => setSettings((prev) => ({ ...prev, cfgScale: Number(e.target.value) }))}
                  className="accent-indigo-500 cursor-pointer h-1.5 bg-slate-800 rounded-lg"
                />
              </div>}

              <div className="flex items-center justify-between gap-2 text-xs text-slate-300 pt-1">
                <span>Seed: <span className="font-mono text-slate-400">{settings.seed}</span></span>
                <label className="ml-auto flex items-center gap-1 text-[10px] text-slate-400" title="Giữ nguyên seed để sinh lại cùng bố cục khi đổi prompt">
                  <input type="checkbox" checked={!settings.randomSeed}
                    onChange={event => setSettings(prev => ({ ...prev, randomSeed: !event.target.checked }))} className="accent-indigo-500" />
                  Giữ seed
                </label>
                <button
                  onClick={randomizeSeed}
                  className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[10px] transition-colors"
                >
                  Random
                </button>
              </div>
              <div className="flex items-center justify-between gap-2 text-xs text-slate-300 pt-1">
                <label htmlFor="generation-image-count">Số ảnh</label>
                <select id="generation-image-count" value={settings.imageCount}
                  onChange={event => setSettings(prev => ({ ...prev, imageCount: Number(event.target.value) as 1 | 2 | 3 | 4 }))}
                  className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-200">
                  {[1, 2, 3, 4].map(count => <option key={count} value={count}>{count}</option>)}
                </select>
              </div>
              {settings.imageCount > 1 && (
                <p className="text-[10px] text-slate-500">Seed tăng 1 cho mỗi ảnh; {cloud
                  ? `cloud ước tính khoảng $${(settings.imageCount * 0.001).toFixed(3)} và xác nhận từng ảnh`
                  : 'local chạy lần lượt'}.</p>
              )}
            </div>

            {/* Action Buttons */}
            <button
              onClick={onGenerate}
              disabled={isGenerating || !canGenerate}
              title={generateBlockedReason || undefined}
              className="w-full py-2.5 rounded-xl bg-gradient-to-r from-indigo-500 via-indigo-600 to-cyan-500 hover:from-indigo-600 hover:to-cyan-600 font-semibold text-xs text-white shadow-lg shadow-indigo-500/25 disabled:opacity-50 flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
            >
              <Sparkles className="w-4 h-4" />
              {isGenerating ? (cloud ? 'Đang sinh ảnh trên Runware...' : 'Đang sinh ảnh GPU...') : cloud ? 'Sinh ảnh trên cloud' : 'Sinh ảnh mới (Generate)'}
            </button>
            {generateBlockedReason && !isGenerating && (
              <p className="text-[10px] text-amber-300/90 -mt-2">{generateBlockedReason}</p>
            )}
            {lastGeneration && !isGenerating && (
              <div aria-label="Kết quả sinh ảnh gần nhất" className="rounded-xl border border-slate-800 bg-slate-950/60 p-2.5 text-[11px] text-slate-400 flex flex-col gap-1.5">
                <span className="text-slate-300 font-semibold truncate" title={lastGeneration.model}>{lastGeneration.model || 'Ảnh vừa sinh'}</span>
                <span className="font-mono">
                  {lastGeneration.latencyMs !== undefined ? `${(lastGeneration.latencyMs / 1000).toFixed(1)}s` : ''}
                  {lastGeneration.costUsd !== undefined ? ` · $${lastGeneration.costUsd.toFixed(4)}` : ''}
                  {lastGeneration.seed !== undefined ? ` · seed ${lastGeneration.seed}` : ''}
                </span>
                <div className="flex gap-1.5">
                  {lastGeneration.seed !== undefined && (
                    <button type="button" onClick={() => setSettings(prev => ({ ...prev, seed: lastGeneration.seed!, randomSeed: false }))}
                      className="flex-1 rounded-lg border border-slate-700 px-2 py-1 hover:bg-slate-800 text-slate-300">Dùng lại seed</button>
                  )}
                  {hasActiveImage && (
                    <button type="button" onClick={() => setActiveTab('edit')}
                      className="flex-1 rounded-lg bg-purple-600/80 hover:bg-purple-500 px-2 py-1 text-white font-semibold">Chỉnh sửa ảnh này →</button>
                  )}
                </div>
              </div>
            )}
            {generationCandidates.length > 0 && !isGenerating && (
              <div aria-label="Các ảnh vừa sinh" className="grid grid-cols-2 gap-2">
                <span className="col-span-2 text-[11px] font-semibold text-slate-300">Chọn ảnh để chỉnh sửa</span>
                {generationCandidates.map((candidate, index) => (
                  <button key={candidate.sessionId} type="button" title={`Chọn ảnh ${index + 1} để chỉnh sửa`} onClick={() => onSelectGenerationCandidate?.(candidate.sessionId)}
                    className="overflow-hidden rounded-lg border border-slate-700 bg-slate-900 text-left hover:border-indigo-400">
                    <img src={candidate.dataUrl} alt={`Ảnh sinh ${index + 1}`} className="h-20 w-full object-cover" />
                    <span className="block truncate px-1.5 py-1 text-[10px] text-slate-300">Ảnh {index + 1} · seed {candidate.seed ?? '?'}</span>
                  </button>
                ))}
              </div>
            )}
            {isGenerating && supportsGenerationCancellation && (
              <button
                onClick={onCancelGeneration}
                disabled={!canCancelGeneration}
                className="w-full py-2 rounded-xl border border-rose-500/50 text-rose-300 text-xs font-semibold disabled:opacity-50"
              >
                {canCancelGeneration ? 'Hủy tạo ảnh' : 'Đang hoàn tất yêu cầu...'}
              </button>
            )}
          </div>
        )}

        {/* ========================================================================= */}
        {/* TAB 2: CHỈNH SỬA AI (AI EDIT STUDIO)                                     */}
        {/* ========================================================================= */}
        {activeTab === 'edit' && (
          <div className="flex flex-col gap-2 animate-in fade-in duration-200">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Công cụ chỉnh sửa ảnh</span>
              <span className="text-[9px] text-slate-500" title="Huy hiệu cho biết công cụ dự kiến chạy bằng gì với cấu hình hiện tại. Kết quả thật luôn ghi rõ trong lịch sử.">
                ComfyUI {comfyOnline ? '●' : '○'} · Runware {hasApiKey ? '●' : '○'}
              </span>
            </div>
            {!hasActiveImage && (
              <button type="button" onClick={onOpenImage}
                className="rounded-lg border border-dashed border-slate-700 px-3 py-2 text-[11px] text-slate-400 hover:bg-slate-900 hover:text-slate-200">
                Mở một ảnh để bắt đầu chỉnh sửa
              </button>
            )}

            <ToolGroup title="Cơ bản" icon={<Scissors className="w-3.5 h-3.5 text-rose-400" />} defaultOpen>
              <ToolRow label="Tách nền" hint="BiRefNet/RMBG khi có model; nếu không tách màu nền" badge={modeBadge(comfyOnline ? 'model' : hasApiKey ? 'cloud' : 'basic')}
                disabled={toolDisabled} onClick={() => onApplyAction('removeBackground')} />
              <ToolRow label="Phóng to 2x" hint="Model hoặc Lanczos3 + làm nét" badge={modeBadge(comfyOnline ? 'model' : hasApiKey ? 'cloud' : 'basic')}
                disabled={toolDisabled} onClick={() => onApplyAction('upscale', { factor: 2 })} />
              <ToolRow label="Phóng to 4x" hint="Model hoặc Lanczos3 + làm nét" badge={modeBadge(comfyOnline ? 'model' : hasApiKey ? 'cloud' : 'basic')}
                disabled={toolDisabled} onClick={() => onApplyAction('upscale', { factor: 4 })} />
              <ToolRow label="Tăng nét & tương phản" hint="Runware nếu có key; nếu không bộ lọc Sharp" badge={modeBadge(hasApiKey ? 'cloud' : 'basic')}
                disabled={toolDisabled} onClick={() => onApplyAction('enhance', { type: 'clarity' })} />
            </ToolGroup>

            <ToolGroup title="Vùng chọn" icon={<Paintbrush className="w-3.5 h-3.5 text-violet-400" />} defaultOpen>
              <p className="text-[10px] leading-4 text-slate-400 px-1">
                Trên Canvas: <b className="text-slate-300">Brush (B)</b> tô mask rồi bấm Inpaint để xoá/sửa vùng;
                {' '}<b className="text-slate-300">FLUX.3 Box (X)</b> khoanh tối đa 5 vùng để sửa, di chuyển hoặc xoá đối tượng
                — gõ tên đối tượng để Gemini tự khoanh vùng. Khoảng 10 giây, khoảng $0.004 một lần với ảnh 1024px; nếu Runware chặn FLUX.3 thì dùng nút Inpaint.
              </p>
            </ToolGroup>

            <ToolGroup title="Màu & phong cách" icon={<Palette className="w-3.5 h-3.5 text-pink-400" />}>
              <div className="flex items-center gap-1.5 px-1">
                <select aria-label="Vùng đổi màu" value={recolorSubject} onChange={(e) => setRecolorSubject(e.target.value)}
                  className="flex-1 min-w-0 bg-slate-900 border border-slate-700 rounded-lg p-1 text-[11px] text-slate-200">
                  <option value="clothes">Trang phục</option>
                  <option value="hair">Mái tóc</option>
                  <option value="background">Phông nền</option>
                  <option value="object">Chi tiết vật thể</option>
                </select>
                <select aria-label="Màu mới" value={recolorColor} onChange={(e) => setRecolorColor(e.target.value)}
                  className="flex-1 min-w-0 bg-slate-900 border border-slate-700 rounded-lg p-1 text-[11px] text-slate-200">
                  <option value="purple">Tím khói</option>
                  <option value="cyan">Xanh da trời</option>
                  <option value="blonde">Vàng bạch kim</option>
                  <option value="red">Đỏ ruby</option>
                  <option value="green">Xanh ngọc</option>
                  <option value="black">Đen tuyền</option>
                </select>
              </div>
              <ToolRow label="Đổi màu chọn lọc" hint="Cần Python ONNX + ComfyUI để tách đúng vùng" badge={comfyOnline ? modeBadge('model') : { text: 'Cần ComfyUI', tone: 'warn' }}
                disabled={toolDisabled} onClick={() => onApplyAction('recolor', { subject: recolorSubject, color: recolorColor })} />
              <div className="flex items-center gap-1.5 px-1 pt-1">
                <select aria-label="Phong cách" value={selectedStyle} onChange={(e) => setSelectedStyle(e.target.value)}
                  className="flex-1 min-w-0 bg-slate-900 border border-slate-700 rounded-lg p-1 text-[11px] text-slate-200">
                  <option value="anime">Minh họa anime</option>
                  <option value="pixar">Hoạt hình 3D</option>
                  <option value="cyberpunk">Cyberpunk neon</option>
                  <option value="sketch">Phác thảo bút chì</option>
                  <option value="pixel">Pixel art 16-bit</option>
                </select>
              </div>
              <ToolRow label="Chuyển phong cách" hint="Diffusion img2img khi có model; nếu không bộ lọc màu" badge={modeBadge(comfyOnline ? 'model' : 'basic')}
                disabled={toolDisabled} onClick={() => onApplyAction('styleTransfer', { style: selectedStyle })} />
              <div className="grid grid-cols-3 gap-1 px-1 pt-1">
                {([['all', '4 hướng'], ['horizontal', 'Ngang'], ['vertical', 'Dọc']] as const).map(([direction, label]) => (
                  <button key={direction} type="button" onClick={() => onApplyAction('extend', { direction })} disabled={toolDisabled}
                    title={comfyOnline ? 'Mở rộng khung bằng outpaint model' : 'Mở rộng khung bằng viền màu (cơ bản)'}
                    className="py-1 rounded-md bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[10px] text-slate-200 disabled:opacity-50">
                    Mở rộng {label}
                  </button>
                ))}
              </div>
            </ToolGroup>

            <ToolGroup title="Phân tích & chuyển đổi" icon={<Scan className="w-3.5 h-3.5 text-cyan-400" />}>
              <ToolRow label="Dò biên" hint="ComfyUI Canny hoặc Sobel" badge={modeBadge(comfyOnline ? 'model' : 'basic')}
                disabled={toolDisabled} onClick={() => onApplyAction('canny')} />
              <ToolRow label="Nét vẽ lineart" hint="Trích xuất đường nét" badge={modeBadge(comfyOnline ? 'model' : 'basic')}
                disabled={toolDisabled} onClick={() => onApplyAction('lineart')} />
              <ToolRow label="Ảnh độ sâu" hint="Depth model hoặc ước lượng theo độ sáng" badge={modeBadge(comfyOnline ? 'model' : 'basic')}
                disabled={toolDisabled} onClick={() => onApplyAction('depth')} />
              <ToolRow label="Mặt nạ chủ thể" hint="Model tách nền hoặc tách màu" badge={modeBadge(comfyOnline ? 'model' : 'basic')}
                disabled={toolDisabled} onClick={() => onApplyAction('mask')} />
              <ToolRow label="Mô tả ảnh" hint="Florence-2 khi có; nếu không chỉ đọc metadata" badge={comfyOnline ? modeBadge('model') : { text: 'Metadata', tone: 'basic' }}
                disabled={toolDisabled} onClick={() => onApplyAction('caption')} />
              <ToolRow label="Tạo SVG" hint="Lượng tử hoá màu; chưa phải tracing đường nét" badge={modeBadge('basic')}
                disabled={toolDisabled} onClick={() => onApplyAction('vectorize')} />
            </ToolGroup>
          </div>
        )}

        {/* ========================================================================= */}
        {/* TAB 3: TIỆN ÍCH LẬP TRÌNH (DEV TOOLS)                                    */}
        {/* ========================================================================= */}
        {activeTab === 'dev' && (
          <div className="flex flex-col gap-2 animate-in fade-in duration-200">
            <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Tiện ích cho lập trình viên</span>
            {!hasActiveImage && (
              <button type="button" onClick={onOpenImage}
                className="rounded-lg border border-dashed border-slate-700 px-3 py-2 text-[11px] text-slate-400 hover:bg-slate-900 hover:text-slate-200">
                Mở một ảnh để dùng các tiện ích
              </button>
            )}

            <ToolGroup title="Tối ưu ảnh cho web" icon={<FolderArchive className="w-3.5 h-3.5 text-emerald-400" />} defaultOpen>
              <div className="grid grid-cols-2 gap-1.5 px-1">
                <select aria-label="Định dạng nén" value={compressFormat} onChange={e => setCompressFormat(e.target.value)}
                  className="bg-slate-900 border border-slate-700 rounded-lg p-1 text-[11px] text-slate-200">
                  <option value="webp">WebP</option>
                  <option value="avif">AVIF</option>
                  <option value="jpeg">JPEG</option>
                  <option value="png">PNG</option>
                </select>
                <select aria-label="Chiều rộng tối đa" value={compressMaxWidth} onChange={e => setCompressMaxWidth(Number(e.target.value))}
                  className="bg-slate-900 border border-slate-700 rounded-lg p-1 text-[11px] text-slate-200">
                  <option value={0}>Giữ kích thước</option>
                  <option value={1920}>Tối đa 1920px</option>
                  <option value={1280}>Tối đa 1280px</option>
                  <option value={800}>Tối đa 800px</option>
                </select>
              </div>
              <label className="flex items-center gap-2 px-1 text-[10px] text-slate-400">
                Chất lượng
                <input type="range" min={40} max={100} value={compressQuality} onChange={e => setCompressQuality(Number(e.target.value))}
                  aria-label="Chất lượng nén" className="flex-1 accent-emerald-500 h-1" />
                <span className="font-mono text-slate-300 w-7 text-right">{compressQuality}</span>
              </label>
              <ToolRow label="Nén & lưu vào assets/" hint="Hiện dung lượng trước → sau sau khi nén" badge={{ text: 'Local', tone: 'model' }}
                disabled={toolDisabled}
                onClick={() => onApplyAction('compress', { format: compressFormat, quality: compressQuality, ...(compressMaxWidth ? { maxWidth: compressMaxWidth } : {}) })} />
            </ToolGroup>

            <ToolGroup title="Bộ icon ứng dụng" icon={<ImageIcon className="w-3.5 h-3.5 text-indigo-400" />} defaultOpen>
              <div className="px-1">
                <select aria-label="Nền tảng icon" value={iconPlatform} onChange={e => setIconPlatform(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg p-1 text-[11px] text-slate-200">
                  <option value="web">Web / PWA — favicon.ico, manifest, thẻ head</option>
                  <option value="android">Android — mipmap mdpi → xxxhdpi</option>
                  <option value="ios">iOS — AppIcon.appiconset + Contents.json</option>
                  <option value="all">Tất cả nền tảng</option>
                </select>
              </div>
              <ToolRow label="Xuất bộ icon" hint="Ghi vào assets/pixel_pilot_icons_…; bộ Web có nút chèn thẻ <head>" badge={{ text: 'Local', tone: 'model' }}
                disabled={toolDisabled} onClick={() => onApplyAction('exportIcons', { platform: iconPlatform })} />
            </ToolGroup>

            <ToolGroup title="Ảnh → mã nguồn & chữ" icon={<Code2 className="w-3.5 h-3.5 text-cyan-400" />} defaultOpen>
              <div className="px-1">
                <select aria-label="Framework sinh mã" value={codeFramework} onChange={e => setCodeFramework(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg p-1 text-[11px] text-slate-200">
                  <option value="react-tailwind">React + Tailwind (.tsx)</option>
                  <option value="html-tailwind">HTML + Tailwind</option>
                  <option value="html-css">HTML + CSS thuần</option>
                  <option value="vue-tailwind">Vue + Tailwind</option>
                </select>
              </div>
              <ToolRow label="Image to Code" hint="Chuyển ảnh chụp giao diện/mockup thành mã, mở trong editor" badge={visionBadge}
                disabled={toolDisabled} onClick={() => onApplyAction('imageToCode', { framework: codeFramework })} />
              <ToolRow label="Trích xuất chữ (OCR)" hint="Mở văn bản trong editor bên cạnh và copy vào clipboard" badge={visionBadge}
                disabled={toolDisabled} onClick={() => onApplyAction('ocr')} />
              {!visionReady && (
                <button type="button" onClick={() => onApplyAction('openApiKeyPrompt')}
                  className="mx-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[10px] text-amber-200 hover:bg-amber-500/20">
                  OCR và Image→Code cần Gemini API key (miễn phí tại Google AI Studio) — thêm GEMINI_API_KEY vào .env hoặc bấm để nhập
                </button>
              )}
            </ToolGroup>

            <ToolGroup title="Xử lý hàng loạt" icon={<FolderOpen className="w-3.5 h-3.5 text-amber-400" />}>
              <ToolRow label="Chọn thư mục ảnh…" hint="Tách nền / phóng to cả thư mục, có thanh tiến độ, hủy và manifest JSON" badge={modeBadge(comfyOnline ? 'model' : hasApiKey ? 'cloud' : 'basic')}
                disabled={isProcessingAction || !onBatchFolder} onClick={() => onBatchFolder?.()} />
            </ToolGroup>
          </div>
        )}

        {/* ========================================================================= */}
        {/* TAB 4: TRỢ LÝ AI COPILOT (CHAT AGENT)                                     */}
        {/* ========================================================================= */}
        {activeTab === 'chat' && (
          <div className="rounded-xl border border-violet-500/20 bg-gradient-to-br from-violet-500/10 to-cyan-500/5 p-3 text-xs animate-in fade-in duration-200">
            <div className="flex items-center gap-2 text-violet-200"><Sparkles className="h-4 w-4 text-cyan-300" /><span className="font-semibold">Agent chỉnh ảnh theo ngữ cảnh</span></div>
            <p className="mt-2 leading-5 text-slate-400">Mô tả kết quả bạn muốn bằng ngôn ngữ tự nhiên. Agent sẽ tự chọn công cụ và lưu lịch sử thao tác theo từng phiên.</p>
            <button type="button" onClick={onNewSession} className="mt-3 w-full rounded-lg border border-violet-400/30 bg-violet-500/10 px-2 py-1.5 text-[11px] font-medium text-violet-200 hover:bg-violet-500/20">Bắt đầu phiên chỉnh ảnh mới</button>
          </div>
        )}

        {/* Action In Progress Banner */}
        {isProcessingAction && (
          <div className="p-2.5 rounded-xl bg-purple-950/60 border border-purple-800/80 text-xs text-purple-200 flex items-center gap-2 animate-pulse">
            <Sparkles className="w-4 h-4 animate-spin text-purple-400" />
            <span>{processingLabel || 'Đang thực hiện tác vụ AI...'}</span>
            {canCancelAction && <button type="button" onClick={onCancelAction} className="ml-auto rounded border border-red-500/40 px-2 py-1 text-red-200 hover:bg-red-500/20" aria-label="Hủy thao tác ảnh"><X className="h-3.5 w-3.5" /></button>}
          </div>
        )}
      </div>
    </aside>
  );
};
