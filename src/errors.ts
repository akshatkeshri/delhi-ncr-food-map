/** Format unknown thrown values, including Supabase PostgrestError objects. */
export function formatError(error: unknown, fallback = 'Something went wrong.'): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'string' && error.trim()) return error.trim();
  if (error && typeof error === 'object') {
    const record = error as Record<string, unknown>;
    const parts = [record.message, record.details, record.hint]
      .filter((part): part is string => typeof part === 'string' && Boolean(part.trim()))
      .map((part) => part.trim());
    const unique = [...new Set(parts)];
    if (unique.length) {
      const code = typeof record.code === 'string' && record.code ? ` (${record.code})` : '';
      return `${unique.join(' — ')}${code}`;
    }
  }
  return fallback;
}
