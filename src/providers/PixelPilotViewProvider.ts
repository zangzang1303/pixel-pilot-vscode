// PixelPilotViewProvider.ts - Real Production View Provider connecting Webview to Runware SOTA Cloud Vision API
import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import { SessionManager } from '../services/session/SessionManager';
import { SessionCommitService } from '../services/session/SessionCommitService';
import { CanvasActionCommitService, CanvasActionTarget } from '../services/session/CanvasActionCommitService';
import { PreviewService, PendingPreview } from '../services/session/PreviewService';
import { GenerationCommitService, GenerationTarget } from '../services/session/GenerationCommitService';
import { CanvasGenerationExecutor } from '../services/copilot/CanvasGenerationExecutor';
import { ContextBuilder } from '../services/copilot/ContextBuilder';
import { PriorityToolRunService } from '../services/copilot/PriorityToolRunService';
import { PlannedPrioritySequenceService } from '../services/copilot/PlannedPrioritySequenceService';
import { ExecutionEngine } from '../services/execution/ExecutionEngine';
import { CanvasActionRunService, fingerprintCanvasAction } from '../services/execution/CanvasActionRunService';
import { CopilotError } from '../services/execution/errors';
import { ArtifactStore } from '../services/storage/ArtifactStore';
import { CopilotOrchestrator } from '../services/copilot/CopilotOrchestrator';
import { RunLifecycleService } from '../services/copilot/RunLifecycleService';
import { WebviewBridge } from '../services/copilot/WebviewBridge';
import { RulePlanner, resolveNamedColor } from '../services/planner/RulePlanner';
import { PlanExecutionCoordinator } from '../services/planner/PlanExecutionCoordinator';
import { splitSequentialPrompt } from '../services/copilot/SequentialPlan';
import { SafeTelemetry } from '../services/copilot/SafeTelemetry';
import { ConfirmationBroker } from '../services/copilot/ConfirmationBroker';
import { RunwareAdapter } from '../services/ai/RunwareAdapter';
import { IntentRouter } from '../services/ai/IntentRouter';
import { VisionAgentOrchestrator } from '../services/ai/VisionAgentOrchestrator';
import { OperationType, AIResult, NodeMetrics } from '../services/session/types';
import { SecretManager } from '../services/security/SecretManager';
import { PolicyService } from '../services/security/PolicyService';
import { AssetStorageService } from '../services/storage/AssetStorageService';
import { EnterpriseConfigManager } from '../services/config/EnterpriseConfigManager';
import { GenerationOptions, InvokeApiService, InvokeModel } from '../services/InvokeApiService';
import { ImageProcessor } from '../services/image/ImageProcessor';
import { CodeGenService } from '../services/ai/CodeGenService';
import { OCRService } from '../services/ai/OCRService';
import { FileSystemUtils } from '../utils/fileSystem';
import { encodeImageExport } from '../utils/ImageExportService';
import { ComfyUIAdapter } from '../services/ai/ComfyUIAdapter';
import { buildRegionInpaintPrompt } from '../services/ai/RunwareAdapter';
import { backgroundRemovalProvenance } from '../services/ai/BackgroundRemovalProvenance';
import { resolveAdapterImageResult } from '../services/ai/AdapterImageResult';
import { LocalChatService } from '../services/ai/LocalChatService';
import { ImageAnalysisService } from '../services/ai/ImageAnalysisService';
import sharp from 'sharp';
import { decodeImageInput, imageMimeType, validateImageBuffer } from '../utils/imageData';
import { parseRunRequest } from '../shared/protocol';
import { FluxRegion, validateFluxBoxEditInput } from '../shared/tool-contracts';
import { describeProviderError } from '../utils/providerErrors';
import { compositeInsideMask, featherMask, opaqueMask, regionAlphaMask } from '../utils/regionMask';
import { detectRegions, looksEnglish, toEnglishInstruction } from '../services/ai/RegionDetector';
import { parseObjectEditIntent } from '../services/copilot/ObjectEditIntent';
import { buildIconSet, ICON_PLATFORMS, IconPlatform } from '../utils/iconPresets';
import { compressionSummary } from '../utils/compressionSummary';

const VALID_UI_ACTIONS = new Set([
  'removeBackground', 'upscale', 'enhance', 'mask', 'canny', 'edgeDetection',
  'lineart', 'lineExtraction', 'depth', 'extend', 'caption', 'recolor',
  'styleTransfer', 'vectorize', 'inpaint', 'fluxBoxEdit', 'imageToCode', 'ocr', 'compress', 'exportIcons'
]);
const CANCELABLE_CANVAS_ACTIONS = new Set([
  'removeBackground', 'upscale', 'enhance', 'mask', 'canny', 'edgeDetection',
  'lineart', 'lineExtraction', 'depth', 'extend', 'recolor', 'styleTransfer',
  'vectorize', 'inpaint', 'fluxBoxEdit'
]);

export class PixelPilotViewProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = 'pixelPilot.sidebarView';
  private _view?: vscode.WebviewView;
  private sessionManager: SessionManager;
  private artifactStore: ArtifactStore;
  private commitService: SessionCommitService;
  private canvasCommit: CanvasActionCommitService;
  private generationCommit: GenerationCommitService;
  private generationExecutor: CanvasGenerationExecutor;
  private contextBuilder = new ContextBuilder();
  private copilotOrchestrator: CopilotOrchestrator;
  private priorityTools: PriorityToolRunService;
  private plannedPrioritySequence: PlannedPrioritySequenceService;
  private runLifecycle = new RunLifecycleService();
  private readonly telemetry = new SafeTelemetry();
  private webviewBridge = new WebviewBridge();
  private readonly canvasActionRuns = new CanvasActionRunService();
  private readonly previews = new PreviewService<{ target: CanvasActionTarget; action: string; output: Buffer; fileName: string; options: Record<string, unknown> }, { dataUrl: string; savedPath: string; sessionId: string; nodeId: string; metrics: { model: string; latencyMs: number; costUsd?: number; costStatus: 'actual' | 'estimated' | 'unknown' } }>();
  private runwareAdapter: RunwareAdapter;
  private secretManager: SecretManager;
  private readonly confirmationBroker = new ConfirmationBroker();
  private policy: PolicyService;
  private assetStorage: AssetStorageService;
  private configManager: EnterpriseConfigManager;
  private invokeApi: InvokeApiService;
  private context: vscode.ExtensionContext;
  private uriToPathMap: Map<string, string> = new Map();
  private readonly sessionStateEmitter = new vscode.EventEmitter<any>();
  public readonly onDidUpdateSession = this.sessionStateEmitter.event;
  private readonly postMessageEmitter = new vscode.EventEmitter<any>();
  public readonly onDidPostMessage = this.postMessageEmitter.event;

  constructor(context: vscode.ExtensionContext) {
    this.context = context;
    this.policy = new PolicyService((provider, purpose) => this.requestWebviewConfirmation(provider, purpose));
    const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    this.sessionManager = new SessionManager(context.globalStorageUri.fsPath);
    this.copilotOrchestrator = new CopilotOrchestrator(undefined, undefined,
      new PlanExecutionCoordinator(path.join(context.globalStorageUri.fsPath, 'plan_checkpoints')));
    this.secretManager = new SecretManager(context);
    this.assetStorage = new AssetStorageService(context);
    this.commitService = new SessionCommitService(this.sessionManager, this.assetStorage);
    this.artifactStore = new ArtifactStore(context.globalStorageUri.fsPath);
    this.priorityTools = new PriorityToolRunService(
      this.copilotOrchestrator, new ExecutionEngine(),
      this.artifactStore, this.sessionManager, this.commitService);
    queueMicrotask(() => {
      void this.artifactStore.pruneUnreferencedPaths(this.sessionManager.getReferencedArtifactPaths())
        .catch(error => console.warn('[PixelPilot] Artifact cache recovery/prune failed:', error));
    });
    this.plannedPrioritySequence = new PlannedPrioritySequenceService(
      this.copilotOrchestrator, this.priorityTools, this.sessionManager);
    this.canvasCommit = new CanvasActionCommitService(this.sessionManager, this.commitService);
    this.generationCommit = new GenerationCommitService(this.sessionManager, this.assetStorage);
    this.configManager = new EnterpriseConfigManager(workspaceRoot);
    this.runwareAdapter = new RunwareAdapter('', () => this.secretManager.getApiKey());
    this.invokeApi = new InvokeApiService();
    this.generationExecutor = new CanvasGenerationExecutor(this.invokeApi, undefined, () => this.runwareAdapter);

    // Warm the adapter, but never rely on this asynchronous preload alone.
    // A command can arrive before SecretStorage/.env has finished resolving.
    void this.refreshRunwareApiKey();
  }

  public getRunwareAdapter(): RunwareAdapter { return this.runwareAdapter; }
  public getSecretManager(): SecretManager { return this.secretManager; }
  public getAssetStorage(): AssetStorageService { return this.assetStorage; }
  public getReferencedArtifactPaths(): Set<string> { return this.sessionManager.getReferencedArtifactPaths(); }
  public getConfigManager(): EnterpriseConfigManager { return this.configManager; }
  /** Content-free run diagnostics for local troubleshooting; never sent to a webview. */
  public getRunTelemetry() { return this.telemetry.recent(); }

  public captureCanvasAction(expected?: Partial<CanvasActionTarget>): CanvasActionTarget {
    return this.canvasCommit.capture(expected);
  }

  public isCanvasTargetCurrent(target: CanvasActionTarget): boolean {
    const active = this.sessionManager.getActiveSession();
    return active?.sessionId === target.sessionId && active.currentNodeId === target.parentId;
  }

  public captureGenerationTarget(expected?: Partial<GenerationTarget>): GenerationTarget {
    return this.generationCommit.capture(expected);
  }

  public async executeCanvasGeneration(
    prompt: string,
    model?: string | InvokeModel,
    options?: GenerationOptions,
    onProgress?: (status: string, percentage?: number) => void,
    signal?: AbortSignal
  ) {
    return this.generationExecutor.execute(prompt, model, options, onProgress, signal);
  }

  public async finishCanvasGeneration(
    target: GenerationTarget,
    prompt: string,
    result: AIResult,
    imageName: string,
    params?: Record<string, unknown>
  ) {
    const session = await this.generationCommit.commit(target, prompt, result, params);
    const nodeId = session.rootNodeId;
    let savedPath: string | undefined;
    let snippetInserted = false;
    try {
      const source = decodeImageInput(result.outputImageUri!);
      const png = await sharp(source.buffer).png().toBuffer();
      const saved = await FileSystemUtils.saveImageToWorkspace(png, `pixel_pilot_${Date.now()}.png`);
      savedPath = saved.relativePath;
      this.sessionManager.setNodeExportPath(session.sessionId, nodeId, savedPath);
    } catch (error) {
      console.warn('[PixelPilot] Generated image was cached but workspace export failed:', error);
    }
    this.broadcastSessionState();
    if (savedPath && this.sessionManager.getActiveSession()?.sessionId === session.sessionId) {
      try {
        snippetInserted = await FileSystemUtils.autoInsertImageSnippet(savedPath, prompt.substring(0, 30));
      } catch (error) {
        console.warn('[PixelPilot] Generated image snippet insertion failed:', error);
      }
    }
    return {
      sessionId: session.sessionId, nodeId, imageName, savedPath, snippetInserted,
      dataUrl: this.assetStorage.getWebviewUri(session.nodes[nodeId].outputImageUri)
    };
  }

  public async requireCanvasWorkspaceTrust(): Promise<void> {
    await this.policy.requireTrustedWorkspace('Image editing');
  }

  public async requireCanvasCloudConsent(provider: string, purpose: string): Promise<void> {
    await this.policy.requireCloudConsent(provider, purpose);
  }

  /** Gemini key when Gemini is the configured vision LLM and cloud calls are allowed; otherwise ''. */
  private async geminiKeyForCloud(): Promise<string> {
    if (vscode.workspace.getConfiguration('pixelPilot').get<boolean>('offlineMode', false) === true) return '';
    if (await this.secretManager.getLlmProvider() !== 'gemini') return '';
    return (await this.secretManager.getLLMKey()).trim();
  }

  /**
   * Klein and the inpaint prompt are English. Vietnamese instructions and region descriptions are
   * translated by Gemini (text only) when it is available; any failure or a declined consent keeps
   * the original wording, so translation never blocks an edit.
   */
  private async englishFluxRequest<T extends { instruction: string; regions: FluxRegion[] }>(request: T, signal?: AbortSignal): Promise<T> {
    const needs = !looksEnglish(request.instruction) || request.regions.some(region => !looksEnglish(region.description));
    if (!needs) return request;
    const apiKey = await this.geminiKeyForCloud();
    if (!apiKey) return request;
    try {
      await this.policy.requireCloudConsent('Gemini', 'Dịch yêu cầu chỉnh sửa sang tiếng Anh (chỉ gửi chữ)');
    } catch {
      return request;
    }
    const [instruction, ...descriptions] = await Promise.all([
      toEnglishInstruction(apiKey, request.instruction, { signal }),
      ...request.regions.map(region => toEnglishInstruction(apiKey, region.description, { signal, kind: 'object' }))
    ]);
    return {
      ...request,
      instruction: instruction.instruction,
      regions: request.regions.map((region, i) => ({ ...region, description: descriptions[i].instruction.slice(0, 200) || region.description }))
    };
  }

  public recordCanvasCaption(target: CanvasActionTarget, caption: string, metrics?: NodeMetrics): void {
    this.canvasCommit.recordCaption(target, caption, metrics);
    this.broadcastSessionState();
  }

  /** Save the requested workspace export, then commit its validated preview to the pinned DAG parent. */
  public async saveCanvasAction(
    target: CanvasActionTarget,
    action: string,
    output: Buffer,
    fileName: string,
    options?: Record<string, unknown>,
    preview?: Buffer,
    signal?: AbortSignal
  ) {
    if (signal?.aborted) throw new Error('Operation cancelled.');
    const png = await sharp(preview || output).png().toBuffer();
    if (signal?.aborted) throw new Error('Operation cancelled.');
    const exportBuffer = fileName.endsWith('.svg') ? output : png;
    if (fileName.endsWith('.svg')) validateImageBuffer(exportBuffer, 'image/svg+xml');
    const maskUri = typeof options?.maskDataUrl === 'string'
      ? await this.assetStorage.saveToCache(options.maskDataUrl)
      : undefined;
    if (signal?.aborted) throw new Error('Operation cancelled.');
    const saved = await FileSystemUtils.saveImageToWorkspace(exportBuffer, fileName);
    const dataUrl = `data:image/png;base64,${png.toString('base64')}`;
    try {
      if (signal?.aborted) throw new Error('Operation cancelled.');
      const node = await this.canvasCommit.commit(target, action, dataUrl, {
        ...options,
        exportPath: saved.relativePath
      }, maskUri, signal);
      this.broadcastSessionState();
      return { ...saved, dataUrl, sessionId: target.sessionId, nodeId: node.nodeId };
    } catch (commitError) {
      await FileSystemUtils.deleteWorkspaceFile(saved.uri);
      throw commitError;
    }
  }

  private requestWebviewConfirmation(provider: string, purpose: string): Promise<boolean | undefined> {
    if (!this._view) return Promise.resolve(undefined);
    return this.confirmationBroker.request(provider, purpose, (request) => {
      this.postToWebview({ type: 'confirmationRequested', confirmation: request });
    });
  }

  private async refreshRunwareApiKey(): Promise<boolean> {
    try {
      const key = await this.secretManager.getApiKey();
      this.runwareAdapter.setApiKey(key);
    } catch {
      console.warn('[PixelPilot] Unable to refresh the Runware API key.');
      this.runwareAdapter.setApiKey('');
    }
    return Boolean(this.runwareAdapter.getApiKey());
  }

  /** The Studio panel and sidebar share one conversation, image history, and tool dispatcher. */
  public async handleStudioMessage(message: any): Promise<void> {
    await this.handleMessage(message);
  }

  public publishSessionState(): void {
    this.broadcastSessionState();
  }

  public resolveWebviewView(
    webviewView: vscode.WebviewView,
    _context: vscode.WebviewViewResolveContext,
    _token: vscode.CancellationToken
  ): void {
    this._view = webviewView;

    const localRoots: vscode.Uri[] = [
      vscode.Uri.file(this.context.extensionPath),
      this.context.globalStorageUri
    ];
    if (vscode.workspace.workspaceFolders) {
      for (const folder of vscode.workspace.workspaceFolders) {
        localRoots.push(folder.uri);
      }
    }

    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: localRoots
    };

    webviewView.webview.html = this.getHtmlForWebview(webviewView.webview);

    // Handle incoming messages from Webview
    webviewView.webview.onDidReceiveMessage(async (message) => {
      await this.handleMessage(message);
    });
  }

  private async exportImageWithPreset(dataUrl: string): Promise<void> {
    try {
      const decoded = decodeImageInput(dataUrl);
      const format = await vscode.window.showQuickPick([
        { label: 'PNG', description: 'Lossless, preserves transparency', value: 'png' as const },
        { label: 'WebP', description: 'Smaller file, preserves transparency', value: 'webp' as const }
      ], { placeHolder: 'Choose export format' });
      if (!format) return;

      const resizePreset = await vscode.window.showQuickPick([
        { label: 'Original size', value: 'original' as const },
        { label: 'Fit within 1024 px', value: '1024' as const },
        { label: 'Fit within 2048 px', value: '2048' as const },
        { label: 'Custom bounds', value: 'custom' as const }
      ], { placeHolder: 'Choose output dimensions; aspect ratio and alpha are preserved' });
      if (!resizePreset) return;

      let bounds: { width: number; height: number } | undefined;
      if (resizePreset.value === 'custom') {
        const dimensions = await vscode.window.showInputBox({
          prompt: 'Maximum width x height in pixels (keeps aspect ratio)',
          value: '1024x1024',
          validateInput: (value) => /^\s*[1-9]\d{0,4}\s*[xX]\s*[1-9]\d{0,4}\s*$/.test(value)
            ? undefined : 'Enter dimensions such as 1200x800 (maximum 20000 per side).'
        });
        if (!dimensions) return;
        const match = dimensions.match(/([1-9]\d*)\s*[xX]\s*([1-9]\d*)/);
        if (!match || Number(match[1]) > 20000 || Number(match[2]) > 20000) throw new Error('Dimensions must be between 1 and 20000 pixels.');
        bounds = { width: Number(match[1]), height: Number(match[2]) };
      } else if (resizePreset.value !== 'original') {
        const max = Number(resizePreset.value);
        bounds = { width: max, height: max };
      }

      const extension = format.value;
      const saveUri = await vscode.window.showSaveDialog({
        defaultUri: vscode.Uri.file(`pixel_pilot_export_${Date.now()}.${extension}`),
        filters: { [extension.toUpperCase()]: [extension] }
      });
      if (!saveUri) return;
      if (path.extname(saveUri.fsPath).toLowerCase() !== `.${extension}`) {
        throw new Error(`Choose a .${extension} filename so the saved format matches the selected preset.`);
      }

      const { buffer: output } = await encodeImageExport(decoded.buffer, { format: extension, ...bounds });

      const temporaryUri = vscode.Uri.parse(`${saveUri.toString()}.pixel-pilot-${Date.now()}.tmp`);
      try {
        await vscode.workspace.fs.writeFile(temporaryUri, output);
        await vscode.workspace.fs.rename(temporaryUri, saveUri, { overwrite: true });
      } catch (error) {
        try { await vscode.workspace.fs.delete(temporaryUri); } catch { /* No temporary file to clean up. */ }
        throw error;
      }

      const editor = vscode.window.activeTextEditor;
      if (editor) {
        const choice = await vscode.window.showInformationMessage(
          `Exported ${path.basename(saveUri.fsPath)}. Insert its path into the active editor?`,
          'Insert snippet', 'Not now'
        );
        if (choice === 'Insert snippet') {
          try {
            const relativePath = path.relative(path.dirname(editor.document.uri.fsPath), saveUri.fsPath).split(path.sep).join('/');
            const snippetPath = relativePath.startsWith('.') ? relativePath : `./${relativePath}`;
            const inserted = await FileSystemUtils.autoInsertImageSnippet(snippetPath, 'Pixel Pilot image');
            if (!inserted) vscode.window.showWarningMessage('The image was exported, but the snippet could not be inserted.');
          } catch (error) {
            const reason = error instanceof Error ? error.message : String(error);
            vscode.window.showWarningMessage(`The image was exported, but snippet insertion failed: ${reason}`);
          }
        }
      } else {
        vscode.window.showInformationMessage(`Exported ${path.basename(saveUri.fsPath)}.`);
      }
      this.postToWebview({ command: 'AI_ACTION_SUCCESS', message: `Exported ${path.basename(saveUri.fsPath)}`, exportPath: saveUri.fsPath });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.postToWebview({ command: 'actionError', message: `Image export failed: ${message}` });
      vscode.window.showErrorMessage(`Image export failed: ${message}`);
    }
  }

  private async handleMessage(message: any): Promise<void> {
    const cmd = message.command || message.type;
    switch (cmd) {
      case 'ping': {
        const [isOnline, comfyOnline] = await Promise.all([this.invokeApi.ping(), new ComfyUIAdapter().ping()]);
        this.postToWebview({
          command: 'pingResult',
          isOnline,
          comfyOnline,
          serverUrl: this.invokeApi.getServerUrl()
        });

        const apiKey = await this.secretManager.getApiKey();
        const masked = await this.secretManager.getMaskedApiKey();
        this.postToWebview({
          command: 'apiKeyStatus',
          type: 'apiKeyStatus',
          hasApiKey: !!apiKey,
          apiKeyMasked: masked
        });
        break;
      }

      case 'getApiKeyStatus': {
        const apiKey = await this.secretManager.getApiKey();
        const masked = await this.secretManager.getMaskedApiKey();
        const llmProvider = await this.secretManager.getLlmProvider();
        const hasLlmKey = llmProvider === 'ollama' || Boolean((await this.secretManager.getLLMKey()).trim());
        this.postToWebview({
          command: 'apiKeyStatus',
          type: 'apiKeyStatus',
          hasApiKey: !!apiKey,
          apiKeyMasked: masked,
          llmProvider,
          hasLlmKey: llmProvider !== 'local' && hasLlmKey
        });
        break;
      }

      case 'batchProcessFolder': {
        await vscode.commands.executeCommand('pixelPilot.batchProcessFolder');
        break;
      }

      case 'getModels': {
        try {
          const models = await this.invokeApi.getModels();
          this.postToWebview({
            command: 'modelsLoaded',
            models
          });
        } catch {
          this.postToWebview({
            command: 'modelsLoaded',
            models: []
          });
        }
        break;
      }

      case 'generate': {
        const { prompt, model, options } = message;
        const clientRequestId = typeof message.requestId === 'string' && message.requestId.trim()
          ? message.requestId : undefined;
        const requestId = clientRequestId || `legacy-generate-${Date.now()}-${Math.random()}`;
        if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 4096) {
          vscode.window.showWarningMessage('Vui lòng nhập prompt để sinh ảnh.');
          this.postToWebview({ command: 'generationError', requestId: clientRequestId, message: 'Prompt rỗng' });
          break;
        }

        try {
          const target = this.captureGenerationTarget({ sessionId: message.sessionId, nodeId: message.nodeId });
          const fingerprint = fingerprintCanvasAction({
            action: 'generate', dataUrl: prompt, sessionId: target.sessionId || undefined, nodeId: target.nodeId || undefined,
            options: { model, generation: options }
          });
          const begin = this.canvasActionRuns.begin(requestId, fingerprint, true);
          if (begin.kind === 'conflict') {
            this.postToWebview({ command: 'generationConflict', requestId: clientRequestId });
            break;
          }
          if (begin.kind === 'existing') {
            this.postToWebview({ command: 'generationStatus', requestId: clientRequestId, state: begin.state });
            break;
          }
          const signal = this.canvasActionRuns.signal(requestId);
          this.postToWebview({ command: 'generationStarted', requestId: clientRequestId });
          await this.requireCanvasWorkspaceTrust();
          if (options?.engine === 'cloud') await this.requireCanvasCloudConsent('Runware', 'Sinh ảnh từ prompt (FLUX.1 schnell)');
          if (signal?.aborted) throw new Error('Generation cancelled.');
          const generated = await this.executeCanvasGeneration(prompt, model, options, (status, percentage) => {
            if (!signal?.aborted) this.postToWebview({ command: 'generationProgress', requestId: clientRequestId, status, percentage });
          }, signal);
          if (!this.canvasActionRuns.lockCommit(requestId)) throw new Error('Generation cancelled.');
          this.postToWebview({ command: 'generationCommitting', requestId: clientRequestId });
          const completed = await this.finishCanvasGeneration(target, prompt, generated.result, generated.imageName, options);
          this.canvasActionRuns.finish(requestId, 'succeeded');
          this.postToWebview({
            command: 'generationComplete',
            requestId: clientRequestId,
            ...completed,
            model: generated.result.metrics.model,
            latencyMs: generated.result.metrics.latencyMs,
            costUsd: generated.result.metrics.costUsd,
            seed: generated.result.seed ?? (typeof options?.seed === 'number' ? options.seed : undefined)
          });

          vscode.window.showInformationMessage(`✨ Sinh ảnh thành công: ${completed.savedPath || 'Pixel Pilot history'}`);
        } catch (err: any) {
          if (this.canvasActionRuns.wasCancelled(requestId)) {
            this.canvasActionRuns.finish(requestId, 'cancelled');
            this.postToWebview({ command: 'generationCancelled', requestId: clientRequestId });
          } else {
            this.canvasActionRuns.finish(requestId, 'failed');
            const friendly = describeProviderError(err);
            this.postToWebview({ command: 'generationError', requestId: clientRequestId, message: friendly.message,
              errorCode: friendly.code, errorAction: friendly.action, errorActionLabel: friendly.actionLabel, detail: friendly.detail });
            if (friendly.code === 'unknown') vscode.window.showErrorMessage(`Lỗi sinh ảnh: ${friendly.message}`);
          }
        }
        break;
      }

      case 'upscale': {
        // Legacy button/Studio messages use the same pinned, cancellable Canvas run.
        await this.handleMessage({
          ...message,
          command: 'applyAction',
          action: 'upscale',
          options: { ...message.options, factor: message.factor === 4 ? 4 : 2,
            forceLocal: true, insertSnippet: true }
        });
        break;
      }

      case 'applyAction': {
        const { action, dataUrl, options } = message;
        const clientRequestId = typeof message.requestId === 'string' && message.requestId.trim()
          ? message.requestId : undefined;
        const actionRequestId = clientRequestId || `legacy-canvas-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
        let actionStartedAt = 0;
        let runStarted = false;
        const postActionEvent = (event: Record<string, unknown>): void => {
          if (runStarted) {
            const state = event.command === 'actionComplete' ? 'succeeded'
              : event.command === 'actionError' ? 'failed'
                : event.command === 'actionCancelled' ? 'cancelled'
                  : event.command === 'previewReady' ? 'awaiting_apply' : undefined;
            if (state && !this.canvasActionRuns.finish(actionRequestId, state,
              typeof event.planId === 'string' ? event.planId : undefined)) {
              if (state !== 'cancelled' && this.canvasActionRuns.wasCancelled(actionRequestId)) {
                if (state === 'awaiting_apply' && typeof event.planId === 'string') {
                  this.previews.discard(event.planId);
                }
                postActionEvent({ command: 'actionCancelled' });
              }
              return;
            }
          }
          this.postToWebview({ ...event, requestId: clientRequestId });
        };
        if (!dataUrl) {
          vscode.window.showWarningMessage('Chưa có ảnh trên Canvas để xử lý.');
          postActionEvent({ command: 'actionError', message: 'No image' });
          break;
        }

        if (typeof action !== 'string' || !VALID_UI_ACTIONS.has(action)) {
          postActionEvent({ command: 'actionError', message: 'Unsupported image action.' });
          break;
        }
        let fingerprint: string;
        try {
          fingerprint = fingerprintCanvasAction({
            action, dataUrl, sessionId: message.sessionId, nodeId: message.nodeId, options
          });
        } catch {
          postActionEvent({ command: 'actionError', message: 'Invalid image action options.' });
          break;
        }
        const begin = this.canvasActionRuns.begin(actionRequestId, fingerprint, CANCELABLE_CANVAS_ACTIONS.has(action));
        if (begin.kind === 'conflict') {
          this.postToWebview({ command: 'actionConflict', requestId: clientRequestId,
            message: 'Request ID was reused with different image, action, or options.' });
          break;
        }
        if (begin.kind === 'existing') {
          if (begin.state === 'awaiting_apply' && begin.previewId) {
            const pending = this.previews.get(begin.previewId);
            if (pending && pending.expiresAt > Date.now()) {
              this.postToWebview({ command: 'previewReady', requestId: clientRequestId,
                previewUrl: `data:image/png;base64,${pending.payload.output.toString('base64')}`,
                originalUrl: dataUrl, operationLabel: 'FLUX.3 Klein box edit', planId: begin.previewId });
              break;
            }
          }
          this.postToWebview({ command: 'actionStatus', requestId: clientRequestId, state: begin.state });
          if (begin.state === 'succeeded') this.broadcastSessionState();
          break;
        }
        runStarted = true;
        const actionSignal = this.canvasActionRuns.signal(actionRequestId);
        const saveAction = (
          target: CanvasActionTarget, action: string, output: Buffer, fileName: string,
          options?: Record<string, unknown>, preview?: Buffer
        ) => this.saveCanvasAction(target, action, output, fileName, options, preview, actionSignal);

        try {
          const target = this.captureCanvasAction({ sessionId: message.sessionId, parentId: message.nodeId });
          await this.policy.requireTrustedWorkspace('Image editing');
          if (actionSignal?.aborted) throw new Error('Operation cancelled.');
          actionStartedAt = Date.now();
          postActionEvent({ command: 'actionStarted', label: `Đang thực hiện ${action}...` });
          const decodedInput = decodeImageInput(dataUrl);
          const buffer = decodedInput.buffer;
          const imageProc = ImageProcessor.getInstance();

          if (action === 'fluxBoxEdit' && options?.engine === 'inpaint') {
            // Fallback when FLUX.3 Klein is unavailable: boxes -> mask -> inpaint.
            // Runware FLUX.1 when a key is configured and cloud is allowed; otherwise ComfyUI, then Sharp.
            const request = await this.englishFluxRequest(validateFluxBoxEditInput({ imageId: 'canvas', ...(options || {}) }), actionSignal);
            if (request.regions.some(region => region.mode === 'move')) {
              throw new Error('Inpaint không di chuyển được đối tượng; chế độ Di chuyển cần FLUX.3 Klein. Hãy đổi vùng đó sang Sửa hoặc Xoá.');
            }
            const meta = await sharp(buffer).metadata();
            if (!meta.width || !meta.height) throw new Error('Không đọc được kích thước ảnh.');
            const hardMask = await regionAlphaMask(meta.width, meta.height, request.regions.map(region => region.sourceBox));
            // Soft edge: the model blends at the seam and the composite fades back to the original.
            const alphaMask = await featherMask(hardMask, Math.max(4, Math.round(Math.min(meta.width, meta.height) * 0.03)));
            const prompt = buildRegionInpaintPrompt(request.regions, request.instruction);
            const offline = vscode.workspace.getConfiguration('pixelPilot').get<boolean>('offlineMode', false) === true;
            const hasRunwareKey = Boolean((await this.secretManager.getApiKey()).trim());
            let output: Buffer | undefined;
            let provenance: { provider: string; mode: string; model: string; costUsd?: number; costStatus?: string; latencyMs?: number } | undefined;
            if (hasRunwareKey && !offline) {
              await this.policy.requireCloudConsent('Runware', `Inpaint theo ${request.regions.length} vùng (FLUX.1)`);
              const maskUri = `data:image/png;base64,${(await opaqueMask(alphaMask)).toString('base64')}`;
              const cloud = await this.runwareAdapter.inpaint(dataUrl, maskUri, prompt, actionSignal);
              if (actionSignal?.aborted) throw new Error('Provider request cancelled.');
              if (cloud.success && cloud.outputImageUri) {
                const raw = /^https?:\/\//i.test(cloud.outputImageUri)
                  ? Buffer.from(await (await fetch(cloud.outputImageUri, { signal: actionSignal })).arrayBuffer())
                  : decodeImageInput(cloud.outputImageUri).buffer;
                output = await compositeInsideMask(buffer, raw, alphaMask);
                provenance = { provider: 'runware', mode: 'model', model: 'runware:100@1 (FLUX.1 schnell inpaint)',
                  costUsd: cloud.metrics.costUsd, costStatus: cloud.metrics.costStatus, latencyMs: cloud.metrics.latencyMs };
              } else {
                const friendly = describeProviderError(cloud.error || '');
                if (friendly.code === 'missing_or_invalid_key' || friendly.code === 'runware_insufficient_credits') throw new Error(cloud.error);
              }
            }
            if (!output) {
              const maskUri = `data:image/png;base64,${alphaMask.toString('base64')}`;
              const comfy = await new ComfyUIAdapter().inpaint(dataUrl, maskUri, prompt, actionSignal);
              if (actionSignal?.aborted) throw new Error('Operation cancelled.');
              const resolved = await resolveAdapterImageResult(comfy, () => imageProc.inpaint(buffer, alphaMask), 'Local Content-Aware Inpainting');
              output = await compositeInsideMask(buffer, resolved.buffer, alphaMask);
              provenance = { ...resolved.provenance, latencyMs: Date.now() - actionStartedAt };
            }
            const editOptions = { regions: request.regions, instruction: request.instruction, engine: 'inpaint', prompt, ...provenance };
            const previewId = `preview-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
            const session = this.sessionManager.getSession(target.sessionId);
            const preview = this.previews.stage({
              previewId, sessionId: target.sessionId, parentNodeId: target.parentId,
              sourceRevision: session?.currentNodeId || '',
              payload: { target, action, output, fileName: `pixel_pilot_region_inpaint_${Date.now()}.png`, options: editOptions }
            });
            const modeLabel = provenance?.provider === 'runware' ? 'Runware FLUX.1' : provenance?.mode === 'model' ? 'ComfyUI' : 'điền vùng cơ bản (Sharp)';
            const costLabel = provenance?.costUsd === undefined ? '' : ` · $${provenance.costUsd.toFixed(4)}`;
            postActionEvent({ command: 'previewReady', previewUrl: `data:image/png;base64,${output.toString('base64')}`,
              originalUrl: dataUrl, planId: preview.previewId,
              operationLabel: `Inpaint theo vùng · ${modeLabel} · ${((provenance?.latencyMs || 0) / 1000).toFixed(1)}s${costLabel}` });
          } else if (action === 'fluxBoxEdit') {
            // Accepts { regions, instruction } or the legacy { box, description, instruction }.
            const request = await this.englishFluxRequest(validateFluxBoxEditInput({ imageId: 'canvas', ...(options || {}) }), actionSignal);
            await this.policy.requireCloudConsent('Runware', `FLUX.3 Klein region edit (${request.regions.length} vùng)`);
            const result = await this.runwareAdapter.editRegions(dataUrl, request.regions, request.instruction, actionSignal);
            if (actionSignal?.aborted) throw new Error('Provider request cancelled.');
            if (!result.success || !result.outputImageUri) throw new Error(result.error || 'FLUX.3 Klein không trả về ảnh.');
            const output = decodeImageInput(result.outputImageUri).buffer;
            const editOptions = {
              regions: request.regions, instruction: request.instruction,
              provider: 'runware', model: result.metrics.model,
              costUsd: result.metrics.costUsd, costStatus: result.metrics.costStatus,
              latencyMs: result.metrics.latencyMs
            };
            const previewId = `preview-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
            const session = this.sessionManager.getSession(target.sessionId);
            const preview = this.previews.stage({
              previewId, sessionId: target.sessionId, parentNodeId: target.parentId,
              sourceRevision: session?.currentNodeId || '',
              payload: { target, action, output, fileName: `pixel_pilot_flux_box_${Date.now()}.png`, options: editOptions }
            });
            const costLabel = result.metrics.costUsd === undefined ? 'chi phí: không rõ' : `$${result.metrics.costUsd.toFixed(4)}`;
            postActionEvent({ command: 'previewReady', previewUrl: `data:image/png;base64,${output.toString('base64')}`,
              originalUrl: dataUrl, planId: preview.previewId,
              operationLabel: `FLUX.3 Klein · ${request.regions.length} vùng · ${(result.metrics.latencyMs / 1000).toFixed(1)}s · ${costLabel}`,
              metrics: { model: result.metrics.model, latencyMs: result.metrics.latencyMs,
                costUsd: result.metrics.costUsd, costStatus: result.metrics.costStatus } });
          } else if (action === 'removeBackground') {
            let outBuf: Buffer | undefined;
            let provenance: { provider: string; mode: string; model: string; costUsd?: number; costStatus?: string } = {
              provider: 'sharp', mode: 'basic', model: 'Native background removal (corner-color)'
            };
            const comfy = new ComfyUIAdapter();
            const comfyReady = await comfy.ping(actionSignal) && Boolean(await comfy.getAvailableRmbgNode(actionSignal));
            if (actionSignal?.aborted) throw new Error('Operation cancelled.');
            if (comfyReady) {
              try {
                const res = await comfy.removeBackground(dataUrl, { signal: actionSignal });
                if (actionSignal?.aborted) throw new Error('Operation cancelled.');
                if (res.success && res.outputImageUri) {
                  outBuf = decodeImageInput(res.outputImageUri).buffer;
                  provenance = { ...backgroundRemovalProvenance(res, 'comfyui'),
                    costUsd: res.metrics.costUsd, costStatus: res.metrics.costStatus };
                }
              } catch (error) {
                if (actionSignal?.aborted) throw error;
                /* Use the basic local cutout below. */
              }
            } else {
              const runwareKey = await this.secretManager.getApiKey();
              if (runwareKey && runwareKey.trim().length > 10) {
                await this.policy.requireCloudConsent('Runware', 'Background removal');
                try {
                  const adapter = new RunwareAdapter(runwareKey, () => this.secretManager.getApiKey());
                  const res = await adapter.removeBackground(dataUrl, { signal: actionSignal });
                  if (actionSignal?.aborted) throw new Error('Operation cancelled.');
                  if (res.success && res.outputImageUri) {
                    outBuf = decodeImageInput(res.outputImageUri).buffer;
                    provenance = { ...backgroundRemovalProvenance(res, 'runware'),
                      costUsd: res.metrics.costUsd, costStatus: res.metrics.costStatus };
                  }
                } catch (error) {
                  if (actionSignal?.aborted) throw error;
                  /* Use the basic local cutout below. */
                }
              }
            }
            if (actionSignal?.aborted) throw new Error('Operation cancelled.');
            if (!outBuf) outBuf = await imageProc.removeBackground(buffer);

            const savedResult = await saveAction(target, action, outBuf, `pixel_pilot_cutout_${Date.now()}.png`, {
              ...options, latencyMs: Date.now() - actionStartedAt, ...provenance
            });
            const modeLabel = provenance.mode === 'basic' ? 'xử lý cơ bản' :
              provenance.provider === 'runware' ? 'Runware' : provenance.provider === 'comfyui' ? 'ComfyUI' : 'nguồn chưa xác định';
            postActionEvent({
              command: 'actionComplete',
              dataUrl: savedResult.dataUrl,
              sessionId: savedResult.sessionId,
              nodeId: savedResult.nodeId,
              savedPath: savedResult.relativePath,
              message: `Tách nền hoàn tất bằng ${modeLabel}.`
            });
            vscode.window.showInformationMessage(`✨ Tách nền bằng ${modeLabel}: ${savedResult.relativePath}`);
          } else if (action === 'upscale') {
            const factor: 2 | 4 = options?.factor === 4 ? 4 : 2;
            let outBuf: Buffer | undefined;
            let provenance: { provider: string; mode: string; model: string; costUsd?: number; costStatus?: string } = {
              provider: 'sharp', mode: 'basic', model: `Sharp Lanczos3 + sharpen upscale ${factor}x`
            };
            if (!options?.forceLocal) {
              const comfy = new ComfyUIAdapter();
              const comfyOnline = await comfy.ping(actionSignal);
              if (actionSignal?.aborted) throw new Error('Operation cancelled.');
              if (comfyOnline) {
                try {
                  const res = await comfy.upscale(dataUrl, factor, actionSignal);
                  if (actionSignal?.aborted) throw new Error('Operation cancelled.');
                  if (res.success && res.outputImageUri) {
                    outBuf = decodeImageInput(res.outputImageUri).buffer;
                    const model = res.metrics.model;
                    const isComfyModel = /^ComfyUI\b/i.test(model);
                    const isSharpBasic = /^Sharp Lanczos3 \+ sharpen upscale\b/i.test(model);
                    provenance = { provider: isComfyModel ? 'comfyui' : isSharpBasic ? 'sharp' : 'unknown',
                      mode: isComfyModel ? 'model' : isSharpBasic ? 'basic' : 'unknown', model,
                      costUsd: res.metrics.costUsd, costStatus: res.metrics.costStatus };
                  }
                } catch (error) {
                  if (actionSignal?.aborted) throw error;
                  /* Use local Sharp upscale below. */
                }
              } else {
                const runwareKey = await this.secretManager.getApiKey();
                if (runwareKey && runwareKey.trim().length > 10) {
                  await this.policy.requireCloudConsent('Runware', `Upscale ${factor}x`);
                  try {
                    const adapter = new RunwareAdapter(runwareKey, () => this.secretManager.getApiKey());
                    const res = await adapter.upscale(dataUrl, factor, actionSignal);
                    if (actionSignal?.aborted) throw new Error('Operation cancelled.');
                    const resolved = await resolveAdapterImageResult(res, () => imageProc.upscale(buffer, factor),
                      `Sharp Lanczos3 + sharpen upscale ${factor}x`);
                    outBuf = resolved.buffer;
                    provenance = resolved.provenance;
                  } catch (error) {
                    if (actionSignal?.aborted) throw error;
                    /* Use local Sharp upscale below. */
                  }
                }
              }
            }
            if (actionSignal?.aborted) throw new Error('Operation cancelled.');
            if (!outBuf) outBuf = await imageProc.upscale(buffer, factor);
            const { forceLocal: _forceLocal, insertSnippet: _insertSnippet, ...upscaleOptions } = options || {};
            const savedResult = await saveAction(target, action, outBuf, `pixel_pilot_upscale_${factor}x_${Date.now()}.png`, {
              ...upscaleOptions, factor, latencyMs: Date.now() - actionStartedAt, ...provenance
            });
            const modeLabel = provenance.mode === 'basic' ? 'Sharp (Lanczos3 + sharpen)' :
              provenance.provider === 'runware' ? 'Runware' : provenance.provider === 'comfyui' ? 'ComfyUI' : 'nguồn chưa xác định';
            postActionEvent({
              command: 'actionComplete',
              dataUrl: savedResult.dataUrl,
              sessionId: savedResult.sessionId,
              nodeId: savedResult.nodeId,
              savedPath: savedResult.relativePath,
              message: `Phóng to ${factor}x hoàn tất bằng ${modeLabel}.`
            });
            if (options?.insertSnippet && this.isCanvasTargetCurrent({ sessionId: target.sessionId, parentId: savedResult.nodeId })) {
              try {
                await FileSystemUtils.autoInsertImageSnippet(savedResult.relativePath, `Upscaled ${factor}x Image`);
              } catch (snippetError: any) {
                vscode.window.showWarningMessage(`Ảnh đã lưu, nhưng không thể chèn snippet: ${snippetError?.message || snippetError}`);
              }
            }
            vscode.window.showInformationMessage(`✨ Phóng to ${factor}x bằng ${modeLabel}: ${savedResult.relativePath}`);
          } else if (action === 'enhance') {
            const type = options?.type || 'clarity';
            let adapterResult: AIResult | undefined;
            const runwareKey = await this.secretManager.getApiKey();
            if (runwareKey && runwareKey.trim().length > 10) {
              await this.policy.requireCloudConsent('Runware', `Enhance ${type}`);
              if (actionSignal?.aborted) throw new Error('Operation cancelled.');
              try {
                const adapter = new RunwareAdapter(runwareKey, () => this.secretManager.getApiKey());
                adapterResult = await adapter.enhanceImage(dataUrl, type, actionSignal);
                if (actionSignal?.aborted) throw new Error('Operation cancelled.');
              } catch (error) {
                if (actionSignal?.aborted) throw error;
                /* Use local Sharp enhancement below. */
              }
            }
            if (actionSignal?.aborted) throw new Error('Operation cancelled.');
            const resolved = await resolveAdapterImageResult(adapterResult, () => imageProc.enhance(buffer, type),
              `Sharp local enhance (${type})`);
            const savedResult = await saveAction(target, action, resolved.buffer, `pixel_pilot_enhanced_${Date.now()}.png`,
              { ...options, latencyMs: Date.now() - actionStartedAt, ...resolved.provenance });
            const modeLabel = resolved.provenance.provider === 'runware' ? 'Runware' :
              resolved.provenance.mode === 'basic' ? 'Sharp cơ bản' : 'nguồn chưa xác định';
            postActionEvent({
              command: 'actionComplete',
              dataUrl: savedResult.dataUrl,
              sessionId: savedResult.sessionId,
              nodeId: savedResult.nodeId,
              savedPath: savedResult.relativePath,
              message: `Làm nét ảnh bằng ${modeLabel}.`
            });
            vscode.window.showInformationMessage(`✨ Làm nét ảnh bằng ${modeLabel}: ${savedResult.relativePath}`);
          } else if (action === 'mask') {
            const maskResult = await new ComfyUIAdapter().extractMask(dataUrl, actionSignal);
            if (actionSignal?.aborted) throw new Error('Operation cancelled.');
            const resolved = await resolveAdapterImageResult(maskResult, () => imageProc.extractMask(buffer), 'Local binary mask (corner-color heuristic)');
            const savedResult = await saveAction(target, action, resolved.buffer, `pixel_pilot_mask_${Date.now()}.png`,
              { ...options, latencyMs: Date.now() - actionStartedAt, ...resolved.provenance });
            const modeLabel = resolved.provenance.mode === 'model' ? 'model ComfyUI' :
              resolved.provenance.mode === 'basic' ? 'xử lý cơ bản' : 'nguồn chưa xác định';
            postActionEvent({
              command: 'actionComplete',
              dataUrl: savedResult.dataUrl,
              sessionId: savedResult.sessionId,
              nodeId: savedResult.nodeId,
              savedPath: savedResult.relativePath,
              message: `Trích xuất mask bằng ${modeLabel}.`
            });
            vscode.window.showInformationMessage(`✨ Trích xuất mask bằng ${modeLabel}: ${savedResult.relativePath}`);
          } else if (action === 'canny' || action === 'edgeDetection') {
            const cannyResult = await new ComfyUIAdapter().detectEdges(dataUrl, 'canny', actionSignal);
            if (actionSignal?.aborted) throw new Error('Operation cancelled.');
            const resolved = await resolveAdapterImageResult(cannyResult, () => imageProc.detectEdges(buffer, 'canny'), 'Local Sobel edge detector');
            const savedResult = await saveAction(target, action, resolved.buffer, `pixel_pilot_canny_${Date.now()}.png`,
              { ...options, latencyMs: Date.now() - actionStartedAt, ...resolved.provenance });
            const modeLabel = resolved.provenance.mode === 'model' ? 'ComfyUI Canny' :
              resolved.provenance.mode === 'basic' ? 'Sobel cơ bản' : 'nguồn chưa xác định';
            postActionEvent({
              command: 'actionComplete',
              dataUrl: savedResult.dataUrl,
              sessionId: savedResult.sessionId,
              nodeId: savedResult.nodeId,
              savedPath: savedResult.relativePath,
              message: `Dò biên bằng ${modeLabel}.`
            });
            vscode.window.showInformationMessage(`✨ Dò biên bằng ${modeLabel}: ${savedResult.relativePath}`);
          } else if (action === 'lineart' || action === 'lineExtraction') {
            const outBuf = await imageProc.detectEdges(buffer, 'lineart');
            const savedResult = await saveAction(target, action, outBuf, `pixel_pilot_lineart_${Date.now()}.png`,
              { ...options, latencyMs: Date.now() - actionStartedAt, provider: 'sharp', mode: 'basic', model: 'Local Sobel line art' });
            postActionEvent({
              command: 'actionComplete',
              dataUrl: savedResult.dataUrl,
              sessionId: savedResult.sessionId,
              nodeId: savedResult.nodeId,
              savedPath: savedResult.relativePath
            });
            vscode.window.showInformationMessage(`✨ Trích xuất Lineart thành công: ${savedResult.relativePath}`);
          } else if (action === 'depth') {
            const depthResult = await new ComfyUIAdapter().detectEdges(dataUrl, 'depth', actionSignal);
            if (actionSignal?.aborted) throw new Error('Operation cancelled.');
            const resolved = await resolveAdapterImageResult(depthResult, () => imageProc.detectEdges(buffer, 'depth'), 'Local luminance-based depth approximation');
            const savedResult = await saveAction(target, action, resolved.buffer, `pixel_pilot_depth_${Date.now()}.png`,
              { ...options, latencyMs: Date.now() - actionStartedAt, ...resolved.provenance });
            const modeLabel = resolved.provenance.mode === 'model' ? 'Depth Anything V2' :
              resolved.provenance.mode === 'basic' ? 'ước lượng độ sáng cơ bản' : 'nguồn chưa xác định';
            postActionEvent({
              command: 'actionComplete',
              dataUrl: savedResult.dataUrl,
              sessionId: savedResult.sessionId,
              nodeId: savedResult.nodeId,
              savedPath: savedResult.relativePath,
              message: `Tạo ảnh độ sâu bằng ${modeLabel}.`
            });
            vscode.window.showInformationMessage(`✨ Tạo ảnh độ sâu bằng ${modeLabel}: ${savedResult.relativePath}`);
          } else if (action === 'extend') {
            const direction = options?.direction || 'all';
            const extendResult = await new ComfyUIAdapter().extendCanvas(dataUrl, direction, undefined, actionSignal);
            if (actionSignal?.aborted) throw new Error('Operation cancelled.');
            const resolved = await resolveAdapterImageResult(extendResult, () => imageProc.extendCanvas(buffer, direction), 'Local canvas expansion (solid border)');
            const savedResult = await saveAction(target, action, resolved.buffer, `pixel_pilot_extended_${Date.now()}.png`,
              { ...options, latencyMs: Date.now() - actionStartedAt, ...resolved.provenance });
            const modeLabel = resolved.provenance.mode === 'model' ? 'model ComfyUI' :
              resolved.provenance.mode === 'basic' ? 'viền màu cơ bản' : 'nguồn chưa xác định';
            postActionEvent({
              command: 'actionComplete',
              dataUrl: savedResult.dataUrl,
              sessionId: savedResult.sessionId,
              nodeId: savedResult.nodeId,
              savedPath: savedResult.relativePath,
              message: `Mở rộng khung bằng ${modeLabel}.`
            });
            vscode.window.showInformationMessage(`✨ Mở rộng khung bằng ${modeLabel}: ${savedResult.relativePath}`);
          } else if (action === 'caption') {
            const captionResult = await new ComfyUIAdapter().generateCaption(dataUrl);
            const captionText = captionResult.textResult || await imageProc.generateCaption(buffer);
            const isModelCaption = Boolean(captionResult.textResult && /^Florence-2\b/.test(captionResult.metrics.model));
            const captionMode = isModelCaption ? 'Florence-2' : 'metadata ảnh cục bộ';
            const captionMetrics: NodeMetrics = {
              model: isModelCaption ? captionResult.metrics.model : 'Local image metadata description (Sharp; no visual understanding)',
              latencyMs: Date.now() - actionStartedAt, costUsd: 0, costStatus: 'estimated'
            };
            this.recordCanvasCaption(target, captionText, captionMetrics);
            postActionEvent({ command: 'actionComplete', sessionId: target.sessionId, nodeId: target.parentId,
              message: `Mô tả ảnh bằng ${captionMode}.` });
            vscode.window.showInformationMessage(`📝 Mô tả bằng ${captionMode}: ${captionText}`);
          } else if (action === 'recolor') {
            const subject = options?.subject || 'hair';
            const color = options?.color || 'cyan';
            const outBuf = await imageProc.recolor(buffer, subject, color);
            const savedResult = await saveAction(target, action, outBuf, `pixel_pilot_recolor_${Date.now()}.png`, {
              ...options, latencyMs: Date.now() - actionStartedAt, provider: 'local-hybrid', mode: 'model',
              model: 'Python ONNX selective mask + ComfyUI foreground + Sharp recolor', costUsd: 0, costStatus: 'estimated'
            });
            postActionEvent({
              command: 'actionComplete',
              dataUrl: savedResult.dataUrl,
              sessionId: savedResult.sessionId,
              nodeId: savedResult.nodeId,
              savedPath: savedResult.relativePath,
              message: 'Đổi màu chọn lọc bằng ONNX, ComfyUI và Sharp.'
            });
            vscode.window.showInformationMessage(`✨ Đổi màu ${subject} (${color}) thành công: ${savedResult.relativePath}`);
          } else if (action === 'styleTransfer') {
            const style = options?.style || 'anime';
            const styleResult = await new ComfyUIAdapter().styleTransfer(dataUrl, style, undefined, actionSignal);
            if (actionSignal?.aborted) throw new Error('Operation cancelled.');
            const resolved = await resolveAdapterImageResult(styleResult, () => imageProc.styleTransfer(buffer, style), `Local style filter (${style})`);
            const savedResult = await saveAction(target, action, resolved.buffer, `pixel_pilot_style_${style}_${Date.now()}.png`,
              { ...options, latencyMs: Date.now() - actionStartedAt, ...resolved.provenance });
            const modeLabel = resolved.provenance.mode === 'model' ? 'model ComfyUI' :
              resolved.provenance.mode === 'basic' ? 'bộ lọc cục bộ' : 'nguồn chưa xác định';
            postActionEvent({
              command: 'actionComplete',
              dataUrl: savedResult.dataUrl,
              sessionId: savedResult.sessionId,
              nodeId: savedResult.nodeId,
              savedPath: savedResult.relativePath,
              message: `Chuyển phong cách bằng ${modeLabel}.`
            });
            vscode.window.showInformationMessage(`✨ Chuyển phong cách ${style} bằng ${modeLabel}: ${savedResult.relativePath}`);
          } else if (action === 'vectorize') {
            const { svgString, previewBuffer } = await imageProc.vectorize(buffer);
            const savedResult = await saveAction(target, action, Buffer.from(svgString, 'utf-8'), `pixel_pilot_vector_${Date.now()}.svg`, {
              ...options, latencyMs: Date.now() - actionStartedAt, provider: 'sharp', mode: 'basic',
              model: 'Local 48x64 color-quantized SVG tracer (Sharp)', costUsd: 0, costStatus: 'estimated'
            }, previewBuffer);
            postActionEvent({
              command: 'actionComplete',
              dataUrl: savedResult.dataUrl,
              sessionId: savedResult.sessionId,
              nodeId: savedResult.nodeId,
              savedPath: savedResult.relativePath,
              message: 'SVG đã tạo bằng phương pháp lượng tử hóa ảnh cục bộ.'
            });
            vscode.window.showInformationMessage(`✨ SVG lượng tử hóa ảnh cục bộ: ${savedResult.relativePath}`);
          } else if (action === 'inpaint') {
            let maskBuffer: Buffer | undefined;
            if (options?.maskDataUrl) {
              const maskB64 = options.maskDataUrl.replace(/^data:image\/\w+;base64,/, '');
              maskBuffer = Buffer.from(maskB64, 'base64');
            }
            const inpaintResult = maskBuffer
              ? await new ComfyUIAdapter().inpaint(dataUrl, options.maskDataUrl, options?.prompt || 'natural detailed restoration matching the surrounding image', actionSignal)
              : undefined;
            if (actionSignal?.aborted) throw new Error('Operation cancelled.');
            const resolved = await resolveAdapterImageResult(inpaintResult, () => imageProc.inpaint(buffer, maskBuffer), 'Local Content-Aware Inpainting');
            const savedResult = await saveAction(target, action, resolved.buffer, `pixel_pilot_inpaint_${Date.now()}.png`,
              { ...options, latencyMs: Date.now() - actionStartedAt, ...resolved.provenance });
            const modeLabel = resolved.provenance.mode === 'model' ? 'model ComfyUI' :
              resolved.provenance.mode === 'basic' ? 'điền vùng cơ bản' : 'nguồn chưa xác định';
            postActionEvent({
              command: 'actionComplete',
              dataUrl: savedResult.dataUrl,
              sessionId: savedResult.sessionId,
              nodeId: savedResult.nodeId,
              savedPath: savedResult.relativePath,
              message: `Inpaint hoàn tất bằng ${modeLabel}.`
            });
            vscode.window.showInformationMessage(`✨ Inpaint bằng ${modeLabel}: ${savedResult.relativePath}`);
          } else if (action === 'imageToCode') {
            const codeGen = CodeGenService.getInstance();
            const framework = ['react-tailwind', 'html-tailwind', 'html-css', 'vue-tailwind'].includes(options?.framework)
              ? options.framework : 'react-tailwind';
            const codeRes = await codeGen.generateCodeFromImage({
              imageBuffer: buffer,
              imageMimeType: decodedInput.mimeType,
              framework
            });
            const language = framework === 'react-tailwind' ? 'typescriptreact' : framework === 'vue-tailwind' ? 'vue' : 'html';
            await codeGen.openInEditor(codeRes.code, codeRes.suggestedFileName, language);
            postActionEvent({ command: 'actionComplete' });
            vscode.window.showInformationMessage(`✅ Đã sinh mã ${codeRes.framework} và mở trong editor!`);
          } else if (action === 'ocr') {
            const ocrService = OCRService.getInstance();
            const ocrRes = await ocrService.extractText(buffer, decodedInput.mimeType);
            if (ocrRes.fullText) {
              await vscode.env.clipboard.writeText(ocrRes.fullText);
              // Open the text beside the image so it can be edited or saved, not only pasted.
              const doc = await vscode.workspace.openTextDocument({ language: 'markdown', content: ocrRes.fullText });
              await vscode.window.showTextDocument(doc, { preview: false, viewColumn: vscode.ViewColumn.Beside });
            }
            postActionEvent({ command: 'actionComplete', message: ocrRes.fullText
              ? `OCR: ${ocrRes.fullText.length} ký tự — đã mở trong editor và copy vào clipboard.`
              : 'OCR không phát hiện văn bản trong ảnh.' });
          } else if (action === 'compress') {
            const format: 'webp' | 'avif' | 'jpeg' | 'png' = ['webp', 'avif', 'jpeg', 'png'].includes(options?.format) ? options.format : 'webp';
            const quality = Number.isInteger(options?.quality) ? Math.min(100, Math.max(30, options.quality)) : 85;
            const maxWidth = Number.isInteger(options?.maxWidth) && options.maxWidth > 0 ? options.maxWidth as number : undefined;
            // JPEG has no alpha: flatten transparent pixels onto white instead of Sharp's default black.
            const source = format === 'jpeg' ? await sharp(buffer).flatten({ background: '#ffffff' }).toBuffer() : buffer;
            const comp = await imageProc.processImage(source, { format, quality, width: maxWidth });
            const ext = format === 'jpeg' ? 'jpg' : format;
            const savedResult = await FileSystemUtils.saveImageToWorkspace(comp, `pixel_pilot_compressed_${Date.now()}.${ext}`);
            const summary = compressionSummary(buffer.byteLength, comp.byteLength);
            postActionEvent({ command: 'actionComplete', savedPath: savedResult.relativePath, sessionId: target.sessionId, nodeId: target.parentId,
              message: `Đã nén ${format.toUpperCase()} ${quality}%: ${summary} → ${savedResult.relativePath}` });
          } else if (action === 'exportIcons') {
            const platform: IconPlatform = ICON_PLATFORMS.includes(options?.platform) ? options.platform : 'web';
            const appName = vscode.workspace.workspaceFolders?.[0]?.name || 'App';
            const iconSet = await buildIconSet(buffer, platform, appName);
            const bundle = await FileSystemUtils.saveFileBundle(iconSet.files, `pixel_pilot_icons_${platform}_${Date.now()}`);
            postActionEvent({ command: 'actionComplete', savedPath: bundle.relativeDirectory, sessionId: target.sessionId, nodeId: target.parentId,
              message: `Đã xuất ${bundle.files.length} file icon (${platform}) vào ${bundle.relativeDirectory}` });
            const actions = iconSet.htmlSnippet ? ['Chèn thẻ <head>', 'Mở thư mục'] : ['Mở thư mục'];
            void vscode.window.showInformationMessage(`✅ Đã xuất ${bundle.files.length} file icon vào ${bundle.relativeDirectory}`, ...actions)
              .then(async choice => {
                if (choice === 'Mở thư mục') await vscode.commands.executeCommand('revealFileInOS', bundle.directory);
                if (choice === 'Chèn thẻ <head>' && iconSet.htmlSnippet) {
                  const editor = vscode.window.activeTextEditor;
                  if (editor) await editor.insertSnippet(new vscode.SnippetString(iconSet.htmlSnippet.replace(/\$/g, '\\$')));
                  else await vscode.env.clipboard.writeText(iconSet.htmlSnippet);
                }
              });
          } else {
            throw new Error(`Unsupported image action: ${action}`);
          }
        } catch (err: any) {
          const wasCancelled = this.canvasActionRuns.wasCancelled(actionRequestId);
          if (wasCancelled) postActionEvent({ command: 'actionCancelled' });
          else {
            const friendly = describeProviderError(err);
            postActionEvent({ command: 'actionError', message: friendly.message, errorCode: friendly.code,
              errorAction: friendly.action, errorActionLabel: friendly.actionLabel, detail: friendly.detail });
            if (friendly.code === 'unknown') vscode.window.showErrorMessage(`Lỗi ${action}: ${friendly.message}`);
          }
        }
        break;
      }

      case 'cancelCanvasAction': {
        const requestId = typeof message.requestId === 'string' ? message.requestId : '';
        this.canvasActionRuns.cancel(requestId);
        break;
      }

      case 'diagnoseSetup': {
        await vscode.commands.executeCommand('pixelPilot.diagnoseSetup');
        break;
      }

      case 'detectRegions': {
        // Smart select: Gemini finds the named object and returns Klein-ready 0–1000 boxes.
        const requestId = typeof message.requestId === 'string' ? message.requestId : '';
        const query = typeof message.query === 'string' ? message.query.trim().slice(0, 200) : '';
        try {
          if (!query) throw new Error('Hãy nhập đối tượng cần tìm, ví dụ "cái đèn".');
          if (vscode.workspace.getConfiguration('pixelPilot').get<boolean>('offlineMode', false) === true) {
            throw new Error('Offline mode đang bật nên không gọi Gemini được.');
          }
          const llmProvider = await this.secretManager.getLlmProvider();
          const apiKey = llmProvider === 'gemini' ? (await this.secretManager.getLLMKey()).trim() : '';
          if (!apiKey) throw new Error('Chưa cấu hình Gemini API key. Thêm GEMINI_API_KEY vào .env hoặc nhập key LLM.');
          await this.policy.requireCloudConsent('Gemini', 'Tìm vùng đối tượng trong ảnh');
          const decoded = decodeImageInput(message.dataUrl);
          const result = await detectRegions(apiKey, decoded.buffer, decoded.mimeType, query);
          this.postToWebview({ command: 'regionsDetected', requestId, query, regions: result.regions, model: result.model, latencyMs: result.latencyMs });
        } catch (error) {
          const friendly = describeProviderError(error);
          this.postToWebview({ command: 'regionsDetectError', requestId, query, message: friendly.message,
            errorAction: friendly.action, errorActionLabel: friendly.actionLabel });
        }
        break;
      }

      case 'openApiKeyPrompt': {
        await vscode.commands.executeCommand('pixelPilot.setApiKey');
        const apiKey = await this.secretManager.getApiKey();
        const masked = await this.secretManager.getMaskedApiKey();
        this.postToWebview({
          command: 'apiKeyStatus',
          type: 'apiKeyStatus',
          hasApiKey: !!apiKey,
          apiKeyMasked: masked
        });
        break;
      }

      case 'browseImage': {
        const fileUris = await vscode.window.showOpenDialog({
          canSelectMany: false,
          filters: { 'Images': ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'svg'] },
          openLabel: 'Mở ảnh vào Studio'
        });
        if (fileUris && fileUris[0]) {
          const filePath = fileUris[0].fsPath;
          const buf = await fs.promises.readFile(filePath);
          const ext = path.extname(filePath).slice(1) || 'png';
          const mime = imageMimeType(ext);
          const dataUrl = `data:${mime};base64,${buf.toString('base64')}`;
          const cachedPath = await this.assetStorage.saveToCache(buf, ext);
          this.sessionManager.createSession(cachedPath, path.basename(filePath));
          this.broadcastSessionState();
          this.postToWebview({
            command: 'setImage',
            dataUrl,
            filePath: path.basename(filePath)
          });
        }
        break;
      }

      case 'exportImage': {
        if (typeof message.dataUrl === 'string' && message.dataUrl) await this.exportImageWithPreset(message.dataUrl);
        break;
      }

      case 'insertSnippet': {
        const { relativePath, altText } = message;
        if (relativePath) {
          await FileSystemUtils.autoInsertImageSnippet(relativePath, altText || 'Pixel Pilot Image');
        }
        break;
      }

      case 'chatMessage': {
        await this.handleCopilotChat(message);
        break;
      }

      case 'confirmationResponse': {
        const token = typeof message.token === 'string' ? message.token : '';
        this.confirmationBroker.settle(token, message.approved === true);
        break;
      }

      case 'plan.apply': {
        const previewId = typeof message.previewId === 'string' ? message.previewId : message.planId;
        const pending = typeof previewId === 'string' ? this.previews.get(previewId) : undefined;
        if (!previewId || !pending) {
          this.postToWebview({ command: 'actionError', message: 'Preview đã hết hạn hoặc không còn khả dụng.' });
          break;
        }
        try {
          const outcome = await this.previews.apply(previewId,
            () => this.sessionManager.getSession(pending.sessionId)?.currentNodeId || '',
            async (preview) => {
              const { target, action, output, fileName, options } = preview.payload;
              const saved = await this.saveCanvasAction(target, action, output, fileName, options);
              return {
                dataUrl: saved.dataUrl, savedPath: saved.relativePath, sessionId: saved.sessionId, nodeId: saved.nodeId,
                metrics: {
                  model: typeof options.model === 'string' ? options.model : 'Unknown',
                  latencyMs: typeof options.latencyMs === 'number' ? options.latencyMs : 0,
                  costUsd: typeof options.costUsd === 'number' ? options.costUsd : undefined,
                  costStatus: options.costStatus === 'actual' || options.costStatus === 'estimated' ? options.costStatus : 'unknown'
                }
              };
            });
          if (outcome.status === 'applied') this.postToWebview({ command: 'actionComplete', ...outcome.value,
            message: 'Đã áp dụng kết quả FLUX.3 Klein vào lịch sử.' });
          else if (outcome.status === 'stale') this.postToWebview({ command: 'actionError', message: 'Ảnh nguồn đã thay đổi. Hãy tạo preview mới trước khi áp dụng.' });
          else this.postToWebview({ command: 'actionError', message: 'Preview đã hết hạn hoặc không còn khả dụng.' });
        } catch (error: any) {
          this.postToWebview({ command: 'actionError', message: error?.message || 'Không thể áp dụng preview.' });
        }
        break;
      }

      case 'plan.discard': {
        const previewId = typeof message.previewId === 'string' ? message.previewId : message.planId;
        if (typeof previewId === 'string') this.previews.discard(previewId);
        this.postToWebview({ command: 'previewDiscarded', previewId });
        break;
      }

      case 'copilotRequest': {
        const parsed = parseRunRequest(message.request);
        if (!parsed.ok) {
          this.postToWebview({ type: 'copilotError', requestId: parsed.error.requestId, error: parsed.error });
          break;
        }
        const request = parsed.value;
          const startedAt = Date.now();
          this.telemetry.record({ requestId: request.requestId, command: request.command, outcome: 'started', toolName: request.toolName });
        try {
          if (request.command === 'chat' || request.command === 'analyze') {
            await this.webviewBridge.dispatch(request.requestId, async () => {
              this.runLifecycle.start(request.requestId);
              try {
                await this.handleCopilotChat({ text: request.text, sessionId: request.sessionId, requestId: request.requestId });
              } finally {
                this.runLifecycle.finish(request.requestId);
              }
            }, JSON.stringify(request));
            this.postToWebview({ type: 'copilotCompleted', requestId: request.requestId, metrics: { latencyMs: Date.now() - startedAt } });
            this.telemetry.record({ requestId: request.requestId, command: request.command, outcome: 'succeeded', latencyMs: Date.now() - startedAt });
            break;
          }
          if (request.command === 'tool') {
            const isPriorityTool = request.toolName?.startsWith('image.') === true;
            const call = isPriorityTool ? undefined : this.copilotOrchestrator.validateTool(request.toolName, request.args || {});
            const session = request.sessionId ? this.sessionManager.getSession(request.sessionId) : this.sessionManager.getActiveSession();
            if (!session) throw new Error('No active image session.');
            const nodeId = request.nodeId || session.currentNodeId;
            const node = session.nodes[nodeId];
            if (!node) throw new Error('Pinned context node no longer exists.');
            const image = node.outputImageUri || node.inputImageUri;
            if (!image && request.toolName !== 'image.generate' && call?.intent.operation !== 'generate') throw new Error('An image is required for this tool.');
            const completedNodeId = await this.webviewBridge.dispatch(request.requestId, async () => {
              this.runLifecycle.start(request.requestId);
              try {
                if (isPriorityTool) {
                  const result = await this.priorityTools.run({
                    requestId: request.requestId, sessionId: session.sessionId,
                    parentId: nodeId, toolName: request.toolName!,
                    args: request.args || {}, signal: this.runLifecycle.signal(request.requestId)
                  });
                  this.broadcastSessionState();
                  return result.nodeId;
                }
                return await this.runCopilotOperation(session.sessionId, image, call!.intent.operation, call!.intent, call!.intent.promptText || '', request.requestId, nodeId);
              } finally {
                this.runLifecycle.finish(request.requestId);
              }
            }, JSON.stringify(request));
            this.postToWebview({ type: 'copilotCompleted', requestId: request.requestId, nodeId: completedNodeId });
            this.telemetry.record({ requestId: request.requestId, command: request.command, outcome: 'succeeded', toolName: request.toolName, latencyMs: Date.now() - startedAt });
            break;
          }
          if (this.priorityTools.cancel(request.targetRequestId!) || this.runLifecycle.cancel(request.targetRequestId!)) {
            this.postToWebview({ type: 'copilotCancelled', requestId: request.targetRequestId });
            this.telemetry.record({ requestId: request.targetRequestId!, command: 'cancel', outcome: 'cancelled', latencyMs: Date.now() - startedAt });
          } else {
            this.postToWebview({ type: 'copilotCancelled', requestId: request.targetRequestId || request.requestId });
          }
        } catch (error: any) {
          if ((error instanceof CopilotError && error.code === 'cancelled') || /^Operation cancelled\.?$/i.test(error?.message || '')) {
            this.postToWebview({ type: 'copilotCancelled', requestId: request.requestId });
            this.telemetry.record({ requestId: request.requestId, command: request.command, outcome: 'cancelled', toolName: request.toolName, latencyMs: Date.now() - startedAt });
          } else {
            this.postToWebview({ type: 'copilotError', requestId: request.requestId, error: { code: 'invalid_message', message: error?.message || String(error) } });
            this.telemetry.record({ requestId: request.requestId, command: request.command, outcome: 'failed', toolName: request.toolName, latencyMs: Date.now() - startedAt });
          }
        }
        break;
      }

      case 'webviewReady': {
        let activeSession = this.sessionManager.getActiveSession();
        if (!activeSession) {
          activeSession = this.sessionManager.createSession('', 'Cuộc trò chuyện mới');
        }

        const apiKey = await this.secretManager.getApiKey();
        if (apiKey) {
          this.runwareAdapter.setApiKey(apiKey);
        }
        const masked = await this.secretManager.getMaskedApiKey();
        this.postToWebview({
          type: 'apiKeyStatus',
          hasApiKey: !!apiKey,
          apiKeyMasked: masked
        });

        const llmKey = await this.secretManager.getLlmApiKey();
        const llmProvider = await this.secretManager.getLlmProvider();
        const llmMasked = await this.secretManager.getMaskedLlmKey();
        this.postToWebview({
          type: 'llmKeyStatus',
          hasLlmKey: !!llmKey,
          provider: llmProvider,
          llmKeyMasked: llmMasked
        });

        this.broadcastSessionState();
        break;
      }

      case 'saveApiKey': {
        const key = (message.apiKey || '').trim();
        if (key) {
          await this.secretManager.setApiKey(key);
          this.runwareAdapter.setApiKey(key);
          const masked = await this.secretManager.getMaskedApiKey();
          vscode.window.showInformationMessage('🔒 Pixel Pilot Enterprise: Đã lưu API Key vào SecretStorage an toàn!');
          this.postToWebview({
            type: 'apiKeyStatus',
            hasApiKey: true,
            apiKeyMasked: masked
          });
        }
        break;
      }

      case 'clearApiKey': {
        await this.secretManager.deleteApiKey();
        this.runwareAdapter.setApiKey('');
        this.postToWebview({
          type: 'apiKeyStatus',
          hasApiKey: false,
          apiKeyMasked: ''
        });
        vscode.window.showInformationMessage('🔒 Pixel Pilot: Đã xóa API Key khỏi SecretStorage.');
        break;
      }

      case 'saveLlmApiKey': {
        const key = (message.apiKey || '').trim();
        const provider = message.provider || 'gemini';
        if (key) {
          await this.secretManager.setLlmProvider(provider);
          await this.secretManager.setLlmApiKey(key);
          const masked = await this.secretManager.getMaskedLlmKey();
          vscode.window.showInformationMessage(`🧠 Pixel Pilot: Đã kết nối Bộ Não AI LLM (${provider.toUpperCase()}) thành công!`);
          this.postToWebview({
            type: 'llmKeyStatus',
            hasLlmKey: true,
            provider,
            llmKeyMasked: masked
          });
        }
        break;
      }

      case 'clearLlmApiKey': {
        await this.secretManager.deleteLlmApiKey();
        await this.secretManager.setLlmProvider('local');
        this.postToWebview({
          type: 'llmKeyStatus',
          hasLlmKey: false,
          provider: 'local',
          llmKeyMasked: ''
        });
        vscode.window.showInformationMessage('🧠 Pixel Pilot: Đã chuyển sang Bộ Não AI Local Cognitive Reasoner.');
        break;
      }

      case 'selectWorkspaceFile': {
        const fileUris = await vscode.window.showOpenDialog({
          canSelectMany: false,
          openLabel: 'Chọn ảnh nạp vào Pixel Pilot',
          filters: {
            'Images': ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'svg', 'gif', 'tiff', 'ico'],
            'All Files': ['*']
          }
        });

        if (fileUris && fileUris[0]) {
          const filePath = fileUris[0].fsPath;
          const cachedPath = await this.assetStorage.saveToCache(filePath);
          const webviewUri = this._view ? this.assetStorage.getWebviewUri(cachedPath, this._view.webview) : filePath;
          this.uriToPathMap.set(webviewUri, cachedPath);

          this.sessionManager.createSession(cachedPath, path.basename(filePath));
          this.broadcastSessionState();
          vscode.window.showInformationMessage(`✨ Pixel Pilot: Đã nạp ảnh "${path.basename(filePath)}"`);
        }
        break;
      }

      case 'imageLoaded': {
        if (!this.assetStorage.isStoredArtifact(message.imageUri)) {
          this.postToWebview({ command: 'actionError', message: 'Image artifact is not owned by Pixel Pilot.' });
          break;
        }
        this.sessionManager.createSession(message.imageUri, message.fileName || 'New Session');
        this.broadcastSessionState();
        break;
      }

      case 'newSession': {
        this.sessionManager.createSession('', 'Phiên làm việc mới');
        this.broadcastSessionState();
        break;
      }

      case 'switchSession': {
        this.sessionManager.setActiveSession(message.sessionId);
        this.broadcastSessionState();
        break;
      }

      case 'renameSession': {
        if (message.sessionId && message.title) {
          this.sessionManager.renameSession(message.sessionId, message.title);
          this.broadcastSessionState();
        }
        break;
      }

      case 'deleteSession': {
        if (message.sessionId) {
          this.sessionManager.deleteSession(message.sessionId);
          if (!this.sessionManager.getActiveSession()) {
            this.sessionManager.createSession('', 'Phiên làm việc mới');
          }
          this.broadcastSessionState();
        }
        break;
      }

      case 'moveToRightSide': {
        await vscode.commands.executeCommand('pixelPilot.moveToRightSide');
        break;
      }

      case 'TEXT_TO_IMAGE_REQUEST': {
        const { prompt, dimension } = message.payload || {};
        if (!prompt || !prompt.trim()) {
          vscode.window.showWarningMessage('Vui lòng nhập mô tả ảnh cần tạo!');
          this.postToWebview({ command: 'AI_ACTION_ERROR', payload: { error: 'Chưa có prompt' } });
          break;
        }

        try {
          this.postToWebview({
            command: 'UPDATE_AI_PROGRESS',
            payload: { status: 'Đang kết nối InvokeAI cục bộ để sinh ảnh...' }
          });

          let width = 512;
          let height = 512;
          if (dimension) {
            const parts = dimension.split('x');
            if (parts.length === 2) {
              width = parseInt(parts[0], 10) || 512;
              height = parseInt(parts[1], 10) || 512;
            }
          }

          const result = await this.invokeApi.generateTextToImage(
            prompt.trim(),
            'Dreamshaper 8',
            { width, height },
            (statusText) => {
              this.postToWebview({
                command: 'UPDATE_AI_PROGRESS',
                payload: { status: statusText }
              });
            }
          );

          const cachedPath = await this.assetStorage.saveToCache(result.dataUrl, 'png');
          const webviewUri = this._view ? this.assetStorage.getWebviewUri(cachedPath, this._view.webview) : cachedPath;
          this.uriToPathMap.set(webviewUri, cachedPath);

          const title = `Gen: ${prompt.trim().substring(0, 24)}`;
          this.sessionManager.createSession(cachedPath, title);
          this.broadcastSessionState();

          this.postToWebview({
            command: 'AI_ACTION_SUCCESS',
            payload: {
              outputUri: webviewUri,
              model: 'InvokeAI (Dreamshaper 8)',
              latencyMs: 7200
            }
          });
          vscode.window.showInformationMessage(`✨ Sinh ảnh thành công: ${path.basename(cachedPath)}`);
        } catch (err: any) {
          this.postToWebview({
            command: 'AI_ACTION_ERROR',
            payload: { error: err.message || 'Lỗi sinh ảnh InvokeAI' }
          });
          vscode.window.showErrorMessage(`Lỗi sinh ảnh InvokeAI: ${err.message}`);
        }
        break;
      }

      case 'INPAINT_REQUEST': {
        const { imageUri, maskBase64, prompt } = message.payload || {};
        const clientRequestId = typeof message.requestId === 'string' && message.requestId.trim()
          ? message.requestId : undefined;
        const requestId = clientRequestId || `legacy-inpaint-${Date.now()}-${Math.random()}`;
        try {
          if (!this.runwareAdapter.getApiKey()) {
            this.postToWebview({
              command: 'AI_ACTION_ERROR',
              requestId: clientRequestId,
              payload: {
                error: 'Chức năng Inpaint yêu cầu Runware API Key. Vui lòng bấm bánh răng ⚙️ ở góc phải để nhập Runware Key, hoặc dùng nút "Sinh ảnh mới" để tạo ảnh bằng InvokeAI.'
              }
            });
            vscode.window.showWarningMessage('Chức năng Inpaint yêu cầu Runware API Key (bấm ⚙️ để nhập key). Để tạo ảnh từ prompt, hãy bấm nút "Sinh ảnh mới"!');
            break;
          }

          const realInput = this.uriToPathMap.get(imageUri) || imageUri;
          const fingerprint = fingerprintCanvasAction({
            action: 'legacy-inpaint', dataUrl: realInput, options: { maskBase64, prompt }
          });
          const begin = this.canvasActionRuns.begin(requestId, fingerprint, true);
          if (begin.kind === 'conflict') {
            this.postToWebview({ command: 'actionConflict', requestId: clientRequestId });
            break;
          }
          if (begin.kind === 'existing') {
            this.postToWebview({ command: 'actionStatus', requestId: clientRequestId, state: begin.state });
            break;
          }
          const signal = this.canvasActionRuns.signal(requestId);
          this.postToWebview({
            command: 'UPDATE_AI_PROGRESS',
            requestId: clientRequestId,
            payload: { status: 'Đang thực hiện AI Inpaint & Generative Fill...' }
          });
          await this.policy.requireCloudConsent('Runware', 'Generative inpaint');
          if (signal?.aborted) throw new Error('Operation cancelled.');
          const res = await this.runwareAdapter.inpaint(realInput, maskBase64 || '', prompt || 'high quality restoration', signal);
          if (signal?.aborted) throw new Error('Operation cancelled.');
          if (res.success && res.outputImageUri) {
            if (!this.canvasActionRuns.lockCommit(requestId)) throw new Error('Operation cancelled.');
            const cachedPath = await this.assetStorage.saveToCache(res.outputImageUri, 'png');
            const displayUri = this._view ? this.assetStorage.getWebviewUri(cachedPath, this._view.webview) : cachedPath;
            this.uriToPathMap.set(displayUri, cachedPath);
            this.canvasActionRuns.finish(requestId, 'succeeded');
            this.postToWebview({
              command: 'AI_ACTION_SUCCESS',
              requestId: clientRequestId,
              payload: { outputUri: displayUri, model: res.metrics.model, latencyMs: res.metrics.latencyMs }
            });
          } else {
            this.canvasActionRuns.finish(requestId, 'failed');
            this.postToWebview({
              command: 'AI_ACTION_ERROR',
              requestId: clientRequestId,
              payload: { error: res.error || 'Inpaint không thành công' }
            });
          }
        } catch (err: any) {
          if (this.canvasActionRuns.wasCancelled(requestId)) {
            this.canvasActionRuns.finish(requestId, 'cancelled');
            this.postToWebview({ command: 'actionCancelled', requestId: clientRequestId });
          } else {
            this.canvasActionRuns.finish(requestId, 'failed');
            this.postToWebview({
              command: 'AI_ACTION_ERROR', requestId: clientRequestId,
              payload: { error: err.message || 'Lỗi Inpaint' }
            });
          }
        }
        break;
      }

      case 'REQUEST_IMAGE_LOAD': {
        const fileUris = await vscode.window.showOpenDialog({
          canSelectMany: false,
          filters: { Images: ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'avif'] },
          openLabel: 'Mở ảnh'
        });
        if (fileUris && fileUris[0]) {
          const cachedPath = await this.assetStorage.saveToCache(fileUris[0].fsPath);
          const webviewUri = this._view ? this.assetStorage.getWebviewUri(cachedPath, this._view.webview) : cachedPath;
          this.uriToPathMap.set(webviewUri, cachedPath);
          this.sessionManager.createSession(cachedPath, path.basename(fileUris[0].fsPath));
          this.broadcastSessionState();
          this.postToWebview({
            command: 'SET_CURRENT_IMAGE',
            payload: { imageUri: webviewUri, fileName: path.basename(fileUris[0].fsPath) }
          });
        }
        break;
      }

      case 'EXPORT_IMAGE': {
        const { imageUri, defaultFileName } = message.payload || {};
        const realPath = this.uriToPathMap.get(imageUri) || imageUri;
        const saveUri = await vscode.window.showSaveDialog({
          defaultUri: vscode.Uri.file(defaultFileName || 'exported_image.png')
        });
        if (saveUri && fs.existsSync(realPath)) {
          await fs.promises.copyFile(realPath, saveUri.fsPath);
          vscode.window.showInformationMessage(`💾 Đã lưu ảnh: ${path.basename(saveUri.fsPath)}`);
        }
        break;
      }

      case 'rollbackNode': {
        const activeSession = this.sessionManager.getActiveSession();
        if (activeSession) {
          this.sessionManager.rollbackToNode(activeSession.sessionId, message.targetNodeId);
          this.broadcastSessionState();
        }
        break;
      }

      case 'submitPrompt': {
        await this.handleCodexPrompt(message);
        break;
      }

      case 'runOperation': {
        await this.executeOperation(message);
        break;
      }

      case 'saveOutputImage': {
        await this.saveCurrentImage(message.nodeId);
        break;
      }

      case 'exportSvg': {
        await this.exportCurrentSvg();
        break;
      }

      case 'copyToClipboard': {
        if (message.text) {
          await vscode.env.clipboard.writeText(message.text);
          vscode.window.showInformationMessage(message.notice || 'Đã sao chép vào Clipboard!');
        }
        break;
      }

      case 'openBatchDialog': {
        await vscode.commands.executeCommand('pixelPilot.batchProcessFolder');
        break;
      }

      case 'openInEditor': {
        const session = this.sessionManager.getActiveSession();
        if (session) {
          const targetNodeId = message.nodeId || session.currentNodeId;
          const node = session.nodes[targetNodeId];
          if (node) {
            const uri = node.outputImageUri || node.inputImageUri;
            let realPath = this.uriToPathMap.get(uri);
            if (!realPath && uri.startsWith('data:')) {
              realPath = await this.assetStorage.saveToCache(uri, 'png');
            }
            if (realPath && fs.existsSync(realPath)) {
              await vscode.commands.executeCommand('vscode.open', vscode.Uri.file(realPath));
            }
          }
        }
        break;
      }

      case 'openEnterpriseConfig': {
        const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
        if (workspaceRoot) {
          const configPath = path.join(workspaceRoot, '.pixelpilotrc.json');
          if (!fs.existsSync(configPath)) {
            await this.configManager.initConfigFile();
          }
          const doc = await vscode.workspace.openTextDocument(configPath);
          await vscode.window.showTextDocument(doc);
        } else {
          vscode.window.showInformationMessage('Vui lòng mở một Workspace để chỉnh sửa cấu hình .pixelpilotrc.json');
        }
        break;
      }

      case 'savePastedImage': {
        if (message.dataUri) {
          const cachedPath = await this.assetStorage.saveToCache(message.dataUri, 'png');
          const webviewUri = this._view ? this.assetStorage.getWebviewUri(cachedPath, this._view.webview) : cachedPath;
          this.uriToPathMap.set(webviewUri, cachedPath);
          const title = message.title || `Ảnh dán (${new Date().toLocaleTimeString()})`;
          this.sessionManager.createSession(webviewUri, title);
          this.broadcastSessionState();
          vscode.window.showInformationMessage(`✨ Pixel Pilot: Đã nạp ảnh mới từ Clipboard/Kéo thả!`);
        }
        break;
      }

      case 'saveClientNode': {
        const session = this.sessionManager.getActiveSession();
        if (session && message.dataUri) {
          const parentNode = session.nodes[message.nodeId] || session.nodes[session.currentNodeId];
          if (parentNode) {
            const cachedPath = await this.assetStorage.saveToCache(message.dataUri, message.ext || 'png');
            const displayUri = this._view ? this.assetStorage.getWebviewUri(cachedPath, this._view.webview) : cachedPath;
            this.uriToPathMap.set(displayUri, cachedPath);

            this.sessionManager.addOperationNode(
              session.sessionId,
              parentNode.nodeId,
              message.operation || 'preprocess',
              message.operationLabel || 'Canvas Operation',
              parentNode.outputImageUri || parentNode.inputImageUri,
              displayUri,
              {
                model: message.model || 'Client GPU Canvas 2D Engine',
                latencyMs: message.latencyMs || 12,
                costUsd: 0
              },
              {
                prompt: message.prompt,
                textResult: message.textResult
              }
            );
            this.broadcastSessionState();
            this.postToWebview({ type: 'operationCompleted', operation: message.operation });
          }
        }
        break;
      }

      case 'exportIconBundle': {
        const session = this.sessionManager.getActiveSession();
        if (session && message.icons && Array.isArray(message.icons)) {
          const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
          const targetDir = workspaceRoot
            ? path.join(workspaceRoot, 'assets', 'icons')
            : path.join(this.context.globalStorageUri.fsPath, 'icons');
          if (!fs.existsSync(targetDir)) {
            fs.mkdirSync(targetDir, { recursive: true });
          }

          for (const icon of message.icons) {
            if (icon.size && icon.dataUri) {
              const b64 = icon.dataUri.split(',')[1];
              const filePath = path.join(targetDir, `icon_${icon.size}x${icon.size}.png`);
              await fs.promises.writeFile(filePath, Buffer.from(b64, 'base64'));
            }
          }

          const openFolderAction = await vscode.window.showInformationMessage(
            `✅ Pixel Pilot Enterprise: Đã xuất bộ ${message.icons.length} icon chuẩn Web/PWA vào: ${targetDir}`,
            'Mở thư mục'
          );
          if (openFolderAction === 'Mở thư mục') {
            await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(targetDir));
          }
        }
        break;
      }

      case 'exportDAG': {
        const activeSession = this.sessionManager.getActiveSession();
        if (activeSession) {
          const jsonStr = this.sessionManager.exportDAG(activeSession.sessionId);
          const saveUri = await vscode.window.showSaveDialog({
            defaultUri: vscode.Uri.file(`session_dag_${activeSession.sessionId}.json`),
            filters: { 'JSON': ['json'] }
          });
          if (saveUri) {
            await vscode.workspace.fs.writeFile(saveUri, Buffer.from(jsonStr, 'utf-8'));
            vscode.window.showInformationMessage('Đã xuất toàn bộ đồ thị DAG ra file JSON!');
          }
        }
        break;
      }
    }
  }

  /**
   * Natural Language & Slash Command Handler (Codex-style)
   */
  private async handleCopilotChat(message: any): Promise<void> {
    const text = String(message.text || '').trim();
    if (!text) return;
    let session = typeof message.sessionId === 'string'
      ? this.sessionManager.getSession(message.sessionId)
      : this.sessionManager.getActiveSession();
    if (typeof message.sessionId === 'string' && !session) {
      throw new Error('The requested chat session no longer exists.');
    }
    if (!session) session = this.sessionManager.createSession('', 'Cuộc trò chuyện mới');
    const sessionId = session.sessionId;
    const suppliedImage = typeof message.currentImage === 'string' && message.currentImage.startsWith('data:image/') ? message.currentImage : '';
    if (suppliedImage) {
      const cachedImage = await this.assetStorage.saveToCache(suppliedImage);
      this.sessionManager.attachImage(sessionId, cachedImage);
    }
    const nodeId = session.currentNodeId;
    const userMessage = this.sessionManager.addMessage(sessionId, { sender: 'user', text, nodeId });
    if (session.title === 'Cuộc trò chuyện mới' || session.title === 'Phiên làm việc mới') {
      this.sessionManager.renameSession(sessionId, text.slice(0, 48));
    }
    this.broadcastSessionState();

    const reply = (answer: string, resumePlanId?: string) => {
      this.sessionManager.addMessage(sessionId, { sender: 'assistant', text: answer, nodeId: this.sessionManager.getSession(sessionId)?.currentNodeId || nodeId, replyType: 'chat', resumePlanId });
      this.broadcastSessionState();
    };

    let pendingPlanId: string | undefined;
    try {
      const current = this.sessionManager.getSession(sessionId)!;
      const resumeMatch = text.match(/^\/resume\s+(plan_[A-Za-z0-9_:-]{1,120})$/i);
      if (resumeMatch) {
        const planId = resumeMatch[1];
        const origin = current.messages.find(item => item.sender === 'user' && item.planId === planId);
        const checkpoint = this.copilotOrchestrator.getPlanCheckpoint(planId);
        if (!origin?.nodeId || !checkpoint || checkpoint.sessionId !== sessionId) {
          reply('Không tìm thấy checkpoint của plan này trong phiên hiện tại.');
          return;
        }
        if (checkpoint.isCompleted) {
          reply('Plan này đã hoàn tất; không có bước nào cần chạy lại.');
          return;
        }
        pendingPlanId = planId;
        await this.runPlannedPrioritySequence(sessionId, origin.nodeId, origin.text,
          splitSequentialPrompt(origin.text, 5).length,
          { requestId: message.requestId, resumePlanId: planId });
        reply('Đã tiếp tục và hoàn tất plan từ checkpoint.');
        return;
      }
      const storedImage = current.nodes[current.currentNodeId]?.outputImageUri || '';
      const image = suppliedImage || (storedImage ? this.assetStorage.getWebviewUri(storedImage) : '');
      const normalized = text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
      const suggestionMatch = normalized.match(/^(?:\/apply\s+|ap dung (?:goi y )?|lam (?:goi y )?|chon (?:goi y )?)([1-3])\s*$/);
      const sequentialSteps = splitSequentialPrompt(text, 5);
      const lastAdvice = [...current.messages].reverse().find(item => item.suggestions?.length && item.nodeId === current.currentNodeId);
      const chosen = suggestionMatch ? lastAdvice?.suggestions?.[Number(suggestionMatch[1]) - 1] : undefined;
      if (suggestionMatch && !chosen) {
        reply('Gợi ý này không còn áp dụng cho ảnh hiện tại. Hãy phân tích lại ảnh rồi chọn gợi ý.');
        return;
      }
      if (chosen) {
        await this.runCopilotOperation(sessionId, image, chosen.intent.operation, chosen.intent, text, message.requestId, nodeId);
        return;
      }
      // "xoá cái đèn", "đổi chiếc ghế sang màu vàng": Gemini finds the object and Copilot proposes
      // FLUX.3 Klein regions on the Canvas. Nothing is sent to Runware until the user runs it there.
      const parsedObjectEdit = sequentialSteps.length === 1 ? parseObjectEditIntent(text) : null;
      // Existing local tools win (hair/clothes recolor is free and offline); only the mask-based
      // inpaint intent is replaced, because finding the object beats asking the user to paint it.
      const existingIntent = parsedObjectEdit ? this.getCopilotIntent(text, normalized) : null;
      const objectEdit = parsedObjectEdit && (!existingIntent || existingIntent.operation === 'inpaint') ? parsedObjectEdit : null;
      if (objectEdit && image) {
        const apiKey = await this.geminiKeyForCloud();
        if (!apiKey) {
          reply(`Để tự khoanh “${objectEdit.object}”, mình cần Gemini API key (miễn phí ở Google AI Studio, thêm GEMINI_API_KEY vào .env). `
            + 'Bạn cũng có thể mở tab **Chỉnh sửa**, bấm **FLUX.3 Box** (phím X) và tự kéo khung quanh đối tượng.');
          return;
        }
        await this.policy.requireCloudConsent('Gemini', 'Tìm vùng đối tượng trong ảnh');
        const decoded = decodeImageInput(suppliedImage || storedImage);
        const detection = await detectRegions(apiKey, decoded.buffer, decoded.mimeType, objectEdit.object);
        if (detection.regions.length === 0) {
          reply(`Mình không tìm thấy “${objectEdit.object}” trong ảnh. Hãy thử gọi tên khác (ví dụ “cái đèn cây”), hoặc tự kéo khung bằng **FLUX.3 Box** trong tab Chỉnh sửa.`);
          return;
        }
        const instruction = objectEdit.mode === 'edit'
          ? (await toEnglishInstruction(apiKey, objectEdit.instruction)).instruction : '';
        const regions = detection.regions.map((region, index) => ({
          id: `r${index + 1}`, description: region.label, mode: objectEdit.mode, sourceBox: region.box
        }));
        this.postToWebview({ command: 'fluxProposal', regions, instruction, query: objectEdit.object, latencyMs: detection.latencyMs });
        const action = objectEdit.mode === 'remove' ? 'Xoá' : 'Sửa';
        reply(`Đã khoanh **${regions.length} vùng** cho “${objectEdit.object}” (${regions.map(region => region.description).join(', ')}) trong ${(detection.latencyMs / 1000).toFixed(1)}s. `
          + `Mình đã mở Canvas ở chế độ **${action}**. Hãy kiểm tra khung rồi bấm **Chỉnh bằng Runware** (FLUX.3 Klein, khoảng 10 giây, khoảng $0.004 với ảnh 1024px). `
          + 'Ảnh chưa được gửi lên Runware cho tới khi bạn bấm.');
        return;
      }
      if (sequentialSteps.length === 1 && /^(?:\/analyze|\/analyse)\b|phan tich|danh gia|nhan xet|nen (?:chinh|sua|lam) gi|can (?:chinh|sua) gi|goi y (?:chinh|sua)|tu van (?:chinh|sua)|anh nay (?:the nao|dep khong)|analy[sz]e (?:this |the )?image|what should i (?:edit|fix)/.test(normalized)) {
        if (!image) {
          reply('Hãy mở một ảnh bằng nút “Mở ảnh”, rồi mình sẽ phân tích và đề xuất cách chỉnh sửa.');
          return;
        }
        const analysis = await ImageAnalysisService.analyze(image);
        this.sessionManager.addMessage(sessionId, {
          sender: 'assistant', text: ImageAnalysisService.format(analysis),
          nodeId: current.currentNodeId, replyType: 'chat', suggestions: analysis.suggestions
        });
        this.broadcastSessionState();
        return;
      }
      let intent = this.getCopilotIntent(text, normalized);
      if (sequentialSteps.length > 1) {
        const intents = sequentialSteps.map((step) => this.getCopilotIntent(step, step.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd')));
        if (intents.some((candidate) => !candidate)) {
          reply('Mình chỉ có thể chạy nhiều bước khi mỗi bước là một lệnh chỉnh ảnh rõ ràng. Hãy tách rõ từng thao tác.');
          return;
        }
        if (intents.some((candidate) => candidate.operation === 'caption' || candidate.operation === 'inpaint')) {
          reply('Caption và Inpaint cần kết quả hoặc mask riêng, nên không thể nằm trong chuỗi tự động này. Hãy chạy chúng thành yêu cầu riêng.');
          return;
        }
        if (!image && intents.some((candidate) => candidate.operation !== 'generate')) {
          reply('Hãy mở một ảnh trước khi chạy chuỗi chỉnh sửa này.');
          return;
        }
        if (intents.every((candidate) => candidate.operation === 'remove_background' || candidate.operation === 'recolor')) {
          await this.runPlannedPrioritySequence(sessionId, nodeId, text, sequentialSteps.length, {
            requestId: message.requestId, originMessageId: userMessage.id,
            onPlanId: id => { pendingPlanId = id; }
          });
        } else {
          await this.runSequentialCopilotPlan(sessionId, image, nodeId, intents as any[], text, message.requestId);
        }
        return;
      }
      if (!intent) {
        // 1. Try RulePlanner for structured single-step or multi-step edit intents
        try {
          const rulePlan = RulePlanner.plan(text, { currentImageId: image });
          if (rulePlan.intent === 'clarify') {
            reply(rulePlan.clarificationMessage || 'Hãy mô tả rõ thao tác bạn muốn thực hiện.');
            return;
          }
          if (rulePlan.intent === 'edit' && rulePlan.steps.length > 0) {
            const firstStep = rulePlan.steps[0];
            if (firstStep.toolName === 'image.remove_background') {
              intent = { operation: 'remove_background', label: 'Tách nền' };
            } else if (firstStep.toolName === 'image.recolor') {
              intent = {
                operation: 'recolor',
                label: 'Đổi màu',
                colorTarget: firstStep.args.target,
                targetColor: firstStep.args.color
              };
            } else if (firstStep.toolName === 'upscale_image') {
              intent = { operation: 'upscale', factor: firstStep.args?.factor || 2, label: 'Phóng to ảnh' };
            } else if (firstStep.toolName === 'image.generate') {
              intent = { operation: 'generate', label: 'Sinh ảnh mới', promptText: firstStep.args?.prompt || text };
            }
          }
        } catch {}
      }

      if (!intent) {
        if (/^(?:xin\s+chao|chao|hello|hi|hey|good\s+morning|help|huong\s+dan|cach\s+dung)$/i.test(normalized) ||
            /ban\s+(?:la\s+ai|lam\s+duoc\s+gi)|co\s+the\s+(?:lam|giup)\s+gi/.test(normalized)) {
          reply('Mình là Pixel Pilot Copilot. Bạn có thể ra lệnh trực tiếp: “thêm nền hoàng hôn”, “tách nền”, “phóng to 2x”, “đổi áo sang đỏ”, “tăng nét ảnh”, “mở rộng ảnh”, “chuyển sang anime”, “xuất SVG”. Mình sẽ lập tức thực hiện và cập nhật ảnh kết quả ngay.');
          return;
        }

        const isPureQuestion = /\?$/.test(normalized) && /(?:trong\s+anh|anh\s+(?:nay|do)\s+co\s+gi|nhin\s+thay\s+gi)/.test(normalized);
        if (isPureQuestion && Boolean(image)) {
          const visualContext = ImageAnalysisService.context(await ImageAnalysisService.analyze(image));
          let answer: string | null = null;
          try { answer = await LocalChatService.reply(text, current.messages.slice(0, -1), visualContext); } catch (error) {
            console.warn('[PixelPilot] Local image chat unavailable:', error);
          }
          reply(answer || visualContext);
          return;
        }

        if (/(?:doi mau|nhuom|recolor|change (?:the )?colou?r)/.test(normalized)) {
          reply('Hãy nêu rõ vùng cần đổi màu (tóc, trang phục hoặc nền) và màu đích.');
          return;
        }

        reply('Mình chưa xác định được thao tác chỉnh ảnh. Hãy nêu rõ việc cần làm, ví dụ “tách nền”, “phóng to 2x” hoặc “đổi áo sang đỏ”.');
        return;
      }

      if (!image && intent.operation !== 'generate') {
        reply('Hãy mở một ảnh bằng nút “Mở ảnh”, rồi gửi lại yêu cầu chỉnh sửa.');
        return;
      }
      await this.runCopilotOperation(sessionId, image, intent.operation, intent, text, message.requestId, nodeId);
    } catch (error: any) {
      let resumePlanId: string | undefined;
      if (pendingPlanId && !(error instanceof CopilotError && error.code === 'precondition_failed')) {
        try {
          const checkpoint = this.copilotOrchestrator.getPlanCheckpoint(pendingPlanId);
          if (checkpoint && !checkpoint.isCompleted && !checkpoint.inFlightStepId) resumePlanId = pendingPlanId;
        } catch { /* A malformed checkpoint must not offer resume. */ }
      }
      reply(`Không thực hiện được yêu cầu: ${error?.message || String(error)}`, resumePlanId);
      throw error;
    }
  }

  /** Execute an explicit, bounded plan as a pinned DAG branch. */
  private async runSequentialCopilotPlan(
    sessionId: string,
    initialImage: string,
    initialNodeId: string,
    intents: any[],
    originalPrompt: string,
    requestId?: string
  ): Promise<void> {
    let image = initialImage;
    let parentId = initialNodeId;
    for (const intent of intents) {
      if (requestId) this.runLifecycle.throwIfCancelled(requestId);
      const committedNodeId = await this.runCopilotOperation(
        sessionId,
        image,
        intent.operation,
        intent,
        intent.promptText || originalPrompt,
        requestId,
        parentId
      );
      if (!committedNodeId) throw new Error(`Step “${intent.label || intent.operation}” did not produce an image.`);
      const session = this.sessionManager.getSession(sessionId);
      const node = session?.nodes[committedNodeId];
      if (!node?.outputImageUri) throw new Error('A plan step completed without a durable image artifact.');
      parentId = committedNodeId;
      image = node.outputImageUri;
    }
  }

  /** Route supported local priority steps through durable checkpoints. */
  private async runPlannedPrioritySequence(
    sessionId: string,
    initialNodeId: string,
    prompt: string,
    expectedSteps: number,
    options: { requestId?: string; originMessageId?: string; resumePlanId?: string; onPlanId?: (id: string) => void } = {}
  ): Promise<void> {
    const session = this.sessionManager.getSession(sessionId);
    const initialImage = session?.nodes[initialNodeId]?.outputImageUri;
    if (!initialImage) throw new Error('The plan source image is no longer available.');
    const plan = await this.copilotOrchestrator.planMultiStep(prompt, {
      sessionId, currentImageId: initialImage,
      offlineMode: vscode.workspace.getConfiguration('pixelPilot').get<boolean>('offlineMode', false)
    });
    if (options.resumePlanId) plan.planId = options.resumePlanId;
    if (options.originMessageId) this.sessionManager.attachPlanToMessage(sessionId, options.originMessageId, plan.planId);
    options.onPlanId?.(plan.planId);
    const requestId = options.requestId;
    const signal = requestId ? this.runLifecycle.signal(requestId) : undefined;
    await this.plannedPrioritySequence.run({
      plan, sessionId, initialNodeId, expectedSteps, requestId, signal,
      onStarted: () => {
        if (requestId) this.postToWebview({ type: 'plan.started', requestId, planId: plan.planId, summary: plan.summary });
      },
      onStep: (step, fraction) => {
        if (requestId) this.postToWebview({
          type: 'step.progress', requestId, stage: step.description || step.toolName,
          fraction, provider: step.route?.providerId
        });
      },
      onCommitted: () => this.broadcastSessionState()
    });
    try {
      this.sessionManager.clearResumeOffer(sessionId, plan.planId);
    } catch (error) {
      console.warn('[PixelPilot] Could not clear a completed plan resume offer:', error);
    }
    if (requestId) this.postToWebview({ type: 'step.progress', requestId, stage: 'Kế hoạch đã hoàn tất.', fraction: 1 });
  }

  private getCopilotIntent(text: string, normalized: string): any | null {
    if (/[?？]\s*$/.test(text) && RulePlanner.plan(text).intent === 'chat') return null;
    if (/\?$/.test(normalized) && /la gi|nhu the nao|tai sao|cach |lam sao|co nen|how|why|should/.test(normalized)) return null;
    if (/^\/generate\b|^\/imagine\b|tao (mot )?anh|ve (mot )?buc anh|sinh anh|generate (an? )?image/.test(normalized)) return { operation: 'generate', label: 'Sinh ảnh mới', promptText: text.replace(/^\/(generate|imagine)\s*/i, '').trim() };
    if (/^\/(remove-bg|nobg|tach-nen|replace-bg|bg|doi-nen|upscale|upscale-4x|canny|lineart|mask|caption|alt|extend|outpaint|anime|pixar|pixel|cyberpunk|sketch|style|vectorize|svg|hdr|enhance|vintage|inpaint)/.test(normalized)) {
      return IntentRouter.parsePrompt(text);
    }
    if (/(?:thay|doi|ghep|them|dat|tao|chen|long|cai)\s+(?:phong\s+)?nen|(?:replace|change|add|insert|set)\s+(?:the\s+)?background|nen\s+(?:hoang\s+hon|bien|rung|studio|thanh|sang)|cho\s+nen\s+thanh/.test(normalized)) {
      const promptText = text
        .replace(/^.*?(?:nen|background|phong)\s*(?:thanh|sang|bang|to|la|cho)?\s*/i, '')
        .replace(/\s*cho\s+(?:anh|buc\s+anh|hinh)(?:\s+nay)?\s*$/i, '')
        .trim() || text;
      return { operation: 'replace_bg', label: 'Đổi/Thêm nền', promptText };
    }
    if (/tach nen|xoa nen|xoa phong|tach phong|remove (the )?(background|bg)|cutout/.test(normalized)) return { operation: 'remove_background', label: 'Tách nền' };
    if (/phong to|upscale|tang do phan giai|tang net|tang do net|tang chi tiet|lam net anh/.test(normalized)) return { operation: 'upscale', factor: /4x|4k/.test(normalized) ? 4 : 2, label: 'Phóng to ảnh' };
    const isHair = /\b(?:toc|hair)\b/.test(normalized);
    const isClothes = /\b(?:ao|quan|vay|trang\s*phuc|shirt|clothes|dress|pants)\b/.test(normalized);
    const matchedColor = resolveNamedColor(text);

    if ((isHair || isClothes) && matchedColor) {
      const subject = isHair ? 'hair' : 'clothes';
      return {
        operation: 'recolor',
        label: isHair ? 'Đổi màu tóc' : 'Đổi màu trang phục',
        colorTarget: subject,
        targetColor: matchedColor
      };
    }
    if (/canny|do bien|duong vien|edge detection/.test(normalized)) return { operation: 'canny', label: 'Dò biên Canny' };
    if (/lineart|line art|net ve/.test(normalized)) return { operation: 'lineart', label: 'Nét vẽ Lineart' };
    if (/do sau|depth|^\/depth/.test(normalized)) return { operation: 'preprocess', preprocessor: 'depth', label: 'Độ sâu 3D' };
    if (/tao mask|tach mask|mat na|segmentation/.test(normalized)) return { operation: 'mask', label: 'Mặt nạ AI' };
    if (/caption|alt.text|mo ta anh|anh nay co gi/.test(normalized)) return { operation: 'caption', label: 'Mô tả ảnh' };
    if (/mo rong|noi rong|outpaint|extend/.test(normalized)) return { operation: 'extend', label: 'Mở rộng khung', direction: /ngang|hai ben|horizontal/.test(normalized) ? 'horizontal' : /doc|tren duoi|vertical/.test(normalized) ? 'vertical' : 'all', promptText: text };
    if (/phong cach|anime|cyberpunk|pixel art|sketch|hoat hinh/.test(normalized)) return { operation: 'style_transfer', label: 'Chuyển phong cách', style: /cyberpunk/.test(normalized) ? 'cyberpunk' : /pixel/.test(normalized) ? 'pixel' : /sketch|but chi/.test(normalized) ? 'sketch' : /3d|pixar/.test(normalized) ? 'pixar' : 'anime' };
    if (/vector|svg/.test(normalized)) return { operation: 'vectorize', label: 'Xuất SVG' };
    if (/lam net|khu mo|tang sang|hdr|vintage/.test(normalized)) return { operation: 'enhance', label: 'Cải thiện ảnh', enhanceType: /hdr|tang sang/.test(normalized) ? 'hdr' : /vintage/.test(normalized) ? 'vintage' : 'clarity' };
    if (/inpaint|xoa vat|xoa doi tuong|to lai vung/.test(normalized)) return { operation: 'inpaint', label: 'Inpaint' };
    return null;
  }

  private async runCopilotOperation(sessionId: string, image: string, operation: OperationType, intent: any, prompt: string, requestId?: string, pinnedNodeId?: string): Promise<string | undefined> {
    const session = this.sessionManager.getSession(sessionId);
    if (!session) throw new Error('The target session no longer exists.');
    const parentId = pinnedNodeId || session.currentNodeId;
    if (!session.nodes[parentId]) throw new Error('Pinned context node no longer exists.');
    const adapter = new ComfyUIAdapter();
    const input = operation === 'generate' ? Buffer.alloc(0) : decodeImageInput(this.uriToPathMap.get(image) || image).buffer;
    let result: AIResult;
    const operationStartedAt = Date.now();
    const runSignal = requestId ? this.runLifecycle.signal(requestId) : undefined;
    const localResult = (buffer: Buffer, model: string): AIResult => ({ success: true, outputImageUri: `data:image/png;base64,${buffer.toString('base64')}`, metrics: { model, latencyMs: 0, costUsd: 0 } });
    if (requestId) {
      this.postToWebview({
        type: 'step.progress',
        requestId,
        stage: `Đang thực hiện ${intent?.label || operation}...`,
        fraction: 0.25,
        provider: 'ai'
      });
    }
    switch (operation) {
      case 'generate': result = await adapter.generateImage(intent.promptText || prompt, '', 512, 512, runSignal); break;
      case 'remove_background': {
        const apiKey = await this.secretManager.getApiKey();
        if (apiKey && apiKey.trim().length > 10) {
          try {
            await this.policy.requireCloudConsent('Runware', 'Background removal');
            if (requestId) {
              this.postToWebview({
                type: 'step.progress',
                requestId,
                stage: 'Đang gửi yêu cầu Cloud AI...',
                fraction: 0.5,
                provider: 'runware'
              });
            }
            result = await this.runwareAdapter.removeBackground(image, { signal: runSignal });
            if (runSignal?.aborted) throw new Error('Operation cancelled.');
            if (result.success && result.outputImageUri) break;
          } catch (cloudErr) {
            if (runSignal?.aborted) throw cloudErr;
            console.warn('[PixelPilot] Cloud removeBackground failed, falling back to local adapter:', cloudErr);
          }
        }
        if (requestId) {
          this.postToWebview({
            type: 'step.progress',
            requestId,
            stage: 'Đang tách nền cục bộ...',
            fraction: 0.6,
            provider: 'sharp'
          });
        }
        if (runSignal?.aborted) throw new Error('Operation cancelled.');
        result = await adapter.removeBackground(image, { signal: runSignal });
        break;
      }
      case 'replace_bg': {
        const apiKey = await this.secretManager.getApiKey();
        if (apiKey && apiKey.trim().length > 10) {
          try {
            await this.policy.requireCloudConsent('Runware', 'Replace background');
            if (requestId) {
              this.postToWebview({
                type: 'step.progress',
                requestId,
                stage: 'Đang gửi yêu cầu Cloud AI...',
                fraction: 0.5,
                provider: 'runware'
              });
            }
            result = await this.runwareAdapter.replaceBackground(image, intent.promptText || prompt, runSignal);
            if (runSignal?.aborted) throw new Error('Operation cancelled.');
            if (result.success && result.outputImageUri) break;
          } catch (cloudErr) {
            if (runSignal?.aborted) throw cloudErr;
            console.warn('[PixelPilot] Cloud replaceBackground failed, falling back to local adapter:', cloudErr);
          }
        }
        if (requestId) {
          this.postToWebview({
            type: 'step.progress',
            requestId,
            stage: 'Đang tách chủ thể và tạo nền mới...',
            fraction: 0.5,
            provider: 'ai'
          });
        }
        if (runSignal?.aborted) throw new Error('Operation cancelled.');
        result = await adapter.replaceBackground(image, intent.promptText || prompt, runSignal);
        break;
      }
      case 'upscale': result = await adapter.upscale(image, intent.factor === 4 ? 4 : 2, runSignal); break;
      case 'mask': result = await adapter.extractMask(image, runSignal); break;
      case 'canny': result = await adapter.detectEdges(image, 'canny', runSignal); break;
      case 'lineart': result = await adapter.detectEdges(image, 'lineart', runSignal); break;
      case 'preprocess': result = await adapter.detectEdges(image, 'depth', runSignal); break;
      case 'caption': result = await adapter.generateCaption(image, runSignal); break;
      case 'extend': result = await adapter.extendCanvas(image, intent.direction || 'all', intent.promptText, runSignal); break;
      case 'style_transfer': result = await adapter.styleTransfer(image, intent.style || 'anime', undefined, runSignal); break;
      case 'recolor': result = localResult(await ImageProcessor.getInstance().recolor(input, intent.colorTarget || 'hair', intent.targetColor || 'cyan'), 'Local recolor'); break;
      case 'enhance': result = localResult(await ImageProcessor.getInstance().enhance(input, intent.enhanceType || 'clarity'), 'Local enhance'); break;
      case 'vectorize': result = await adapter.vectorize(image); break;
      case 'inpaint':
        if (requestId) throw new Error('Inpaint requires a painted mask in the Canvas.');
        this.sessionManager.addMessage(sessionId, { sender: 'assistant', text: 'Để Inpaint, chọn Brush trên canvas, tô vùng cần sửa rồi nhấn Inpaint. Vùng tô là phần sẽ được tạo lại.', nodeId: parentId });
        this.broadcastSessionState();
        return;
      default:
        if (requestId) throw new Error(`The ${operation} tool is not available in Copilot.`);
        this.sessionManager.addMessage(sessionId, { sender: 'assistant', text: `Thao tác “${intent.label || operation}” hiện chưa được nối vào Copilot.`, nodeId: parentId });
        this.broadcastSessionState();
        return;
    }
    if (result.metrics) result.metrics.latencyMs = Date.now() - operationStartedAt;
    if (!result.success) throw new Error(result.error || 'Công cụ xử lý ảnh thất bại');
    if (requestId) this.runLifecycle.throwIfCancelled(requestId);
    if (operation === 'caption') {
      this.sessionManager.addMessage(sessionId, { sender: 'assistant', text: result.textResult || 'Chưa tạo được mô tả ảnh.', nodeId: parentId });
      this.broadcastSessionState();
      return;
    }
    if (!result.outputImageUri) throw new Error('Công cụ không trả về ảnh');
    const committedNode = await this.commitService.commitImageResult({
      sessionId,
      parentId,
      operation,
      intent,
      prompt,
      signal: requestId ? this.runLifecycle.signal(requestId) : undefined,
      result
    });
    if (operation === 'vectorize' && result.textResult) {
      const svgPath = await this.assetStorage.saveToCache(Buffer.from(result.textResult), 'svg');
      this.sessionManager.addMessage(sessionId, { sender: 'assistant', text: `Đã lưu SVG: ${svgPath}`, nodeId: committedNode.nodeId });
    }
    if (requestId) {
      this.postToWebview({
        type: 'step.progress',
        requestId,
        stage: 'Đã hoàn tất thao tác ảnh.',
        fraction: 1.0,
        provider: 'ai'
      });
    }
    this.broadcastSessionState();
    return committedNode.nodeId;
  }

  private async handleCodexPrompt(message: any): Promise<void> {
    const session = this.sessionManager.getActiveSession();
    if (!session) return;

    const promptText = (message.promptText || '').trim();
    if (!promptText) return;

    // 1. Record user message in session
    this.sessionManager.addMessage(session.sessionId, {
      sender: 'user',
      text: promptText,
      nodeId: session.currentNodeId
    });
    this.broadcastSessionState();

    // 2. Vision Agent Orchestrator (Powered by LLM Brain):
    const parentNode = session.nodes[session.currentNodeId];
    const inputImg = parentNode?.outputImageUri || parentNode?.inputImageUri;

    const llmApiKey = await this.secretManager.getLlmApiKey();
    const llmProvider = await this.secretManager.getLlmProvider();

    if (llmApiKey && llmProvider !== 'local' && llmProvider !== 'ollama') {
      await this.policy.requireCloudConsent(llmProvider, 'Cloud planning');
    }

    const decision = await this.copilotOrchestrator.plan(
      promptText,
      this.contextBuilder.build(session, session.currentNodeId),
      {
        apiKey: llmApiKey,
        provider: llmProvider
      }
    );

    // If decision is conversational chat (greetings, answers, inquiries, advice):
    if (decision.type === 'chat' || !decision.intent) {
      this.sessionManager.addMessage(session.sessionId, {
        sender: 'assistant',
        text: decision.replyText || decision.thought,
        thought: decision.thought,
        replyType: 'chat',
        nodeId: session.currentNodeId
      });
      this.broadcastSessionState();
      this.postToWebview({ type: 'operationCompleted', operation: 'chat' });
      return;
    }

    const intent = decision.intent;

    // Send AI Agent Thinking into session chat stream so the user sees the reasoning
    this.sessionManager.addMessage(session.sessionId, {
      sender: 'assistant',
      text: `🧠 **[Bộ Não AI Agent - ${decision.llmModelUsed || 'Cognitive Brain'}]**\n${decision.thought}\n\n*Công cụ thực thi:* \`${decision.toolName}\``,
      thought: decision.thought,
      replyType: 'tool_call',
      toolName: decision.toolName,
      nodeId: session.currentNodeId
    });
    this.broadcastSessionState();

    // 3. Dispatch operation to REAL Runware API or Smart Client GPU
    await this.executeOperation({
      nodeId: session.currentNodeId,
      operation: intent.operation,
      operationLabel: intent.label,
      factor: intent.factor,
      prompt: intent.promptText || promptText,
      mask: message.mask || '',
      preprocessor: intent.preprocessor,
      style: intent.style,
      enhanceType: intent.enhanceType,
      colorTarget: intent.colorTarget,
      targetColor: intent.targetColor
    });
  }

  /**
   * Executes REAL Runware API Call
   */
  private async executeOperation(message: any): Promise<void> {
    const session = this.sessionManager.getActiveSession();
    if (!session) return;

    const parentNode = session.nodes[message.nodeId] || session.nodes[session.currentNodeId];
    if (!parentNode) return;

    const inputImg = parentNode.outputImageUri || parentNode.inputImageUri;
    if (!inputImg) {
      vscode.window.showWarningMessage('Vui lòng nạp ảnh vào phiên làm việc trước khi thực hiện tác vụ!');
      this.postToWebview({ type: 'operationFailed', error: 'Chưa có ảnh trong phiên làm việc. Hãy nạp ảnh trước!' });
      return;
    }

    const op = message.operation as OperationType;
    const realInput = this.uriToPathMap.get(inputImg) || inputImg;

    // Resolve credentials at dispatch time. This prevents an early chat command
    // from being permanently routed to the limited offline processor.
    await this.refreshRunwareApiKey();

    const forwardToClient = (cutoutUri?: string, isCutout?: boolean) => {
      this.postToWebview({
        type: 'requestClientOperation',
        operation: op,
        operationLabel: message.operationLabel || op,
        nodeId: parentNode.nodeId,
        inputImageUri: inputImg,
        cutoutUri,
        isCutout: !!isCutout,
        factor: message.factor,
        prompt: message.prompt,
        colorTarget: message.colorTarget,
        targetColor: message.targetColor,
        style: message.style,
        enhanceType: message.enhanceType,
        mask: message.mask
      });
    };

    // Client-side GPU Canvas Operations (instant execution & zero cloud cost)
    if (op === 'white_bg' || op === 'avatar' || op === 'icons' || op === 'export_webp' || op === 'recolor') {
      forwardToClient();
      return;
    }

    // Change background color: try SOTA BiRefNet cutout first if cloud key exists, else smart client segmentation
    if (op === 'change_bg_color') {
      if (this.runwareAdapter.getApiKey()) {
        try {
          await this.policy.requireCloudConsent('Runware', 'Background removal');
          const bgRes = await this.runwareAdapter.removeBackground(realInput);
          if (bgRes.success && bgRes.outputImageUri) {
            forwardToClient(bgRes.outputImageUri, true);
            return;
          }
        } catch (e) {
          console.warn('[PixelPilot] Cloud removeBackground failed, using smart local segmentation:', e);
        }
      }
      forwardToClient();
      return;
    }

    // If Cloud API Key is missing, automatically execute via Local ImageProcessor Engine
    if (!this.runwareAdapter.getApiKey()) {
      try {
        let inputBuffer: Buffer;
        if (realInput.startsWith('data:image')) {
          const b64 = realInput.replace(/^data:image\/\w+;base64,/, '');
          inputBuffer = Buffer.from(b64, 'base64');
        } else if (fs.existsSync(realInput)) {
          inputBuffer = await fs.promises.readFile(realInput);
        } else {
          forwardToClient();
          return;
        }

        const imageProc = ImageProcessor.getInstance();
        let outBuffer: Buffer | null = null;
        let ext = 'png';
        let textResult: string | undefined;

        const opStr = String(message.operation || '');
        if (opStr === 'remove_background') {
          outBuffer = await imageProc.removeBackground(inputBuffer);
        } else if (opStr === 'upscale') {
          outBuffer = await imageProc.upscale(inputBuffer, message.factor || 2);
        } else if (opStr === 'enhance') {
          outBuffer = await imageProc.enhance(inputBuffer, message.enhanceType || 'clarity');
        } else if (opStr === 'recolor' || opStr === 'color_grade') {
          outBuffer = await imageProc.recolor(inputBuffer, message.colorTarget || 'hair', message.targetColor || 'cyan');
        } else if (opStr === 'style_transfer') {
          outBuffer = await imageProc.styleTransfer(inputBuffer, message.style || 'anime');
        } else if (opStr === 'vectorize') {
          const vRes = await imageProc.vectorize(inputBuffer);
          outBuffer = vRes.previewBuffer;
          textResult = vRes.svgString;
          ext = 'svg';
        } else if (opStr === 'inpaint') {
          let maskBuf: Buffer | undefined;
          if (message.mask) {
            const mB64 = message.mask.replace(/^data:image\/\w+;base64,/, '');
            maskBuf = Buffer.from(mB64, 'base64');
          }
          outBuffer = await imageProc.inpaint(inputBuffer, maskBuf);
        }

        if (outBuffer) {
          const cachedPath = await this.assetStorage.saveToCache(
            ext === 'svg' && textResult ? Buffer.from(textResult, 'utf-8') : outBuffer,
            ext
          );
          const displayUri = this._view ? this.assetStorage.getWebviewUri(cachedPath, this._view.webview) : cachedPath;
          this.uriToPathMap.set(displayUri, cachedPath);

          await this.commitService.commitImageResult({
            sessionId: session.sessionId, parentId: parentNode.nodeId, operation: op,
            intent: { label: message.operationLabel || op },
            result: {
              success: true, outputImageUri: cachedPath, textResult,
              metrics: { model: 'Local Sharp / ImageProcessor Engine', latencyMs: 35, costUsd: 0 }
            }
          });
          this.broadcastSessionState();

          this.postToWebview({
            command: 'actionComplete',
            dataUrl: `data:image/${ext === 'svg' ? 'svg+xml' : 'png'};base64,${outBuffer.toString('base64')}`,
            savedPath: path.basename(cachedPath)
          });
          this.postToWebview({
            command: 'AI_ACTION_SUCCESS',
            payload: { outputUri: displayUri, model: 'Local Engine', latencyMs: 35 }
          });
          return;
        }
      } catch (err: any) {
        console.warn('[PixelPilot] Local execution fallback failed:', err);
        this.sessionManager.addMessage(session.sessionId, {
          sender: 'assistant',
          text: `⚠️ Không thể hoàn tất "${message.operationLabel || op}" bằng engine offline. ${err.message || String(err)}`,
          nodeId: parentNode.nodeId,
          operation: op,
          replyType: 'tool_call',
          toolName: op
        });
        this.broadcastSessionState();
        this.postToWebview({ command: 'actionError', message: err.message || String(err) });
        return;
      }
      // The operation is not implemented by the local engine; let the legacy
      // canvas dispatcher handle only those explicitly supported client tools.
      forwardToClient();
      return;
    }

    let res: AIResult;

    try {
      if (op !== 'mask' && op !== 'extend') {
        await this.policy.requireCloudConsent('Runware', message.operationLabel || op);
      }
      switch (op) {
        case 'remove_background':
          res = await this.runwareAdapter.removeBackground(realInput);
          break;
        case 'upscale':
          res = await this.runwareAdapter.upscale(realInput, message.factor || 2);
          break;
        case 'vectorize':
          res = await this.runwareAdapter.vectorize(realInput);
          break;
        case 'inpaint':
          res = await this.runwareAdapter.inpaint(realInput, message.mask || '', message.prompt || 'high quality restoration');
          break;
        case 'mask':
          res = await this.runwareAdapter.extractMask(realInput);
          break;
        case 'canny':
          res = await this.runwareAdapter.detectEdges(realInput, 'canny');
          break;
        case 'lineart':
          res = await this.runwareAdapter.detectEdges(realInput, 'lineart');
          break;
        case 'caption':
          res = await this.runwareAdapter.generateCaption(realInput);
          break;
        case 'extend':
          res = await this.runwareAdapter.extendCanvas(realInput, 'all', message.prompt);
          break;
        case 'replace_bg':
          res = await this.runwareAdapter.replaceBackground(realInput, message.prompt || 'luxury modern studio');
          break;
        case 'style_transfer':
          res = await this.runwareAdapter.styleTransfer(realInput, message.style || 'anime', message.prompt);
          break;
        case 'enhance':
          res = await this.runwareAdapter.enhanceImage(realInput, message.enhanceType || 'clarity');
          break;
        default:
          res = {
            success: false,
            metrics: { model: 'Unknown', latencyMs: 0, costUsd: 0 },
            error: `Tác vụ không xác định: ${op}`
          };
      }

      // If cloud removal is unavailable, only accept ComfyUI when a real RMBG
      // node handled the request. The adapter's color fallback is intentionally
      // not treated as an AI cutout for complex images.
      if (!res.success && op === 'remove_background') {
        try {
          const comfyResult = await new ComfyUIAdapter().removeBackground(realInput);
          if (comfyResult.success && comfyResult.outputImageUri && /^ComfyUI\b/.test(comfyResult.metrics.model)) {
            res = comfyResult;
          }
        } catch {}
      }

      if (res.success) {
        if (op === 'caption') {
          if (!res.textResult) throw new Error('Caption provider returned no text.');
          this.sessionManager.addMessage(session.sessionId, { sender: 'assistant', text: res.textResult,
            nodeId: parentNode.nodeId, operation: 'caption', metrics: res.metrics });
          this.broadcastSessionState();
          this.postToWebview({ type: 'operationCompleted', operation: op,
            message: /^Local\b/.test(res.metrics.model) ? 'Mô tả chỉ dựa trên metadata ảnh.' : 'Mô tả ảnh bằng Runware.' });
          return;
        }
        if (!res.outputImageUri) throw new Error('Provider returned no image artifact.');
        const committed = await this.commitService.commitImageResult({
          sessionId: session.sessionId, parentId: parentNode.nodeId, operation: op,
          intent: { label: message.operationLabel || op }, prompt: message.prompt,
          maskUri: res.maskUri, result: res
        });
        if (this._view) {
          const displayUri = this.assetStorage.getWebviewUri(committed.outputImageUri, this._view.webview);
          this.uriToPathMap.set(displayUri, committed.outputImageUri);
        }
        this.broadcastSessionState();
        const modeLabel = /^(Local|Sharp)\b/i.test(res.metrics.model) ? 'xử lý cơ bản' :
          /^Runware\b/i.test(res.metrics.model) ? 'Runware' : /^ComfyUI\b/i.test(res.metrics.model) ? 'ComfyUI' : 'nguồn chưa xác định';
        this.postToWebview({ type: 'operationCompleted', operation: op,
          message: `${message.operationLabel || op} hoàn tất bằng ${modeLabel}.` });
      } else {
        const errorText = res.error || 'Không có engine AI phù hợp đang hoạt động.';
        console.warn(`[PixelPilot] AI operation unavailable: ${errorText}`);
        this.sessionManager.addMessage(session.sessionId, {
          sender: 'assistant',
          text: `⚠️ Chưa thể hoàn tất "${message.operationLabel || op}". ${errorText}\n\nHãy kiểm tra API key/credit hoặc khởi động ComfyUI với node BiRefNet/RMBG rồi thử lại.`,
          nodeId: parentNode.nodeId,
          operation: op,
          replyType: 'tool_call',
          toolName: op
        });
        this.broadcastSessionState();
        this.postToWebview({ command: 'actionError', message: errorText });
      }
    } catch (err: any) {
      const errorText = err?.message || String(err);
      console.warn(`[PixelPilot] AI operation failed: ${errorText}`);
      this.postToWebview({ command: 'actionError', message: errorText });
    }
  }

  private broadcastSessionState(): void {
    const activeSession = this.sessionManager.getActiveSession();
    const allSessions = this.sessionManager.getAllSessions().map((s) => ({
      sessionId: s.sessionId,
      title: s.title,
      updatedAt: s.updatedAt,
      nodeCount: Object.keys(s.nodes).length,
      messageCount: s.messages.length
    }));

    // Session files live outside the webview sandbox. Convert operation outputs
    // to data URIs before broadcasting so every chat result can be rendered in
    // both the sidebar and the full Studio panel.
    const webviewSession = activeSession ? {
      sessionId: activeSession.sessionId,
      title: activeSession.title,
      createdAt: activeSession.createdAt,
      updatedAt: activeSession.updatedAt,
      rootNodeId: activeSession.rootNodeId,
      currentNodeId: activeSession.currentNodeId,
      messages: activeSession.messages.map((message) => ({
        ...message,
        outputImageUri: message.outputImageUri
          ? this.assetStorage.getWebviewUri(message.outputImageUri)
          : undefined
      }))
    } : null;
    const history = activeSession ? Object.values(activeSession.nodes).map((node) => ({
      nodeId: node.nodeId,
      parentId: node.parentId,
      operation: node.operation,
      operationLabel: node.operationLabel,
      timestamp: node.timestamp,
      outputImageUri: this.assetStorage.getWebviewUri(node.outputImageUri || node.inputImageUri || '')
    })) : [];

    const update = {
      type: 'sessionUpdated',
      session: webviewSession,
      sessionsList: allSessions,
      history,
      savedPath: activeSession?.nodes[activeSession.currentNodeId]?.params?.exportPath || undefined,
      currentImage: activeSession ? this.assetStorage.getWebviewUri(activeSession.nodes[activeSession.currentNodeId]?.outputImageUri || '') : ''
    };
    this.postToWebview(update);
    this.sessionStateEmitter.fire(update);
  }

  private async saveCurrentImage(targetNodeId?: string): Promise<void> {
    const session = this.sessionManager.getActiveSession();
    if (!session) return;
    const nodeId = targetNodeId || session.currentNodeId;
    const node = session.nodes[nodeId];
    if (!node) return;
    const imageUri = node.outputImageUri || node.inputImageUri;
    if (!imageUri) return;

    const isSvg = imageUri.startsWith('data:image/svg') || node.operation === 'vectorize';
    const ext = isSvg ? 'svg' : 'png';
    const defaultName = `${node.operation}_${Date.now()}.${ext}`;
    const saveUri = await vscode.window.showSaveDialog({
      defaultUri: vscode.Uri.file(defaultName),
      filters: isSvg ? { 'Vector SVG': ['svg'] } : { 'Images': ['png', 'jpg', 'webp'] }
    });

    if (saveUri) {
      let buffer: Buffer;
      const realPath = this.uriToPathMap.get(imageUri) || imageUri;
      if (fs.existsSync(realPath)) {
        buffer = await fs.promises.readFile(realPath);
      } else if (imageUri.startsWith('data:')) {
        const b64 = imageUri.split(',')[1];
        buffer = Buffer.from(b64, 'base64');
      } else {
        buffer = Buffer.from(imageUri);
      }
      await vscode.workspace.fs.writeFile(saveUri, buffer);
      vscode.window.showInformationMessage(`✨ Pixel Pilot: Đã tải và lưu ảnh về máy: ${saveUri.fsPath}`);
    }
  }

  private async exportCurrentSvg(): Promise<void> {
    const session = this.sessionManager.getActiveSession();
    if (!session) return;
    const node = session.nodes[session.currentNodeId];
    if (!node) return;

    let svgContent = node.textResult;
    if (!svgContent && node.outputImageUri.startsWith('data:image/svg+xml;base64,')) {
      svgContent = Buffer.from(node.outputImageUri.split(',')[1], 'base64').toString('utf-8');
    }

    if (!svgContent) {
      vscode.window.showWarningMessage('Nút hiện tại không chứa dữ liệu SVG. Hãy chạy tác vụ "Vectorize sang SVG" trước!');
      return;
    }

    const saveUri = await vscode.window.showSaveDialog({
      defaultUri: vscode.Uri.file('asset_vector.svg'),
      filters: { 'SVG Files': ['svg'] }
    });

    if (saveUri) {
      await vscode.workspace.fs.writeFile(saveUri, Buffer.from(svgContent, 'utf-8'));
      vscode.window.showInformationMessage(`Đã xuất file vector SVG vào: ${saveUri.fsPath}`);
    }
  }

  public postToWebview(message: any): void {
    if (this._view) {
      this._view.webview.postMessage(message);
    }
    this.postMessageEmitter.fire(message);
  }

  /**
   * Loads an image file from path into a new session and immediately triggers an AI operation
   */
  public async loadFileAndExecute(filePath: string, operation?: OperationType, operationLabel?: string): Promise<void> {
    if (!fs.existsSync(filePath)) {
      vscode.window.showErrorMessage(`Không tìm thấy file ảnh: ${filePath}`);
      return;
    }

    const cachedPath = await this.assetStorage.saveToCache(filePath);
    const webviewUri = this._view ? this.assetStorage.getWebviewUri(cachedPath, this._view.webview) : filePath;
    this.uriToPathMap.set(webviewUri, cachedPath);

    const title = path.basename(filePath);
    const session = this.sessionManager.createSession(webviewUri, title);
    this.broadcastSessionState();

    if (operation) {
      await this.executeOperation({
        nodeId: session.rootNodeId,
        operation,
        operationLabel: operationLabel || operation,
        factor: operation === 'upscale' ? 2 : undefined
      });
    }
  }

  /**
   * Creates a brand new empty session and broadcasts to webview
   */
  public createNewSession(title: string = 'Phiên làm việc mới'): void {
    this.sessionManager.createSession('', title);
    this.broadcastSessionState();
  }

  private getHtmlForWebview(webview: vscode.Webview): string {
    const distPath = vscode.Uri.joinPath(this.context.extensionUri, 'webview-ui', 'dist');
    const indexPath = path.join(distPath.fsPath, 'index.html');

    if (fs.existsSync(indexPath)) {
      let html = fs.readFileSync(indexPath, 'utf-8');
      html = html.replace(/(src|href)="(\/|.\/)?assets\/([^"]+)"/g, (match, attr, slash, filename) => {
        const assetUri = webview.asWebviewUri(
          vscode.Uri.joinPath(distPath, 'assets', filename)
        );
        return `${attr}="${assetUri}"`;
      });
      const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource} data: blob: https:; style-src ${webview.cspSource} 'unsafe-inline'; script-src ${webview.cspSource} 'unsafe-inline'; font-src ${webview.cspSource}; connect-src 'none';">`;
      html = html.replace('</head>', `${csp}</head>`);
      return html;
    }

    const webviewPath = path.join(this.context.extensionPath, 'src', 'webview');
    const htmlPath = path.join(webviewPath, 'index.html');
    let html = fs.readFileSync(htmlPath, 'utf-8');
    const cssUri = webview.asWebviewUri(vscode.Uri.file(path.join(webviewPath, 'main.css')));
    const jsUri = webview.asWebviewUri(vscode.Uri.file(path.join(webviewPath, 'app.js')));
    const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource} https: data: blob:; style-src ${webview.cspSource} 'unsafe-inline'; script-src ${webview.cspSource} 'unsafe-inline'; font-src ${webview.cspSource};">`;
    html = html.replace('<!-- CSP_PLACEHOLDER -->', csp);
    html = html.replace('href="main.css"', `href="${cssUri}"`);
    html = html.replace('src="app.js"', `src="${jsUri}"`);
    return html;
  }
}
