import sharp from 'sharp';
import { CanvasActionTarget } from './CanvasActionCommitService';
import { PreviewService } from './PreviewService';

export interface CanvasPreviewPayload {
  target: CanvasActionTarget;
  action: string;
  output: Buffer;
  preview?: Buffer;
  fileName: string;
  options: Record<string, unknown>;
}

export interface CanvasPreviewApplied {
  dataUrl: string;
  savedPath: string;
  sessionId: string;
  nodeId: string;
  metrics: {
    model: string;
    latencyMs: number;
    costUsd?: number;
    costStatus: 'actual' | 'estimated' | 'unknown';
  };
}

const ACTION_LABELS: Record<string, string> = {
  removeBackground: 'Tách nền', upscale: 'Phóng to', enhance: 'Làm nét', mask: 'Tạo mask',
  canny: 'Dò biên', edgeDetection: 'Dò biên', lineart: 'Nét vẽ', lineExtraction: 'Nét vẽ',
  depth: 'Ảnh độ sâu', extend: 'Mở rộng khung', recolor: 'Đổi màu',
  styleTransfer: 'Chuyển phong cách', vectorize: 'Tạo SVG', inpaint: 'Inpaint'
};

export async function stageCanvasImagePreview(
  previews: PreviewService<CanvasPreviewPayload, CanvasPreviewApplied>,
  input: CanvasPreviewPayload & { previewId: string; sourceRevision: string; originalUrl: string; signal?: AbortSignal }
) {
  if (input.signal?.aborted) throw new Error('Operation cancelled.');
  const previewPng = await sharp(input.preview || input.output).png().toBuffer();
  if (input.signal?.aborted) throw new Error('Operation cancelled.');
  previews.stage({
    previewId: input.previewId, sessionId: input.target.sessionId, parentNodeId: input.target.parentId,
    sourceRevision: input.sourceRevision,
    payload: { target: input.target, action: input.action, output: input.output,
      preview: input.preview, fileName: input.fileName, options: input.options }
  });
  const provider = typeof input.options.provider === 'string' ? input.options.provider : 'local';
  const model = typeof input.options.model === 'string' ? input.options.model : provider;
  const seconds = typeof input.options.latencyMs === 'number' ? ` · ${(input.options.latencyMs / 1000).toFixed(1)}s` : '';
  const cost = typeof input.options.costUsd === 'number' ? `$${input.options.costUsd.toFixed(4)}`
    : ['sharp', 'comfyui', 'local-hybrid', 'local'].includes(provider) ? '$0' : 'chi phí chưa rõ';
  return {
    command: 'previewReady' as const,
    previewUrl: `data:image/png;base64,${previewPng.toString('base64')}`,
    originalUrl: input.originalUrl,
    planId: input.previewId,
    operationLabel: `${ACTION_LABELS[input.action] || input.action} · ${model}${seconds} · ${cost}`
  };
}
