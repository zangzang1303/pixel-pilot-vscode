/** Advance a bounded sequence of generated candidates without repeating a seed. */
export function appendGenerationCandidate<T>(
  total: number,
  baseSeed: number,
  candidates: readonly T[],
  candidate: T
): { candidates: T[]; nextSeed?: number } {
  if (!Number.isInteger(total) || total < 2 || total > 4) throw new Error('Batch size must be 2–4.');
  if (!Number.isSafeInteger(baseSeed) || baseSeed < 0) throw new Error('Batch seed must be a non-negative integer.');
  if (candidates.length >= total) throw new Error('Generation batch is already complete.');
  const next = [...candidates, candidate];
  return { candidates: next, nextSeed: next.length < total ? baseSeed + next.length : undefined };
}
