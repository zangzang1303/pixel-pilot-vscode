import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import { IAIProvider } from './IAIProvider';
import { AIResult } from '../session/types';
import { ImageProcessor } from '../image/ImageProcessor';
import { fetchWithTimeout } from '../../utils/fetchWithTimeout';
import { FluxBox, FluxRegion, validateFluxBox, validateFluxInstruction, validateFluxRegions } from '../../shared/tool-contracts';

export const FLUX_KLEIN_MODEL = 'bfl:flux@3-image-klein';
/** Runware-hosted FLUX.1 schnell: cheap, fast, and usable on trial credit. */
export const RUNWARE_GENERATION_MODEL = 'runware:100@1';
/** Longest side sent to Klein. Larger inputs are downscaled to keep a run near $0.013 and resized back afterwards. */
export const FLUX_KLEIN_MAX_SIDE = 2048;

/** Keep the aspect ratio, cap the longest side, and snap each side to the provider's step. */
export function providerRequestSize(width: number, height: number, maxSide: number, step: number, upper = 4096): { width: number; height: number } {
  if (!(width > 0) || !(height > 0)) throw new Error('Image size is unknown.');
  const scale = Math.min(1, maxSide / Math.max(width, height));
  const snap = (value: number) => Math.min(upper, Math.max(128, Math.round(value * scale / step) * step));
  return { width: snap(width), height: snap(height) };
}

/** Klein accepts 128–4096 px per side in steps of 16; keep the aspect ratio and cap the longest side. */
export function fluxKleinRequestSize(width: number, height: number, maxSide = FLUX_KLEIN_MAX_SIDE): { width: number; height: number } {
  return providerRequestSize(width, height, maxSide, 16);
}

/** Runware FLUX.1 inpaint requires 128–2048 px per side in multiples of 64; 1024 keeps a run near $0.001–0.002. */
export function runwareInpaintRequestSize(width: number, height: number): { width: number; height: number } {
  return providerRequestSize(width, height, 1024, 64, 2048);
}

/** Compose the Klein prompt; each region is referenced as <id> so the model ties text to its box. */
export function buildFluxRegionPrompt(regions: FluxRegion[], instruction: string): string {
  // Klein follows prompts that describe the finished picture far better than imperative commands:
  // live tests showed "Remove <lamp>" left the lamp in place, while "<lamp> is gone; only wall and
  // floor remain there" removed it cleanly. So every region is phrased as the resulting state.
  const lines: string[] = ['The same photo as the reference.'];
  if (instruction) lines.push(instruction);
  for (const region of regions) {
    if (region.mode === 'edit') lines.push(`<${region.id}> (${region.description}) shows the requested change within its region.`);
    else if (region.mode === 'move') lines.push(`<${region.id}> (${region.description}) now stands at its new position with the same appearance; its old spot shows only the surrounding background.`);
    else lines.push(`<${region.id}> (${region.description}) is gone: where it was there is only the surrounding background, seamlessly continued.`);
  }
  lines.push('Everything else stays exactly as in the reference.');
  return lines.join(' ');
}

/** Prompt for the box -> mask -> inpaint fallback (no move support: inpaint cannot relocate content). */
export function buildRegionInpaintPrompt(regions: FluxRegion[], instruction: string): string {
  // Inpaint prompts describe what should appear inside the mask, not the whole picture.
  const parts: string[] = [];
  const edits = regions.filter(region => region.mode === 'edit');
  const removals = regions.filter(region => region.mode === 'remove');
  if (edits.length) parts.push(`${instruction || 'a cleaner, higher quality version'} (in place of the ${edits.map(region => region.description).join(' and the ')})`);
  if (removals.length) parts.push(`plain continuation of the surrounding background where the ${removals.map(region => region.description).join(' and the ')} was, nothing there`);
  parts.push('same lighting and perspective, photorealistic, seamless');
  return parts.join('; ');
}

function fluxTargetBox(region: FluxRegion): FluxBox | null {
  if (region.mode === 'remove') return null;
  return region.mode === 'move' && region.targetBox ? region.targetBox : region.sourceBox;
}

export class RunwareAdapter implements IAIProvider {
  public name = 'Runware SOTA Cloud Vision';
  private apiKey: string = '';
  private endpoint = 'https://api.runware.ai/v1';

  constructor(apiKey?: string, private readonly resolveApiKey?: () => Promise<string>) {
    this.updateApiKey(apiKey);
  }

  public updateApiKey(key?: string): void {
    this.apiKey = (key || '').trim();
  }

  public getApiKey(): string {
    return this.apiKey;
  }

  private reportedCostMetrics(result: any): { costUsd?: number; costStatus: 'actual' | 'unknown' } {
    const cost = result?.cost;
    return typeof cost === 'number' && Number.isFinite(cost) && cost >= 0
      ? { costUsd: cost, costStatus: 'actual' }
      : { costStatus: 'unknown' };
  }

  public setApiKey(key: string): void {
    this.apiKey = (key || '').trim();
  }

  private normalizeImageInput(imageInput: string): string {
    if (!imageInput) return '';
    if (imageInput.startsWith('data:image')) {
      return imageInput;
    }
    if (fs.existsSync(imageInput)) {
      const ext = path.extname(imageInput).toLowerCase().replace('.', '') || 'png';
      const base64 = fs.readFileSync(imageInput).toString('base64');
      return `data:image/${ext === 'jpg' ? 'jpeg' : ext};base64,${base64}`;
    }
    return imageInput;
  }

  private getBufferFromInput(imageInput: string): Buffer {
    if (imageInput.startsWith('data:image')) {
      const b64 = imageInput.replace(/^data:image\/\w+;base64,/, '');
      return Buffer.from(b64, 'base64');
    }
    if (fs.existsSync(imageInput)) {
      return fs.readFileSync(imageInput);
    }
    return Buffer.from(imageInput, 'base64');
  }

  /** Reject false-positive background-removal responses that are still opaque. */
  private async hasMeaningfulTransparency(imageOutput: string): Promise<boolean> {
    let buffer: Buffer;
    if (/^https?:\/\//i.test(imageOutput)) {
      const response = await fetch(imageOutput);
      if (!response.ok) return false;
      buffer = Buffer.from(await response.arrayBuffer());
    } else {
      buffer = this.getBufferFromInput(imageOutput);
    }

    const { data, info } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    let transparent = 0;
    const pixels = info.width * info.height;
    for (let index = 3; index < data.length; index += info.channels) {
      if (data[index] < 245) transparent++;
    }
    const ratio = transparent / pixels;
    return ratio >= 0.005 && ratio <= 0.995;
  }

  /**
   * Universal extractor for image outputs returned by Runware API
   */
  private extractImageOutput(res: any): string | null {
    if (!res) return null;
    return (
      res.imageDataURI ||
      res.imageURL ||
      res.guideImageDataURI ||
      res.guideImageURL ||
      res.dataURI ||
      (res.base64Data ? `data:image/png;base64,${res.base64Data}` : null) ||
      res.image ||
      res.svg ||
      null
    );
  }

  private selectTaskResult(data: unknown, taskUUID: string): any {
    const results = Array.isArray(data) ? data : [data];
    if (results.length !== 1 || !results[0] || typeof results[0] !== 'object') {
      const matching = results.filter(result => result && typeof result === 'object' && result.taskUUID === taskUUID);
      if (matching.length !== 1) throw new Error('Runware response does not identify a unique matching task.');
      return matching[0];
    }
    const result = results[0];
    if (result.taskUUID !== undefined && result.taskUUID !== taskUUID) {
      throw new Error('Runware response belongs to a different task.');
    }
    return result;
  }

  public async dispatchTasks(tasks: any[], signal?: AbortSignal, timeoutMs = 30_000): Promise<{ data: any; latencyMs: number }> {
    if (signal?.aborted) throw new Error('Provider request cancelled.');
    // A connected adapter must recheck the vault immediately before each send.
    // Clearing a key cannot leave an old in-memory adapter authorized.
    const key = this.resolveApiKey ? (await this.resolveApiKey()).trim() : this.apiKey;
    this.apiKey = key;
    if (!key || key === 'YOUR_RUNWARE_API_KEY') {
      throw new Error('Chưa cấu hình Runware API Key. Hãy nhập API Key của bạn để gửi request thật lên Runware AI (Đăng ký nhận credits tại https://runware.ai)');
    }

    console.log(`[Runware API] Đang gửi request tới: ${this.endpoint} (Tasks: ${tasks.map(t => t.taskType).join(', ')})`);
    const startTime = Date.now();

    const response = await fetchWithTimeout(this.endpoint, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${key}`,
        'Content-Type': 'application/json'
      },
      // Runware reports the exact charge per task when includeCost is requested.
      body: JSON.stringify(tasks.map(task => ({ ...task, includeCost: true }))),
      signal
    }, timeoutMs);

    if (signal?.aborted) throw new Error('Provider request cancelled.');

    const latencyMs = Date.now() - startTime;

    if (!response.ok) {
      const errText = await response.text();
      let parsedErr: any = null;
      try { parsedErr = JSON.parse(errText); } catch {}
      const errMsg = parsedErr?.errors?.[0]?.message || parsedErr?.error || errText;
      throw new Error(`Runware HTTP ${response.status}: ${errMsg}`);
    }

    const json = (await response.json()) as any;
    if (signal?.aborted) throw new Error('Provider request cancelled.');
    if (json.errors && json.errors.length > 0) {
      const messages = json.errors.map((e: any) => e.message || JSON.stringify(e)).join(', ');
      throw new Error(`Lỗi từ Runware API: ${messages}`);
    }

    const resultData = json.data || json;
    console.log(`[Runware API] Phản hồi thành công trong ${latencyMs}ms`);
    return { data: resultData, latencyMs };
  }

  /**
   * Text-to-image on a Runware-hosted model (FLUX.1 schnell, ~$0.001 at 512 px). Runware-hosted
   * models run on trial credit, unlike BFL's FLUX.3 family which needs a paid account.
   */
  public async generateImage(prompt: string, options: { width?: number; height?: number; steps?: number; seed?: number } = {},
    signal?: AbortSignal): Promise<AIResult> {
    const model = RUNWARE_GENERATION_MODEL;
    try {
      if (!prompt.trim()) throw new Error('Prompt rỗng.');
      const size = providerRequestSize(options.width || 1024, options.height || 1024, 1536, 64, 2048);
      const steps = Math.min(8, Math.max(1, Math.round(options.steps && options.steps <= 8 ? options.steps : 4)));
      const seed = Number.isInteger(options.seed) && options.seed! >= 0 ? options.seed! : Math.floor(Math.random() * 2147483647);
      const taskUUID = crypto.randomUUID();
      const { data, latencyMs } = await this.dispatchTasks([{
        taskType: 'imageInference', taskUUID, model, positivePrompt: prompt.trim(),
        width: size.width, height: size.height, steps, seed, numberResults: 1,
        outputFormat: 'PNG', outputType: 'dataURI'
      }], signal, 90_000);
      if (signal?.aborted) throw new Error('Provider request cancelled.');
      const result = this.selectTaskResult(data, taskUUID);
      const outputImageUri = this.extractImageOutput(result);
      if (!outputImageUri) throw new Error('Runware không trả về ảnh.');
      return { success: true, outputImageUri, seed: typeof result.seed === 'number' ? result.seed : seed,
        metrics: { model: `Runware ${model} (FLUX.1 schnell)`, latencyMs, width: size.width, height: size.height, ...this.reportedCostMetrics(result) } };
    } catch (error: any) {
      return { success: false, error: error.message || String(error), metrics: { model, latencyMs: 0, costStatus: 'unknown' } };
    }
  }

  /** Edit an object inside a normalized [top, left, bottom, right] box (single edit region). */
  public async editBoundingBox(imageInput: string, box: number[], description: string, instruction: string, signal?: AbortSignal): Promise<AIResult> {
    try {
      validateFluxBox(box, 'Bounding box');
    } catch {
      return { success: false, error: 'Bounding box phải có dạng [trên, trái, dưới, phải] trong khoảng 0–1000.',
        metrics: { model: FLUX_KLEIN_MODEL, latencyMs: 0, costStatus: 'unknown' } };
    }
    if (!description.trim() || !instruction.trim()) {
      return { success: false, error: 'Cần mô tả đối tượng và yêu cầu chỉnh sửa.',
        metrics: { model: FLUX_KLEIN_MODEL, latencyMs: 0, costStatus: 'unknown' } };
    }
    return this.editRegions(imageInput, [{ id: 'selected_1', mode: 'edit', description, sourceBox: box as FluxBox }], instruction, signal);
  }

  /**
   * FLUX.3 Klein region edit: each region is edited in place, moved/resized, or removed.
   * The request uses the source aspect ratio (snapped to 16 px, longest side capped) and the
   * result is resized back to the exact source size so history and previews stay aligned.
   */
  public async editRegions(imageInput: string, rawRegions: FluxRegion[], rawInstruction: string, signal?: AbortSignal): Promise<AIResult> {
    const model = FLUX_KLEIN_MODEL;
    try {
      const regions = validateFluxRegions(rawRegions);
      const instruction = validateFluxInstruction(regions, rawInstruction);
      const reference = this.normalizeImageInput(imageInput);
      const sourceMeta = await sharp(this.getBufferFromInput(reference)).metadata();
      if (!sourceMeta.width || !sourceMeta.height) throw new Error('Không đọc được kích thước ảnh nguồn.');
      const size = fluxKleinRequestSize(sourceMeta.width, sourceMeta.height);
      const taskUUID = crypto.randomUUID();
      const { data, latencyMs } = await this.dispatchTasks([{
        taskType: 'imageInference', taskUUID, model,
        positivePrompt: buildFluxRegionPrompt(regions, instruction),
        width: size.width, height: size.height,
        inputs: { referenceImages: [reference] },
        settings: {
          boundingBoxes: regions.map(region => ({
            id: region.id, description: region.description, referenceIndex: 0,
            sourceBox: region.sourceBox, targetBox: fluxTargetBox(region)
          }))
        },
        steps: 16, outputFormat: 'PNG', outputType: 'dataURI', includeCost: true
      }], signal, 120_000);
      if (signal?.aborted) throw new Error('Provider request cancelled.');
      const result = this.selectTaskResult(data, taskUUID);
      const rawOutput = this.extractImageOutput(result);
      if (!rawOutput) throw new Error('Runware không trả về ảnh kết quả.');
      const outputImageUri = await this.resizeOutputTo(rawOutput, sourceMeta.width, sourceMeta.height, signal);
      return { success: true, outputImageUri, metrics: { model, latencyMs, ...this.reportedCostMetrics(result) } };
    } catch (error: any) {
      return { success: false, error: error.message || String(error), metrics: { model, latencyMs: 0, costStatus: 'unknown' } };
    }
  }

  /**
   * Runware rejects image-to-image tasks without width/height (multiples of 64, 128–2048).
   * Returns the request size that keeps the aspect ratio, plus the source size to restore.
   */
  private async seedImageSize(reference: string): Promise<{ width: number; height: number; sourceWidth: number; sourceHeight: number } | undefined> {
    try {
      const meta = await sharp(this.getBufferFromInput(reference)).metadata();
      if (!meta.width || !meta.height) return undefined;
      return { ...providerRequestSize(meta.width, meta.height, 1536, 64, 2048), sourceWidth: meta.width, sourceHeight: meta.height };
    } catch {
      // Remote URLs or unreadable input: let Runware validate it and keep its output size.
      return undefined;
    }
  }

  /**
   * Redraw the whole picture from an instruction with FLUX.3 Klein. FLUX.1 schnell image-to-image runs
   * only a few steps, and live runs (16/12/2026) returned almost the same photo for every style.
   * Resolves to the task fields shared by style transfer and background replacement.
   */
  private async wholeImageFields(reference: string): Promise<{ fields: Record<string, unknown>; size?: { sourceWidth: number; sourceHeight: number } }> {
    const common = { model: FLUX_KLEIN_MODEL, inputs: { referenceImages: [reference] }, steps: 16, includeCost: true };
    try {
      const meta = await sharp(this.getBufferFromInput(reference)).metadata();
      if (!meta.width || !meta.height) return { fields: common };
      return { fields: { ...common, ...fluxKleinRequestSize(meta.width, meta.height) }, size: { sourceWidth: meta.width, sourceHeight: meta.height } };
    } catch {
      return { fields: common }; // unreadable input: let Runware validate it
    }
  }

  private seedSizeFields(size: { width: number; height: number } | undefined): { width?: number; height?: number } {
    return size ? { width: size.width, height: size.height } : {};
  }

  private async restoreSeedSize(outputImage: string, size: { sourceWidth: number; sourceHeight: number } | undefined, signal?: AbortSignal): Promise<string> {
    return size ? this.resizeOutputTo(outputImage, size.sourceWidth, size.sourceHeight, signal) : outputImage;
  }

  /** Download (if needed) and resize a provider image to the exact source size as a PNG data URI. */
  private async resizeOutputTo(imageOutput: string, width: number, height: number, signal?: AbortSignal): Promise<string> {
    let buffer: Buffer;
    if (/^https?:\/\//i.test(imageOutput)) {
      const response = await fetchWithTimeout(imageOutput, { signal });
      if (!response.ok) throw new Error(`Không tải được ảnh kết quả (HTTP ${response.status}).`);
      buffer = Buffer.from(await response.arrayBuffer());
    } else {
      buffer = this.getBufferFromInput(imageOutput);
    }
    if (signal?.aborted) throw new Error('Provider request cancelled.');
    const meta = await sharp(buffer).metadata();
    const png = meta.width === width && meta.height === height && meta.format === 'png'
      ? buffer
      : await sharp(buffer).resize(width, height, { fit: 'fill' }).png().toBuffer();
    return `data:image/png;base64,${png.toString('base64')}`;
  }

  /**
   * 1. Remove Background (BiRefNet SOTA Matting)
   */
  public async removeBackground(imageInput: string, options?: { model?: string; signal?: AbortSignal }): Promise<AIResult> {
    try {
      const img = this.normalizeImageInput(imageInput);
      const taskUUID = crypto.randomUUID();
      const payload = [
        {
          taskType: 'removeBackground',
          taskUUID,
          // General is more reliable than the portrait-focused matting variant
          // for illustrations, products, anime and mixed-domain artwork.
          model: options?.model || 'runware:112@5',
          outputFormat: 'PNG',
          outputType: 'dataURI',
          inputs: { image: img }
        }
      ];

      const { data, latencyMs } = await this.dispatchTasks(payload, options?.signal);
      if (options?.signal?.aborted) throw new Error('Provider request cancelled.');
      const res = this.selectTaskResult(data, taskUUID);
      const outputImage = this.extractImageOutput(res);

      if (!outputImage) {
        throw new Error('Runware API không trả về dữ liệu ảnh kết quả. Phản hồi: ' + JSON.stringify(res));
      }
      if (!(await this.hasMeaningfulTransparency(outputImage))) {
        throw new Error('BiRefNet trả về ảnh không có vùng trong suốt; kết quả không được chấp nhận.');
      }

      return {
        success: true,
        outputImageUri: outputImage,
        metrics: {
          model: 'Runware BiRefNet General (runware:112@5)',
          latencyMs,
          ...this.reportedCostMetrics(res)
        }
      };
    } catch (err: any) {
      return {
        success: false,
        metrics: { model: 'Runware BiRefNet General', latencyMs: 0, costStatus: 'unknown' },
        error: err.message || String(err)
      };
    }
  }

  /**
   * 2. Upscale (2x / 4x Super-Resolution)
   */
  public async upscale(imageInput: string, factor: 2 | 4, signal?: AbortSignal): Promise<AIResult> {
    const startedAt = Date.now();
    try {
      const img = this.normalizeImageInput(imageInput);
      const taskUUID = crypto.randomUUID();
      const payload = [
        {
          taskType: 'upscale',
          taskUUID,
          upscaleFactor: factor,
          outputFormat: 'PNG',
          outputType: 'dataURI',
          inputImage: img
        }
      ];

      const { data, latencyMs } = await this.dispatchTasks(payload, signal);
      if (signal?.aborted) throw new Error('Provider request cancelled.');
      const res = this.selectTaskResult(data, taskUUID);
      const outputImage = this.extractImageOutput(res);

      if (!outputImage) {
        throw new Error('Runware API không trả về ảnh upscale. Phản hồi: ' + JSON.stringify(res));
      }

      return {
        success: true,
        outputImageUri: outputImage,
        metrics: {
          model: `Runware Upscale ${factor}x`,
          latencyMs,
          ...this.reportedCostMetrics(res)
        }
      };
    } catch (err: any) {
      if (!signal?.aborted && err.message && (err.message.includes('Insufficient credits') || err.message.includes('400') || err.message.includes('Chưa cấu hình'))) {
        try {
          const buf = this.getBufferFromInput(imageInput);
          const outBuf = await ImageProcessor.getInstance().upscale(buf, factor);
          return {
            success: true,
            outputImageUri: `data:image/png;base64,${outBuf.toString('base64')}`,
            metrics: {
              model: `Sharp Lanczos3 + sharpen upscale ${factor}x`,
              latencyMs: Date.now() - startedAt,
              costStatus: 'unknown'
            }
          };
        } catch {}
      }
      return {
        success: false,
        metrics: { model: 'Runware Upscale', latencyMs: 0, costStatus: 'unknown' },
        error: err.message || String(err)
      };
    }
  }

  /**
   * 3. Vectorize (Raster to Vector SVG)
   */
  public async vectorize(imageInput: string): Promise<AIResult> {
    try {
      const img = this.normalizeImageInput(imageInput);
      const taskUUID = crypto.randomUUID();
      const payload = [
        {
          taskType: 'vectorize',
          taskUUID,
          // Runware now requires a model; Recraft Vectorize turns PNG/JPG into SVG (about $0.01).
          model: 'recraft:1@1',
          inputs: { image: img },
          outputType: 'dataURI'
        }
      ];

      const { data, latencyMs } = await this.dispatchTasks(payload);
      const res = this.selectTaskResult(data, taskUUID);
      const outputUri = this.extractImageOutput(res);

      if (!outputUri) {
        throw new Error('Runware API không trả về dữ liệu Vector SVG. Phản hồi: ' + JSON.stringify(res));
      }

      let svgCode = '';
      if (typeof outputUri === 'string') {
        if (outputUri.startsWith('data:image/svg+xml;base64,')) {
          svgCode = Buffer.from(outputUri.split(',')[1], 'base64').toString('utf-8');
        } else if (outputUri.includes('<svg')) {
          svgCode = outputUri;
        }
      }

      return {
        success: true,
        outputImageUri: outputUri,
        textResult: svgCode || outputUri,
        metrics: {
          model: 'Runware Recraft Vectorizer',
          latencyMs,
          ...this.reportedCostMetrics(res)
        }
      };
    } catch (err: any) {
      return {
        success: false,
        metrics: { model: 'Runware Vectorize', latencyMs: 0, costStatus: 'unknown' },
        error: err.message || String(err)
      };
    }
  }

  /**
   * 4. Inpaint / Generative Edit
   */
  public async inpaint(imageInput: string, maskInput: string, prompt: string, signal?: AbortSignal): Promise<AIResult> {
    try {
      if (signal?.aborted) throw new Error('Provider request cancelled.');
      if (!maskInput) throw new Error('Inpaint requires a non-empty mask.');
      const maskPixels = await sharp(this.getBufferFromInput(maskInput)).ensureAlpha().raw().toBuffer();
      if (signal?.aborted) throw new Error('Provider request cancelled.');
      let hasEditablePixel = false;
      for (let i = 0; i < maskPixels.length; i += 4) {
        if (maskPixels[i + 3] > 80 && (maskPixels[i] > 120 || maskPixels[i + 1] > 120 || maskPixels[i + 2] > 120)) {
          hasEditablePixel = true;
          break;
        }
      }
      if (!hasEditablePixel) throw new Error('Inpaint mask does not contain an editable region.');
      const seedImg = this.normalizeImageInput(imageInput);
      const maskImg = this.normalizeImageInput(maskInput);
      const seedMeta = await sharp(this.getBufferFromInput(seedImg)).metadata();
      if (!seedMeta.width || !seedMeta.height) throw new Error('Không đọc được kích thước ảnh nguồn.');
      // Runware rejects inpaint requests without width/height in multiples of 64.
      const size = runwareInpaintRequestSize(seedMeta.width, seedMeta.height);
      const taskUUID = crypto.randomUUID();
      const payload = [
        {
          taskType: 'imageInference',
          taskUUID,
          positivePrompt: prompt || 'high quality restoration, seamless blending',
          seedImage: seedImg,
          maskImage: maskImg,
          width: size.width,
          height: size.height,
          model: 'runware:100@1',
          outputFormat: 'PNG',
          outputType: 'dataURI'
        }
      ];

      const { data, latencyMs } = await this.dispatchTasks(payload, signal);
      if (signal?.aborted) throw new Error('Provider request cancelled.');
      const res = this.selectTaskResult(data, taskUUID);
      const outputImage = this.extractImageOutput(res);

      if (!outputImage) {
        throw new Error('Runware API không trả về ảnh inpaint. Phản hồi: ' + JSON.stringify(res));
      }
      if (outputImage === seedImg) throw new Error('Inpaint returned the original image without changes.');

      return {
        success: true,
        outputImageUri: outputImage,
        maskUri: maskInput,
        metrics: {
          model: 'Runware Generative Inpainting',
          latencyMs,
          ...this.reportedCostMetrics(res)
        }
      };
    } catch (err: any) {
      return {
        success: false,
        metrics: { model: 'Runware Inpaint', latencyMs: 0, costStatus: 'unknown' },
        error: err.message || String(err)
      };
    }
  }

  /**
   * 5. Extract Binary Mask
   */
  public async extractMask(imageInput: string): Promise<AIResult> {
    const startedAt = Date.now();
    try {
      const buf = this.getBufferFromInput(imageInput);
      const maskBuf = await ImageProcessor.getInstance().extractMask(buf);
      return {
        success: true,
        outputImageUri: `data:image/png;base64,${maskBuf.toString('base64')}`,
        metrics: {
          model: 'Local binary mask (corner-color heuristic)',
          latencyMs: Date.now() - startedAt,
          costUsd: 0,
          costStatus: 'estimated'
        }
      };
    } catch (err: any) {
      return {
        success: false,
        metrics: { model: 'Local binary mask (corner-color heuristic)', latencyMs: Date.now() - startedAt, costUsd: 0, costStatus: 'estimated' },
        error: err.message || String(err)
      };
    }
  }

  /**
   * 6. Edge Detection & Line Art (Canny, Lineart, SoftEdge, Depth)
   */
  public async detectEdges(imageInput: string, method: 'canny' | 'lineart' | 'softedge' | 'depth'): Promise<AIResult> {
    try {
      const img = this.normalizeImageInput(imageInput);
      const taskUUID = crypto.randomUUID();
      const payload = [
        {
          taskType: 'controlNetPreprocess',
          taskUUID,
          preProcessorType: method,
          inputImage: img,
          outputType: 'dataURI'
        }
      ];

      const { data, latencyMs } = await this.dispatchTasks(payload);
      const res = this.selectTaskResult(data, taskUUID);
      const outputImage = this.extractImageOutput(res);

      if (!outputImage) {
        throw new Error(`Runware API không trả về ảnh ${method}. Phản hồi: ` + JSON.stringify(res));
      }

      return {
        success: true,
        outputImageUri: outputImage,
        metrics: {
          model: `Runware Preprocessor (${method.toUpperCase()})`,
          latencyMs,
          ...this.reportedCostMetrics(res)
        }
      };
    } catch (err: any) {
      // Graceful local ControlNet fallback
      try {
        const buf = this.getBufferFromInput(imageInput);
        const outBuf = await ImageProcessor.getInstance().detectEdges(buf, method);
        return {
          success: true,
          outputImageUri: `data:image/png;base64,${outBuf.toString('base64')}`,
          metrics: {
            model: method === 'depth' ? 'Local luminance-based depth approximation'
              : method === 'lineart' ? 'Local Sobel line art' : 'Local Sobel edge detector',
            latencyMs: 35,
            costStatus: 'unknown'
          }
        };
      } catch {}
      return {
        success: false,
        metrics: { model: `Runware Edge (${method})`, latencyMs: 0, costStatus: 'unknown' },
        error: err.message || String(err)
      };
    }
  }

  /**
   * 7. Image Caption & Alt Text
   */
  public async generateCaption(imageInput: string): Promise<AIResult> {
    let fallbackCost: { costUsd?: number; costStatus: 'actual' | 'unknown' } = { costStatus: 'unknown' };
    try {
      const img = this.normalizeImageInput(imageInput);
      const taskUUID = crypto.randomUUID();
      const payload = [
        {
          taskType: 'imageCaption',
          taskUUID,
          model: 'runware:152@1',
          inputImage: img
        }
      ];

      const { data, latencyMs } = await this.dispatchTasks(payload);
      const res = this.selectTaskResult(data, taskUUID);
      fallbackCost = this.reportedCostMetrics(res);
      const captionText = typeof res?.text === 'string' && res.text.trim() ? res.text.trim()
        : typeof res?.caption === 'string' && res.caption.trim() ? res.caption.trim()
        : typeof res === 'string' ? res.trim() : '';
      if (!captionText) throw new Error('Runware caption response did not contain text.');

      return {
        success: true,
        textResult: captionText,
        metrics: {
          model: 'Runware Vision Captioner',
          latencyMs,
          ...fallbackCost
        }
      };
    } catch (err: any) {
      try {
        const localStartedAt = Date.now();
        const buf = this.getBufferFromInput(imageInput);
        const cap = await ImageProcessor.getInstance().generateCaption(buf);
        return {
          success: true,
          textResult: cap,
          metrics: {
            model: 'Local image metadata description (Sharp; no visual understanding)',
            latencyMs: Date.now() - localStartedAt,
            ...fallbackCost
          }
        };
      } catch {}
      return {
        success: false,
        metrics: { model: 'Runware Caption', latencyMs: 0, costStatus: 'unknown' },
        error: err.message || String(err)
      };
    }
  }

  /**
   * 8. Extend Canvas
   */
  public async extendCanvas(imageInput: string, direction: 'all' | 'horizontal' | 'vertical' = 'all', _prompt?: string): Promise<AIResult> {
    const startedAt = Date.now();
    try {
      const buf = this.getBufferFromInput(imageInput);
      const outBuf = await ImageProcessor.getInstance().extendCanvas(buf, direction);
      return {
        success: true,
        outputImageUri: `data:image/png;base64,${outBuf.toString('base64')}`,
        metrics: { model: 'Local canvas expansion (solid border)', latencyMs: Date.now() - startedAt, costUsd: 0, costStatus: 'estimated' }
      };
    } catch (e: any) {
      return { success: false, metrics: { model: 'Local canvas expansion (solid border)', latencyMs: Date.now() - startedAt, costUsd: 0, costStatus: 'estimated' }, error: e.message || String(e) };
    }
  }

  /**
   * 9. Generative AI Background Replacement
   */
  public async replaceBackground(imageInput: string, prompt: string, signal?: AbortSignal): Promise<AIResult> {
    try {
      const img = this.normalizeImageInput(imageInput);
      const { fields, size } = await this.wholeImageFields(img);
      const taskUUID = crypto.randomUUID();
      const bgPrompt = prompt || 'luxury minimalist studio background with soft ambient lighting, photorealistic, 8k resolution';
      const payload = [
        {
          taskType: 'imageInference',
          taskUUID,
          positivePrompt: `The same main subject as in the reference photo, with identical face, clothing, pose, size and position. The entire background is replaced: ${bgPrompt}. Lighting on the subject matches the new background, seamless and photorealistic.`,
          ...fields,
          outputFormat: 'PNG',
          outputType: 'dataURI'
        }
      ];

      const { data, latencyMs } = await this.dispatchTasks(payload, signal);
      if (signal?.aborted) throw new Error('Provider request cancelled.');
      const res = this.selectTaskResult(data, taskUUID);
      const outputImage = this.extractImageOutput(res);

      if (!outputImage) {
        throw new Error('Runware API không trả về ảnh nền mới.');
      }
      if (outputImage === img) {
        throw new Error('Runware returned the original image; background replacement made no change.');
      }

      return {
        success: true,
        outputImageUri: await this.restoreSeedSize(outputImage, size, signal),
        metrics: {
          model: 'FLUX.3 Klein (thay nền)',
          latencyMs,
          ...this.reportedCostMetrics(res)
        }
      };
    } catch (err: any) {
      return {
        success: false,
        metrics: { model: 'Runware Replace Background', latencyMs: 0, costStatus: 'unknown' },
        error: err.message || String(err)
      };
    }
  }

  /**
   * Redraw one reference picture from a full prompt with FLUX.3 Klein (used for outpainting).
   * maxSide caps the paid request; keep pins one part of the picture to its place; the result is resized back to the input size.
   */
  public async redrawWithKlein(imageInput: string, prompt: string, options: { maxSide?: number; keep?: { id: string; description: string; box: FluxBox }; signal?: AbortSignal } = {}): Promise<AIResult> {
    try {
      const img = this.normalizeImageInput(imageInput);
      const { fields, size } = await this.wholeImageFields(img);
      if (!size) throw new Error('Không đọc được kích thước ảnh nguồn.');
      const taskUUID = crypto.randomUUID();
      const { data, latencyMs } = await this.dispatchTasks([{
        taskType: 'imageInference', taskUUID, positivePrompt: prompt, ...fields,
        ...fluxKleinRequestSize(size.sourceWidth, size.sourceHeight, options.maxSide),
        ...(options.keep ? { settings: { boundingBoxes: [{ id: options.keep.id, description: options.keep.description, referenceIndex: 0,
          sourceBox: options.keep.box, targetBox: options.keep.box }] } } : {}),
        outputFormat: 'JPG', outputQuality: 95, outputType: 'dataURI'
      }], options.signal, 120_000);
      if (options.signal?.aborted) throw new Error('Provider request cancelled.');
      const result = this.selectTaskResult(data, taskUUID);
      const output = this.extractImageOutput(result);
      if (!output) throw new Error('Runware không trả về ảnh kết quả.');
      return { success: true, outputImageUri: await this.restoreSeedSize(output, size, options.signal),
        metrics: { model: FLUX_KLEIN_MODEL, latencyMs, ...this.reportedCostMetrics(result) } };
    } catch (err: any) {
      return { success: false, error: err.message || String(err), metrics: { model: FLUX_KLEIN_MODEL, latencyMs: 0, costStatus: 'unknown' } };
    }
  }

  /**
   * 10. AI Style Transfer (Anime, 3D Pixar, Pixel Art, Cyberpunk, Oil Painting, Sketch)
   */
  public async styleTransfer(imageInput: string, style: string, customPrompt?: string): Promise<AIResult> {
    const stylePrompts: Record<string, string> = {
      anime: 'masterpiece anime illustration style, Makoto Shinkai aesthetic, vibrant sky, clean lines, high detail',
      '3d_pixar': '3D Pixar Disney animated movie style, cute clay render, octane render, smooth subsurface scattering, studio rim light',
      pixel_art: 'retro 16-bit pixel art sprite, vintage arcade game graphic, vibrant color palette, distinct pixel grid',
      cyberpunk: 'futuristic cyberpunk neon synthwave style, glowing purple and teal lights, rainy night reflections, high tech',
      oil_painting: 'classic oil painting on textured canvas, impressionist visible brush strokes, Rembrandt dramatic lighting',
      sketch: 'detailed pencil sketch, graphite cross-hatching, clean hand-drawn lineart, fine art drawing'
    };

    const targetPrompt = customPrompt || stylePrompts[style] || `${style} artistic style, masterpiece, high detail`;

    try {
      const img = this.normalizeImageInput(imageInput);
      const { fields, size } = await this.wholeImageFields(img);
      const taskUUID = crypto.randomUUID();
      const payload = [
        {
          taskType: 'imageInference',
          taskUUID,
          positivePrompt: `The reference picture completely redrawn as ${targetPrompt}. Same subject, pose and composition, but nothing looks like a photograph anymore.`,
          ...fields,
          outputFormat: 'PNG',
          outputType: 'dataURI'
        }
      ];

      const { data, latencyMs } = await this.dispatchTasks(payload);
      const res = this.selectTaskResult(data, taskUUID);
      const outputImage = this.extractImageOutput(res);

      if (!outputImage) {
        throw new Error(`Runware API không trả về ảnh phong cách ${style}.`);
      }

      return {
        success: true,
        outputImageUri: await this.restoreSeedSize(outputImage, size),
        metrics: {
          model: `FLUX.3 Klein (${style})`,
          latencyMs,
          ...this.reportedCostMetrics(res)
        }
      };
    } catch (err: any) {
      if (err.message && (err.message.includes('Insufficient credits') || err.message.includes('400') || err.message.includes('Chưa cấu hình'))) {
        try {
          const buf = this.getBufferFromInput(imageInput);
          const outBuf = await ImageProcessor.getInstance().styleTransfer(buf, style);
          return {
            success: true,
            outputImageUri: `data:image/png;base64,${outBuf.toString('base64')}`,
            metrics: {
              model: `Local style filter (${style})`,
              latencyMs: 45,
              costStatus: 'unknown'
            }
          };
        } catch {}
      }
      return {
        success: false,
        metrics: { model: `Runware Style (${style})`, latencyMs: 0, costStatus: 'unknown' },
        error: err.message || String(err)
      };
    }
  }

  /**
   * 11. AI Image Enhancement & Color Grade
   */
  public async enhanceImage(imageInput: string, type: 'clarity' | 'hdr' | 'face_restore' | 'vintage' = 'clarity', signal?: AbortSignal): Promise<AIResult> {
    const startedAt = Date.now();
    const enhancePrompts: Record<string, string> = {
      clarity: 'ultra sharp detail, 8k uhd, crystal clear focus, high fidelity, deblur',
      hdr: 'high dynamic range HDR lighting, vibrant cinematic color grading, balanced shadows, vivid highlights',
      face_restore: 'flawless skin texture, sharp expressive eyes, professional portrait photography, studio softbox lighting',
      vintage: '35mm vintage film photograph, warm kodachrome aesthetic, subtle film grain, nostalgic tone'
    };

    try {
      const img = this.normalizeImageInput(imageInput);
      const size = await this.seedImageSize(img);
      const taskUUID = crypto.randomUUID();
      const payload = [
        {
          taskType: 'imageInference',
          taskUUID,
          positivePrompt: enhancePrompts[type] || enhancePrompts.clarity,
          seedImage: img,
          model: 'runware:100@1',
          strength: 0.35,
          ...this.seedSizeFields(size),
          outputFormat: 'PNG',
          outputType: 'dataURI'
        }
      ];

      const { data, latencyMs } = await this.dispatchTasks(payload, signal);
      if (signal?.aborted) throw new Error('Provider request cancelled.');
      const res = this.selectTaskResult(data, taskUUID);
      const outputImage = this.extractImageOutput(res);

      if (!outputImage) {
        throw new Error('Runware API không trả về ảnh sau khi tối ưu hóa.');
      }

      return {
        success: true,
        outputImageUri: await this.restoreSeedSize(outputImage, size, signal),
        metrics: {
          model: `Runware AI Enhance (${type.toUpperCase()})`,
          latencyMs,
          ...this.reportedCostMetrics(res)
        }
      };
    } catch (err: any) {
      if (!signal?.aborted && err.message && (err.message.includes('Insufficient credits') || err.message.includes('400') || err.message.includes('Chưa cấu hình'))) {
        try {
          const buf = this.getBufferFromInput(imageInput);
          const outBuf = await ImageProcessor.getInstance().enhance(buf, type);
          return {
            success: true,
            outputImageUri: `data:image/png;base64,${outBuf.toString('base64')}`,
            metrics: {
              model: `Sharp local enhance (${type})`,
              latencyMs: Date.now() - startedAt,
              costStatus: 'unknown'
            }
          };
        } catch {}
      }
      return {
        success: false,
        metrics: { model: `Runware Enhance (${type})`, latencyMs: 0, costStatus: 'unknown' },
        error: err.message || String(err)
      };
    }
  }
}
