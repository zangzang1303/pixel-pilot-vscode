/** Human-readable size change, e.g. "1.2 MB → 182.4 KB (−85%)". */
export function formatBytes(bytes: number): string {
  if (!(bytes >= 0)) return '?';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

export function compressionSummary(beforeBytes: number, afterBytes: number): string {
  const change = beforeBytes > 0 ? Math.round((afterBytes - beforeBytes) / beforeBytes * 100) : 0;
  const sign = change > 0 ? '+' : change < 0 ? '−' : '±';
  return `${formatBytes(beforeBytes)} → ${formatBytes(afterBytes)} (${sign}${Math.abs(change)}%)`;
}
