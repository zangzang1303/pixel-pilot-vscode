/**
 * Gemini vision tasks without any VS Code dependency, shared by the extension services
 * (OCRService, CodeGenService) and the web demo server.
 */
import { GeminiFetch, geminiText, postGemini } from './geminiConfig';

export const OCR_PROMPT = `You are a high-accuracy OCR (Optical Character Recognition) engine.
Extract ALL text visible in this image verbatim.
Preserve paragraph structure, line breaks, formatting, and language (English, Vietnamese, numbers, symbols, code).
Do NOT summarize, do NOT omit, and do NOT add explanatory text. Output ONLY the extracted text.`;

export const CODEGEN_FRAMEWORKS = ['react-tailwind', 'html-tailwind', 'html-css', 'vue-tailwind'] as const;
export type CodeGenFramework = typeof CODEGEN_FRAMEWORKS[number];

export const isCodeGenFramework = (value: unknown): value is CodeGenFramework =>
  typeof value === 'string' && (CODEGEN_FRAMEWORKS as readonly string[]).includes(value);

export function buildCodeGenPrompt(framework: string): string {
  const styling = framework === 'html-css'
    ? 'Write one self-contained HTML file with plain CSS in a <style> tag. Do not use Tailwind, any other CSS framework, or <script> tags.'
    : 'Use modern Tailwind CSS utility classes with sleek gradients, nice shadows, rounded corners and clean typography.';
  return `You are an expert Frontend Engineer and UI/UX Designer.
Analyze this UI screenshot or wireframe mockup with extreme precision.
Generate modern, pixel-faithful, responsive, and accessible code using ${framework}.
${styling}
Output ONLY the clean source code inside a single markdown code block (\`\`\`tsx or \`\`\`html). No explanations before or after.`;
}

/** Remove one surrounding markdown code fence, if present. */
export function stripMarkdownCodeBlocks(raw: string): string {
  let clean = raw.trim();
  if (clean.startsWith('```')) {
    const firstLineEnd = clean.indexOf('\n');
    if (firstLineEnd !== -1) clean = clean.substring(firstLineEnd + 1);
  }
  if (clean.endsWith('```')) clean = clean.substring(0, clean.lastIndexOf('```')).trim();
  return clean;
}

export function codeGenFileName(framework: string): string {
  if (framework === 'react-tailwind') return 'GeneratedComponent.tsx';
  if (framework === 'vue-tailwind') return 'GeneratedComponent.vue';
  return 'generated_mockup.html';
}

export async function geminiOcr(
  apiKey: string, imageBuffer: Buffer, mimeType: string, options: { signal?: AbortSignal; fetcher?: GeminiFetch } = {}
): Promise<{ fullText: string; lines: string[] }> {
  const { json } = await postGemini(apiKey, {
    contents: [{ parts: [{ text: OCR_PROMPT }, { inlineData: { mimeType: mimeType || 'image/png', data: imageBuffer.toString('base64') } }] }]
  }, { label: 'Gemini OCR', timeoutMs: 60_000, signal: options.signal, fetcher: options.fetcher });
  const fullText = geminiText(json).trim();
  return { fullText, lines: fullText.split('\n').filter(line => line.trim().length > 0) };
}

export async function geminiImageToCode(
  apiKey: string, imageBuffer: Buffer, mimeType: string, framework: CodeGenFramework,
  options: { signal?: AbortSignal; fetcher?: GeminiFetch } = {}
): Promise<{ code: string; framework: CodeGenFramework; suggestedFileName: string }> {
  const { json } = await postGemini(apiKey, {
    contents: [{ parts: [{ text: buildCodeGenPrompt(framework) }, { inlineData: { mimeType: mimeType || 'image/png', data: imageBuffer.toString('base64') } }] }]
  }, { label: 'Gemini image-to-code', timeoutMs: 120_000, signal: options.signal, fetcher: options.fetcher });
  const raw = geminiText(json);
  if (!raw.trim()) throw new Error('Image-to-code provider returned no code.');
  return { code: stripMarkdownCodeBlocks(raw), framework, suggestedFileName: codeGenFileName(framework) };
}
