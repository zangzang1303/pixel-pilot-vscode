import { fetchWithTimeout } from '../../utils/fetchWithTimeout';

/**
 * One place for Gemini API details. Fixed ids retire quickly (gemini-1.5-flash returns 404 and
 * gemini-2.5-flash is closed to new keys), so the default is Google's rolling "latest" alias and
 * callers fall back to the next model when one is retired (404) or overloaded (503).
 */
export const GEMINI_DEFAULT_MODEL = 'gemini-flash-lite-latest';
export const GEMINI_FALLBACK_MODELS = ['gemini-flash-lite-latest', 'gemini-3-flash-preview', 'gemini-flash-latest'];

export function geminiGenerateUrl(model: string = GEMINI_DEFAULT_MODEL): string {
  const safe = /^[a-z0-9.\-]+$/i.test(model) ? model : GEMINI_DEFAULT_MODEL;
  return `https://generativelanguage.googleapis.com/v1beta/models/${safe}:generateContent`;
}

/** The key travels in a header, never in the URL, so it cannot leak through logged URLs. */
export function geminiHeaders(apiKey: string): Record<string, string> {
  return { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey };
}

/** Build an error that keeps the HTTP status and Google's message (e.g. 429 RESOURCE_EXHAUSTED). */
export async function geminiHttpError(label: string, res: Response): Promise<Error> {
  let detail = res.statusText;
  try {
    const body = await res.json() as { error?: { message?: string; status?: string } };
    detail = [body.error?.status, body.error?.message].filter(Boolean).join(': ') || detail;
  } catch { /* Keep the status text. */ }
  return new Error(`${label} HTTP ${res.status}: ${detail}`);
}

export type GeminiFetch = (url: string, init: RequestInit, timeoutMs: number) => Promise<Response>;

/**
 * POST a generateContent body, trying the preferred model first and then the fallbacks when a
 * model is retired (404), temporarily overloaded (503) or does not answer in time. Other errors (401/403/429/400) stop at once.
 */
export async function postGemini(
  apiKey: string,
  body: unknown,
  options: { label: string; model?: string; timeoutMs?: number; signal?: AbortSignal; fetcher?: GeminiFetch } = { label: 'Gemini' }
): Promise<{ json: any; model: string }> {
  const fetcher: GeminiFetch = options.fetcher || ((url, init, timeoutMs) => fetchWithTimeout(url, init, timeoutMs));
  const models = [...new Set([options.model, ...GEMINI_FALLBACK_MODELS].filter((m): m is string => Boolean(m)))];
  let lastError: Error | undefined;
  for (const model of models) {
    let res: Response;
    try {
      res = await fetcher(geminiGenerateUrl(model), {
        method: 'POST', headers: geminiHeaders(apiKey), body: JSON.stringify(body), signal: options.signal
      }, options.timeoutMs ?? 60_000);
    } catch (error) {
      // An overloaded model sometimes hangs instead of returning 503. A user's cancel still stops at once.
      if (options.signal?.aborted) throw error;
      lastError = error instanceof Error ? error : new Error(String(error));
      continue;
    }
    if (res.ok) return { json: await res.json(), model };
    const httpError = await geminiHttpError(options.label, res);
    // Free quotas are per model and small on previews: a fallback without quota is skipped, and the
    // first model's error is the one worth reporting.
    if (res.status === 429 && lastError) continue;
    lastError = httpError;
    if (res.status !== 404 && res.status !== 503) throw lastError;
  }
  throw lastError || new Error(`${options.label}: no Gemini model available.`);
}

/** First text part of a generateContent response. */
export function geminiText(json: any): string {
  const parts = json?.candidates?.[0]?.content?.parts;
  return Array.isArray(parts) ? parts.map((part: any) => part?.text || '').join('') : '';
}
