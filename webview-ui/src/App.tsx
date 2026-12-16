import React, { useState, useEffect, useReducer, useRef } from 'react';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';
import {
  SettingsSidebar,
  ModelItem,
  GenerationSettings,
  GenerationCandidate,
  LastGenerationInfo,
  StudioTab
} from './components/SettingsSidebar';
import { PromptInput } from './components/PromptInput';
import { Canvas } from './components/Canvas';
import type { FluxProposal, RegionDraft } from './components/FluxRegionEditor';
import { CopilotChat, type CopilotContext, type CopilotSource } from './components/CopilotChat';
import { ConfirmationDialog, ConfirmationDetails } from './components/copilot/ConfirmationDialog';
import { CompareView } from './components/copilot/CompareView';
import { vscode } from './utils/vscode';
import { initialRunState, runReducer } from './state/runReducer';
import { appendGenerationCandidate } from '../../src/shared/generationBatch';

interface ChatMessage {
  id?: string;
  role: 'user' | 'assistant';
  text: string;
  thought?: string;
  operation?: string;
  outputImageUri?: string;
  suggestions?: Array<{ label: string; reason: string }>;
  resumePlanId?: string;
  options?: Array<{ label: string; value: string }>;
  source?: CopilotSource;
  note?: string;
}

interface ToastState {
  kind: 'success' | 'error' | 'info';
  message: string;
  /** Optional next step offered by the Host's friendly error mapping. */
  action?: 'openApiKeyPrompt' | 'diagnoseSetup' | 'useInpaintFallback';
  actionLabel?: string;
}

interface ConfirmationState extends ConfirmationDetails {
  token: string;
  provider: string;
  purpose: string;
  costEstimate?: string;
  isCloud?: boolean;
}

interface ChatSessionSummary {
  sessionId: string;
  title: string;
  updatedAt: number;
  messageCount: number;
}

interface HistoryNodeSummary {
  nodeId: string;
  parentId?: string;
  operation: string;
  operationLabel: string;
  timestamp: number;
  outputImageUri?: string;
}

interface GenerationBatch {
  initialSessionId: string;
  prompt: string;
  model: ModelItem | string;
  options: Record<string, unknown>;
  total: number;
  candidates: GenerationCandidate[];
}

const CANCELABLE_CANVAS_ACTIONS = new Set([
  'removeBackground', 'upscale', 'enhance', 'mask', 'canny', 'edgeDetection',
  'lineart', 'lineExtraction', 'depth', 'extend', 'recolor', 'styleTransfer',
  'vectorize', 'inpaint', 'fluxBoxEdit'
]);

export const App: React.FC = () => {
  // Navigation State
  const [activeTab, setActiveTab] = useState<StudioTab>('generate');

  // Connection state
  const [isOnline, setIsOnline] = useState<boolean>(false);
  const [comfyOnline, setComfyOnline] = useState<boolean>(false);
  const [serverUrl, setServerUrl] = useState<string>('http://127.0.0.1:9090');

  // Models state
  const [models, setModels] = useState<ModelItem[]>([]);
  const [selectedModel, setSelectedModel] = useState<string>('');

  // Prompt state
  const [prompt, setPrompt] = useState<string>('');
  const [negativePrompt, setNegativePrompt] = useState<string>('');
  const [promptHistory, setPromptHistory] = useState<string[]>(() => {
    const saved = vscode.getState()?.promptHistory;
    return Array.isArray(saved) ? saved.filter((item: unknown): item is string => typeof item === 'string').slice(0, 10) : [];
  });

  // Generation settings
  const [settings, setSettings] = useState<GenerationSettings>({
    width: 512,
    height: 512,
    steps: 25,
    cfgScale: 7.5,
    seed: Math.floor(Math.random() * 1000000),
    randomSeed: true,
    imageCount: 1,
    engine: 'local'
  });
  const [lastGeneration, setLastGeneration] = useState<LastGenerationInfo | null>(null);
  const [generationCandidates, setGenerationCandidates] = useState<GenerationCandidate[]>([]);
  const [llmStatus, setLlmStatus] = useState<{ provider: string; hasKey: boolean }>({ provider: 'local', hasKey: false });

  // Generation status
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [progressStatus, setProgressStatus] = useState<string>('');
  const [progressPercentage, setProgressPercentage] = useState<number | undefined>(undefined);
  const [canCancelGeneration, setCanCancelGeneration] = useState<boolean>(false);
  const activeGenerationRequestRef = useRef<string | null>(null);
  const generationBatchRef = useRef<GenerationBatch | null>(null);

  // Action processing status (Edit & Dev Tools)
  const [isProcessingAction, setIsProcessingAction] = useState<boolean>(false);
  const [processingLabel, setProcessingLabel] = useState<string>('');
  const [cancelableActionId, setCancelableActionId] = useState<string | null>(null);
  const activeActionRequestRef = useRef<string | null>(null);

  // Active Image & Saved path
  const [currentImageUrl, setCurrentImageUrl] = useState<string | null>(null);
  const [savedPath, setSavedPath] = useState<string | undefined>(undefined);
  const [snippetInserted, setSnippetInserted] = useState<boolean>(false);

  // Copilot Chat State
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [isChatThinking, setIsChatThinking] = useState<boolean>(false);
  const [chatRun, dispatchChatRun] = useReducer(runReducer, initialRunState);
  const [sessions, setSessions] = useState<ChatSessionSummary[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string>('');
  const [history, setHistory] = useState<HistoryNodeSummary[]>([]);
  const [currentNodeId, setCurrentNodeId] = useState<string>('');
  const activeSessionIdRef = useRef('');
  const currentNodeIdRef = useRef('');

  // Cloud AI Key status
  const [hasApiKey, setHasApiKey] = useState<boolean>(false);
  const [apiKeyMasked, setApiKeyMasked] = useState<string>('');
  const [toast, setToast] = useState<ToastState | null>(null);
  // Runware refuses BFL FLUX.3 models until the account has paid; remembered for this webview session.
  const [fluxExternalBlocked, setFluxExternalBlocked] = useState(false);
  const [inpaintFallbackSignal, setInpaintFallbackSignal] = useState(0);
  const [fluxProposal, setFluxProposal] = useState<FluxProposal | null>(null);
  // The Canvas unmounts when the tab changes, so the drawn regions live here too.
  const [regionDraft, setRegionDraft] = useState<RegionDraft | null>(null);
  const [copilotContext, setCopilotContext] = useState<CopilotContext | null>(null);
  const [confirmation, setConfirmation] = useState<ConfirmationState | null>(null);
  const [previewState, setPreviewState] = useState<{
    previewUrl: string;
    originalUrl: string;
    operationLabel?: string;
    planId?: string;
  } | null>(null);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), toast.kind === 'error' ? 7000 : 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Handle messages from Extension Host
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      const message = event.data;
      if (!message || (!message.command && !message.type)) return;

      const cmd = message.command || message.type;
      const isForeignActionEvent = () => activeActionRequestRef.current
        ? message.requestId !== activeActionRequestRef.current
        : Boolean(message.requestId);
      const isForeignGenerationEvent = () => vscode.isBrowserDemo() ? false
        : activeGenerationRequestRef.current
          ? message.requestId !== activeGenerationRequestRef.current
          : Boolean(message.requestId);

      switch (cmd) {
        case 'pingResult':
          setIsOnline(message.isOnline);
          setComfyOnline(Boolean(message.comfyOnline));
          if (message.serverUrl) setServerUrl(message.serverUrl);
          break;

        case 'fluxProposal':
          // Copilot found the object with Gemini: show the regions on the Canvas for review.
          if (Array.isArray(message.regions) && message.regions.length > 0) {
            setFluxProposal({ nonce: Date.now(), regions: message.regions, instruction: String(message.instruction || ''),
              query: String(message.query || ''), latencyMs: typeof message.latencyMs === 'number' ? message.latencyMs : undefined });
            setActiveTab('edit');
          }
          break;
        case 'fluxProposalCleared':
          setFluxProposal({ nonce: Date.now(), regions: [], instruction: '', query: '' });
          setRegionDraft(null);
          break;
        case 'apiKeyStatus':
          setHasApiKey(Boolean(message.hasApiKey));
          setApiKeyMasked(message.apiKeyMasked || '');
          setLlmStatus({ provider: typeof message.llmProvider === 'string' ? message.llmProvider : 'local', hasKey: Boolean(message.hasLlmKey) });
          break;

        case 'confirmationRequested':
          if (message.confirmation?.token && message.confirmation?.provider && message.confirmation?.purpose) {
            setConfirmation(message.confirmation);
          }
          break;

        case 'modelsLoaded':
          if (Array.isArray(message.models)) {
            setModels(message.models);
            setSelectedModel((previous) => message.models.some((model: ModelItem) => model.key === previous)
              ? previous
              : message.models[0]?.key || '');
          }
          break;

        case 'setImage':
        case 'SET_CURRENT_IMAGE':
          setCurrentImageUrl(message.dataUrl || message.payload?.imageUri);
          setSavedPath(vscode.isBrowserDemo() ? undefined : message.filePath || message.payload?.fileName);
          setSnippetInserted(false);
          setIsProcessingAction(false);
          setPreviewState(null);
          break;

        case 'generationStarted':
          if (isForeignGenerationEvent()) break;
          setIsGenerating(true);
          setCanCancelGeneration(!vscode.isBrowserDemo() && Boolean(activeGenerationRequestRef.current));
          setProgressStatus('Starting generation...');
          setProgressPercentage(10);
          setSnippetInserted(false);
          break;

        case 'generationProgress':
          if (isForeignGenerationEvent()) break;
          setProgressStatus(message.status);
          if (typeof message.percentage === 'number') {
            setProgressPercentage(message.percentage);
          }
          break;

        case 'generationCommitting':
          if (isForeignGenerationEvent()) break;
          setCanCancelGeneration(false);
          setProgressStatus('Đang lưu ảnh vào lịch sử...');
          break;

        case 'generationComplete':
          if (isForeignGenerationEvent()) break;
          activeGenerationRequestRef.current = null;
          setCanCancelGeneration(false);
          const isCurrentGeneration = message.sessionId === activeSessionIdRef.current &&
            message.nodeId === currentNodeIdRef.current;
          if (isCurrentGeneration) {
            setCurrentImageUrl(message.dataUrl);
            setSavedPath(vscode.isBrowserDemo() ? undefined : message.savedPath);
          }
          setSnippetInserted(isCurrentGeneration && Boolean(message.snippetInserted));
          const batch = generationBatchRef.current;
          const resultSeed = message.seed ?? (batch ? Number(batch.options.seed) + batch.candidates.length : undefined);
          setLastGeneration({ model: message.model, latencyMs: message.latencyMs, costUsd: message.costUsd, seed: resultSeed });
          if (batch) {
            const advanced = appendGenerationCandidate(batch.total, Number(batch.options.seed), batch.candidates,
              { sessionId: message.sessionId, dataUrl: message.dataUrl,
                model: message.model, latencyMs: message.latencyMs, costUsd: message.costUsd, seed: resultSeed });
            batch.candidates = advanced.candidates;
            if (advanced.nextSeed !== undefined) {
              const nextIndex = advanced.candidates.length;
              const nextId = `generate-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
              activeGenerationRequestRef.current = nextId;
              setCanCancelGeneration(!vscode.isBrowserDemo());
              setProgressStatus(`Đang sinh ảnh ${nextIndex + 1}/${batch.total}...`);
              setProgressPercentage(10);
              vscode.postMessage({ command: 'generate', requestId: nextId, prompt: batch.prompt,
                model: batch.model, sessionId: message.sessionId, nodeId: message.nodeId,
                options: { ...batch.options, seed: advanced.nextSeed } });
              break;
            }
            setGenerationCandidates([...batch.candidates]);
            generationBatchRef.current = null;
            if (batch.initialSessionId) vscode.postMessage({ command: 'switchSession', sessionId: batch.initialSessionId });
          }
          setIsGenerating(false);
          setProgressPercentage(100);
          // Fresh seed for the next run unless the user locked it.
          setSettings(prev => prev.randomSeed ? { ...prev, seed: Math.floor(Math.random() * 2147483647) } : prev);
          setToast({ kind: 'success', message: batch
            ? `Đã tạo ${batch.total} ảnh. Chọn một ảnh bên trái để chỉnh sửa.` : vscode.isBrowserDemo()
            ? 'Đã tạo ảnh bằng ComfyUI local. Dùng nút Tải ảnh để lưu vào máy.' : isCurrentGeneration
            ? (message.savedPath ? 'Đã tạo và lưu ảnh vào workspace.' : 'Đã tạo ảnh trong lịch sử Pixel Pilot.')
            : 'Ảnh mới đã được lưu ở một phiên khác trong danh sách.' });
          break;

        case 'generationError':
          if (isForeignGenerationEvent()) break;
          const failedBatchCount = generationBatchRef.current?.candidates.length || 0;
          if (generationBatchRef.current) {
            setGenerationCandidates([...generationBatchRef.current.candidates]);
            generationBatchRef.current = null;
          }
          activeGenerationRequestRef.current = null;
          setCanCancelGeneration(false);
          setIsGenerating(false);
          setProgressStatus('');
          setProgressPercentage(undefined);
          setToast({ kind: 'error', message: `${message.message || 'Không thể tạo ảnh. Hãy kiểm tra model và máy chủ AI.'}${failedBatchCount ? ` ${failedBatchCount} ảnh trước đó đã lưu; chọn ảnh trong danh sách.` : ''}`,
            action: message.errorAction, actionLabel: message.errorActionLabel });
          break;

        case 'generationCancelled':
          if (isForeignGenerationEvent()) break;
          const cancelledBatchCount = generationBatchRef.current?.candidates.length || 0;
          if (generationBatchRef.current) {
            setGenerationCandidates([...generationBatchRef.current.candidates]);
            generationBatchRef.current = null;
          }
          activeGenerationRequestRef.current = null;
          setCanCancelGeneration(false);
          setIsGenerating(false);
          setProgressStatus('');
          setProgressPercentage(undefined);
          setToast({ kind: 'info', message: cancelledBatchCount
            ? `Đã hủy; ${cancelledBatchCount} ảnh trước đó đã lưu và có thể chọn.`
            : 'Đã hủy tạo ảnh; kết quả không được lưu vào lịch sử.' });
          break;

        case 'generationStatus':
          if (isForeignGenerationEvent()) break;
          if (message.state !== 'running') {
            generationBatchRef.current = null;
            activeGenerationRequestRef.current = null;
            setCanCancelGeneration(false);
            setIsGenerating(false);
            setToast({ kind: 'info', message: 'Yêu cầu tạo ảnh này đã được xử lý trước đó.' });
          }
          break;

        case 'generationConflict':
          if (isForeignGenerationEvent()) break;
          generationBatchRef.current = null;
          activeGenerationRequestRef.current = null;
          setCanCancelGeneration(false);
          setIsGenerating(false);
          setToast({ kind: 'error', message: 'Mã yêu cầu đã được dùng cho nội dung tạo ảnh khác.' });
          break;

        case 'actionStarted':
        case 'UPDATE_AI_PROGRESS':
          if (isForeignActionEvent()) break;
          setIsProcessingAction(true);
          setProcessingLabel(message.label || message.payload?.status || 'Đang xử lý AI...');
          break;

        case 'actionComplete':
        case 'AI_ACTION_SUCCESS':
          if (isForeignActionEvent()) break;
          setIsProcessingAction(false);
          setCancelableActionId(null);
          activeActionRequestRef.current = null;
          setPreviewState(null);
          const isCurrentResult = !message.sessionId || (
            message.sessionId === activeSessionIdRef.current &&
            (!message.nodeId || message.nodeId === currentNodeIdRef.current)
          );
          if (isCurrentResult && (message.dataUrl || message.payload?.outputUri)) {
            setCurrentImageUrl(message.dataUrl || message.payload?.outputUri);
          }
          if (isCurrentResult && message.savedPath) {
            setSavedPath(vscode.isBrowserDemo() ? undefined : message.savedPath);
          }
          const costStatus = message.metrics?.costStatus;
          const costText = costStatus === 'actual'
            ? `Chi phí thực tế: $${Number(message.metrics.costUsd).toFixed(5)}.`
            : costStatus === 'estimated'
              ? `Chi phí ước tính: $${Number(message.metrics.costUsd).toFixed(5)}.`
              : costStatus === 'unknown' ? 'Provider không trả thông tin chi phí.' : '';
          setToast({ kind: 'success', message: isCurrentResult
            ? `${message.message || 'Đã hoàn tất thao tác ảnh.'}${costText ? ` ${costText}` : ''}`
            : 'Kết quả đã lưu vào phiên hoặc nhánh ảnh trước đó.' });
          break;

        case 'actionError':
        case 'AI_ACTION_ERROR':
          if (isForeignActionEvent()) break;
          setIsProcessingAction(false);
          setCancelableActionId(null);
          activeActionRequestRef.current = null;
          if (message.errorCode === 'runware_external_blocked') setFluxExternalBlocked(true);
          setToast({ kind: 'error', message: message.message || message.payload?.error || 'Không thể hoàn tất thao tác ảnh.',
            action: message.errorAction, actionLabel: message.errorActionLabel });
          break;

        case 'actionCancelled':
          if (isForeignActionEvent()) break;
          setIsProcessingAction(false);
          setCancelableActionId(null);
          activeActionRequestRef.current = null;
          setToast({ kind: 'info', message: 'Đã hủy thao tác ảnh; kết quả chưa được áp dụng.' });
          break;

        case 'actionStatus':
          if (isForeignActionEvent()) break;
          if (message.state === 'running') {
            setIsProcessingAction(true);
            break;
          }
          setIsProcessingAction(false);
          setCancelableActionId(null);
          activeActionRequestRef.current = null;
          setToast({ kind: message.state === 'succeeded' ? 'success' : 'info',
            message: message.state === 'succeeded' ? 'Thao tác ảnh này đã hoàn tất trước đó.'
              : message.state === 'awaiting_apply' ? 'Preview cũ đã hết hạn; hãy tạo yêu cầu mới.'
                : 'Yêu cầu này đã kết thúc; hãy tạo yêu cầu mới nếu muốn thử lại.' });
          break;

        case 'actionConflict':
          if (message.requestId && message.requestId !== activeActionRequestRef.current) break;
          setToast({ kind: 'error', message: message.message || 'Request ID đã được dùng cho nội dung khác.' });
          break;

        case 'operationFailed':
          if (!activeActionRequestRef.current) setIsProcessingAction(false);
          setIsChatThinking(false);
          dispatchChatRun({ type: 'fail', error: message.error || 'Agent could not complete the request.' });
          setToast({ kind: 'error', message: message.error || 'Agent không thể hoàn tất yêu cầu.' });
          break;

        case 'operationCompleted':
          if (!activeActionRequestRef.current) setIsProcessingAction(false);
          setIsChatThinking(false);
          if (message.message) setToast({ kind: 'success', message: message.message });
          break;

        case 'copilotProgress':
        case 'step.progress':
          dispatchChatRun({
            type: 'progress',
            requestId: message.requestId,
            stage: message.stage || message.status || 'Đang xử lý...',
            fraction: typeof message.fraction === 'number' ? message.fraction : undefined,
            provider: message.provider
          });
          break;

        case 'previewReady':
        case 'plan.preview_ready':
          if (cmd === 'previewReady' && isForeignActionEvent()) break;
          if (cmd === 'plan.preview_ready' && activeActionRequestRef.current) break;
          setIsProcessingAction(false);
          setCancelableActionId(null);
          if (cmd === 'previewReady') activeActionRequestRef.current = null;
          if (message.previewUrl || message.result?.outputImageUri) {
            setPreviewState({
              previewUrl: message.previewUrl || message.result?.outputImageUri,
              originalUrl: currentImageUrl || message.originalUrl || '',
              operationLabel: message.operationLabel || message.toolName || 'Chỉnh sửa ảnh',
              planId: message.planId
            });
          }
          break;

        case 'copilotCompleted':
          dispatchChatRun({
            type: 'succeed',
            requestId: message.requestId,
            metrics: message.metrics
          });
          setIsChatThinking(false);
          break;

        case 'copilotCancelled':
          dispatchChatRun({ type: 'cancel', requestId: message.requestId });
          setIsChatThinking(false);
          break;

        case 'copilotError':
          dispatchChatRun({ type: 'fail', requestId: message.requestId, error: message.error?.message || 'Agent could not complete the request.' });
          setIsChatThinking(false);
          setToast({ kind: 'error', message: message.error?.message || 'Agent could not complete the request.' });
          break;

        case 'chatReply':
          setIsChatThinking(false);
          setChatMessages((prev) => [
            ...prev,
            { role: 'assistant', text: message.text, thought: message.thought }
          ]);
          if (message.updatedImage) {
            setCurrentImageUrl(message.updatedImage);
          }
          break;

        case 'sessionUpdated': {
          setSessions(Array.isArray(message.sessionsList) ? message.sessionsList : []);
          activeSessionIdRef.current = message.session?.sessionId || '';
          currentNodeIdRef.current = message.session?.currentNodeId || '';
          setActiveSessionId(message.session?.sessionId || '');
          setHistory(Array.isArray(message.history) ? message.history : []);
          setCurrentNodeId(message.session?.currentNodeId || '');
          const history = Array.isArray(message.session?.messages) ? message.session.messages : [];
          setChatMessages(history.filter((item: any) => item.sender === 'user' || item.sender === 'assistant').map((item: any) => ({
            id: item.id,
            role: item.sender,
            text: item.text,
            operation: item.operation,
            outputImageUri: item.outputImageUri,
            suggestions: item.suggestions,
            resumePlanId: item.resumePlanId,
            options: item.options,
            source: item.source,
            note: item.note
          })));
          setCopilotContext(message.session?.copilotContext || null);
          setCurrentImageUrl(message.currentImage || null);
          setSavedPath(vscode.isBrowserDemo() ? undefined : message.savedPath || undefined);
          break;
        }
      }
    };

    window.addEventListener('message', handleMessage);

    // Initial ping & fetch
    vscode.postMessage({ command: 'ping' });
    vscode.postMessage({ command: 'getModels' });
    vscode.postMessage({ command: 'getApiKeyStatus' });
    vscode.postMessage({ command: 'webviewReady' });

    return () => {
      window.removeEventListener('message', handleMessage);
    };
  }, []);

  // Trigger Text-to-Image Generation
  const handleGenerate = () => {
    if (!prompt.trim() || isGenerating || activeGenerationRequestRef.current) return;

    const submittedPrompt = prompt.trim();
    const nextHistory = [submittedPrompt, ...promptHistory.filter(item => item !== submittedPrompt)].slice(0, 10);
    setPromptHistory(nextHistory);
    vscode.setState({ ...vscode.getState(), promptHistory: nextHistory });

    const chosenModel = models.find((m) => m.key === selectedModel) || selectedModel;
    const generationOptions = {
      negativePrompt: negativePrompt.trim(), width: settings.width, height: settings.height,
      steps: settings.steps, cfgScale: settings.cfgScale, seed: settings.seed,
      engine: settings.engine, batchCount: settings.imageCount
    };
    generationBatchRef.current = settings.imageCount > 1
      ? { initialSessionId: activeSessionId, prompt: submittedPrompt, model: chosenModel,
        options: generationOptions, total: settings.imageCount, candidates: [] }
      : null;
    setGenerationCandidates([]);
    const requestId = `generate-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    activeGenerationRequestRef.current = requestId;
    setIsGenerating(true);
    setCanCancelGeneration(!vscode.isBrowserDemo());
    setProgressStatus('Đang bắt đầu tạo ảnh...');
    setProgressPercentage(10);

    vscode.postMessage({
      command: 'generate',
      requestId,
      prompt: prompt.trim(),
      model: chosenModel,
      sessionId: activeSessionId,
      nodeId: currentNodeId,
      options: generationOptions
    });
  };

  // Trigger Unified AI Actions (Tách nền, Inpaint, Recolor, Vectorize, Dev tools)
  const handleApplyAction = (action: string, options?: any) => {
    if (action === 'openApiKeyPrompt') {
      vscode.postMessage({ command: 'openApiKeyPrompt' });
      return;
    }
    if (!currentImageUrl && action !== 'openImage') return;
    if (activeActionRequestRef.current) return;

    setIsProcessingAction(true);
    setProcessingLabel(`Đang thực hiện ${action}...`);
    const requestId = `canvas-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    activeActionRequestRef.current = requestId;
    if (CANCELABLE_CANVAS_ACTIONS.has(action) && !vscode.isBrowserDemo()) {
      setCancelableActionId(requestId);
    }

    vscode.postMessage({
      command: 'applyAction',
      requestId,
      action,
      dataUrl: currentImageUrl,
      sessionId: activeSessionId,
      nodeId: currentNodeId,
      options: options || {}
    });
  };

  // Open Image from disk
  const handleOpenImage = () => {
    vscode.postMessage({ command: 'browseImage' });
  };

  // Save Image to disk
  const handleSaveImage = () => {
    if (!currentImageUrl) return;
    vscode.postMessage({
      command: 'exportImage',
      dataUrl: currentImageUrl,
      savedPath
    });
  };

  /** Boxes drawn on the image that is open now; boxes of an older image are ignored. */
  const activeRegions = regionDraft && regionDraft.imageUrl === currentImageUrl ? regionDraft.regions.filter(region => region.sourceBox) : [];

  // Send Copilot Chat Message
  const handleSendMessage = (text: string) => {
    const requestId = `chat-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    setIsChatThinking(true);
    dispatchChatRun({ type: 'start', requestId, label: 'Agent is analysing your request' });

    vscode.postMessage({
      command: 'copilotRequest',
      request: { version: 2, requestId, command: 'chat', text, sessionId: activeSessionId || undefined, regions: activeRegions }
    });
  };

  // Re-ping InvokeAI server
  const handlePing = () => {
    vscode.postMessage({ command: 'ping' });
    vscode.postMessage({ command: 'getModels' });
    vscode.postMessage({ command: 'getApiKeyStatus' });
  };

  // Insert code snippet manually
  const handleInsertSnippet = () => {
    if (savedPath) {
      vscode.postMessage({
        command: 'insertSnippet',
        relativePath: savedPath,
        altText: prompt ? prompt.substring(0, 30) : 'Generated Image'
      });
      setSnippetInserted(true);
    }
  };

  const canvasView = previewState ? (
    <CompareView
      originalUrl={previewState.originalUrl}
      previewUrl={previewState.previewUrl}
      operationLabel={previewState.operationLabel}
      onApply={() => {
        vscode.postMessage({
          command: 'plan.apply',
          previewId: previewState.planId
        });
        setIsProcessingAction(true);
        setProcessingLabel('Đang áp dụng preview...');
      }}
      onDiscard={() => {
        vscode.postMessage({
          command: 'plan.discard',
          previewId: previewState.planId
        });
        setPreviewState(null);
      }}
    />
  ) : (
    <Canvas
      browserMode={vscode.isBrowserDemo()}
      imageUrl={currentImageUrl}
      isGenerating={isGenerating || isProcessingAction}
      progressStatus={isProcessingAction ? processingLabel : progressStatus}
      progressPercentage={progressPercentage}
      savedPath={savedPath}
      onInsertSnippet={handleInsertSnippet}
      snippetInserted={snippetInserted}
      onOpenImage={handleOpenImage}
      onSaveImage={handleSaveImage}
      onApplyAction={handleApplyAction}
      fluxExternalBlocked={fluxExternalBlocked}
      inpaintFallbackSignal={inpaintFallbackSignal}
      fluxProposal={fluxProposal}
      onFluxProposalLoaded={() => setFluxProposal(null)}
      regionDraft={regionDraft}
      onRegionDraftChange={setRegionDraft}
    />
  );

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-slate-950 font-sans text-slate-100">
      {/* The tool sidebar is intentionally hidden in agent mode: the conversation
          needs a usable reading/writing width and exposes its own navigation. */}
      {activeTab !== 'chat' && <SettingsSidebar
        isOnline={isOnline}
        comfyOnline={comfyOnline}
        serverUrl={serverUrl}
        models={models}
        selectedModel={selectedModel}
        setSelectedModel={setSelectedModel}
        settings={settings}
        setSettings={setSettings}
        onGenerate={handleGenerate}
        isGenerating={isGenerating}
        supportsGenerationCancellation={!vscode.isBrowserDemo()}
        canCancelGeneration={canCancelGeneration}
        onCancelGeneration={() => {
          const requestId = activeGenerationRequestRef.current;
          if (requestId) {
            setCanCancelGeneration(false);
            setProgressStatus('Đang hủy tạo ảnh...');
            vscode.postMessage({ command: 'cancelCanvasAction', requestId });
          }
        }}
        onRefreshModels={() => vscode.postMessage({ command: 'getModels' })}
        onPing={handlePing}
        hasActiveImage={Boolean(currentImageUrl)}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        onApplyAction={handleApplyAction}
        isProcessingAction={isProcessingAction}
        processingLabel={processingLabel}
        canCancelAction={Boolean(cancelableActionId)}
        onCancelAction={() => {
          const requestId = activeActionRequestRef.current;
          if (requestId) {
            setCancelableActionId(null);
            setProcessingLabel('Đang hủy thao tác ảnh...');
            vscode.postMessage({ command: 'cancelCanvasAction', requestId });
          }
        }}
        onOpenImage={handleOpenImage}
        sessions={sessions}
        activeSessionId={activeSessionId}
        onNewSession={() => vscode.postMessage({ command: 'newSession' })}
        onSwitchSession={(sessionId) => vscode.postMessage({ command: 'switchSession', sessionId })}
        onRenameSession={(sessionId, title) => vscode.postMessage({ command: 'renameSession', sessionId, title })}
        onDeleteSession={(sessionId) => vscode.postMessage({ command: 'deleteSession', sessionId })}
        hasApiKey={hasApiKey}
        apiKeyMasked={apiKeyMasked}
        lastGeneration={lastGeneration}
        generationCandidates={generationCandidates}
        onSelectGenerationCandidate={(sessionId) => {
          vscode.postMessage({ command: 'switchSession', sessionId });
          setActiveTab('edit');
        }}
        llmStatus={llmStatus}
        onBatchFolder={() => vscode.postMessage({ command: 'batchProcessFolder' })}
      />}

      {/* Main Studio Canvas Area */}
      <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {activeTab === 'chat' ? (
          <div className={`grid h-full min-h-0 min-w-0 grid-cols-1 overflow-hidden ${currentImageUrl ? 'xl:grid-cols-[minmax(0,1.45fr)_minmax(360px,0.85fr)]' : ''}`}>
            <CopilotChat
              messages={chatMessages}
              isThinking={isChatThinking || chatRun.phase === 'executing' || chatRun.phase === 'processing'}
              runState={chatRun}
              hasImage={Boolean(currentImageUrl)}
              currentImageUrl={currentImageUrl}
              sessions={sessions}
              activeSessionId={activeSessionId}
              onSend={handleSendMessage}
              onOpenImage={handleOpenImage}
              onNewSession={() => vscode.postMessage({ command: 'newSession' })}
              onSwitchSession={(sessionId) => vscode.postMessage({ command: 'switchSession', sessionId })}
              history={history}
              currentNodeId={currentNodeId}
              onSelectNode={(nodeId) => vscode.postMessage({ command: 'rollbackNode', targetNodeId: nodeId })}
              onNavigate={setActiveTab}
              hasApiKey={hasApiKey}
              llmStatus={llmStatus}
              context={copilotContext}
              regions={activeRegions.map(({ id, description }) => ({ id, description }))}
              onConfigureApiKey={() => vscode.postMessage({ command: 'openApiKeyPrompt' })}
              onCancelRun={(requestId) =>
                vscode.postMessage({
                  command: 'copilotRequest',
                  request: {
                    version: 2,
                    requestId: `cancel-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
                    command: 'cancel',
                    targetRequestId: requestId
                  }
                })
              }
            />
            {currentImageUrl && <div className="hidden min-w-0 border-l border-slate-800 xl:flex">{canvasView}</div>}
          </div>
        ) : canvasView}

        {/* Bottom Prompt Bar (available in Generation and Edit mode) */}
        {activeTab !== 'chat' && (
          <PromptInput
            prompt={prompt}
            setPrompt={setPrompt}
            promptHistory={promptHistory}
            negativePrompt={negativePrompt}
            setNegativePrompt={setNegativePrompt}
            onGenerate={handleGenerate}
            isGenerating={isGenerating}
          />
        )}
      </main>

      {toast && (
        <div role="status" aria-live="polite" className={`fixed bottom-5 right-5 z-50 flex max-w-sm items-start gap-3 rounded-xl border px-4 py-3 text-sm shadow-2xl backdrop-blur ${toast.kind === 'error' ? 'border-rose-400/30 bg-rose-950/95 text-rose-100' : toast.kind === 'success' ? 'border-emerald-400/30 bg-emerald-950/95 text-emerald-100' : 'border-sky-400/30 bg-sky-950/95 text-sky-100'}`}>
          {toast.kind === 'error' ? <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> : <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />}
          <span className="min-w-0 break-words leading-5">
            {toast.message}
            {toast.action && toast.actionLabel && (
              <button type="button" className="mt-2 block rounded border border-current/40 px-2 py-0.5 text-xs font-semibold hover:bg-white/10"
                onClick={() => {
                  if (toast.action === 'useInpaintFallback') setInpaintFallbackSignal(value => value + 1);
                  else vscode.postMessage({ command: toast.action });
                  setToast(null);
                }}>
                {toast.actionLabel}
              </button>
            )}
          </span>
          <button type="button" onClick={() => setToast(null)} className="ml-1 rounded p-0.5 opacity-70 hover:bg-white/10 hover:opacity-100" aria-label="Đóng thông báo"><X className="h-3.5 w-3.5" /></button>
        </div>
      )}
      {confirmation && (
        <ConfirmationDialog
          details={confirmation}
          onRespond={(approved) => {
            vscode.postMessage({ command: 'confirmationResponse', token: confirmation.token, approved });
            setConfirmation(null);
          }}
        />
      )}
    </div>
  );
};

export default App;
