// types.ts - Data structures for Context-Aware Visual DAG History & Codex-Style Sessions

export type OperationType =
  | 'original'
  | 'generate'
  | 'remove_background'
  | 'change_bg_color'
  | 'upscale'
  | 'vectorize'
  | 'inpaint'
  | 'replace_bg'
  | 'style_transfer'
  | 'enhance'
  | 'color_grade'
  | 'recolor'
  | 'mask'
  | 'canny'
  | 'lineart'
  | 'caption'
  | 'extend'
  | 'preprocess'
  | 'white_bg'
  | 'avatar'
  | 'icons'
  | 'export_webp';

export interface NodeMetrics {
  model: string;
  latencyMs: number;
  costUsd?: number;
  /** actual = provider-reported; estimated = local/known tariff estimate; unknown = no defensible value. */
  costStatus?: 'actual' | 'estimated' | 'unknown';
  width?: number;
  height?: number;
  fileSizeKb?: number;
  softMattingRatio?: number;
}

export interface HistoryNode {
  nodeId: string;
  parentId: string | null;           // Enables non-linear branching in DAG
  childrenIds: string[];             // Direct children nodes
  timestamp: number;
  operation: OperationType;
  operationLabel: string;
  inputImageUri: string;             // Base64 Data URI or file path
  outputImageUri: string;            // Result image or SVG
  maskUri?: string;                  // Optional mask used in inpaint/segmentation
  prompt?: string;                   // Text prompt for inpainting/generative fill
  params?: Record<string, any>;      // Custom parameters (upscale factor, threshold, etc.)
  textResult?: string;               // Textual output (caption, SVG code, CSS snippet)
  metrics: NodeMetrics;
}

export interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant' | 'system';
  timestamp: number;
  text: string;
  nodeId?: string;                   // Linked to DAG node
  operation?: OperationType;
  outputImageUri?: string;
  metrics?: NodeMetrics;
  thought?: string;                  // Agent reasoning / Chain of Thought
  replyType?: 'chat' | 'tool_call';  // Whether this was a conversation or tool execution
  toolName?: string;                 // Executed tool name if any
  planId?: string;                   // Durable plan owned by a user request
  resumePlanId?: string;             // Assistant message offering resume

  suggestions?: Array<{ label: string; reason: string; intent: ParsedIntent }>;
  /** Quick answers to a Copilot question; picking one sends its value. */
  options?: Array<{ label: string; value: string }>;
  /** Who understood the request, shown honestly in the chat. */
  source?: 'rules' | 'context' | 'gemini' | 'fallback';
  note?: string;
}

export interface ImageSession {
  sessionId: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  rootNodeId: string;
  currentNodeId: string;
  nodes: Record<string, HistoryNode>; // In-memory hashmap of the complete DAG
  messages: ChatMessage[];            // Prompt & conversation history for this session
}

export interface AIResult {
  success: boolean;
  outputImageUri?: string;
  maskUri?: string;
  textResult?: string;
  metrics: NodeMetrics;
  error?: string;
  /** Seed actually used by a generator, so the user can reproduce the image. */
  seed?: number;
}

export interface ParsedIntent {
  operation: OperationType;
  label: string;
  factor?: 2 | 4;
  promptText?: string;
  preprocessor?: 'canny' | 'lineart' | 'softedge' | 'depth';
  style?: string;
  bgPreset?: string;
  enhanceType?: 'clarity' | 'hdr' | 'face_restore' | 'vintage';
  strength?: 'light' | 'normal' | 'strong';
  colorTarget?: 'hair' | 'clothes' | 'background' | 'general';
  targetColor?: 'red' | 'blue' | 'cyan' | 'green' | 'purple' | 'pink' | 'yellow' | 'orange' | 'black' | 'white' | 'brown' | 'gray';
}
