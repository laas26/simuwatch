export function nowIso(): string {
  return new Date().toISOString();
}

export function durationSince(startedAtMs: number, finishedAtMs: number = Date.now()): number {
  return Math.max(0, Math.round(finishedAtMs - startedAtMs));
}

export function isIsoDate(value: unknown): boolean {
  if (typeof value !== 'string' || !value) return false;
  const date = new Date(value);
  return !Number.isNaN(date.getTime());
}

export function ageHours(value: string | number | Date, nowMs: number = Date.now()): number {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return Number.POSITIVE_INFINITY;
  return Math.max(0, (nowMs - date.getTime()) / 3_600_000);
}

export function sanitizeText(value: unknown, maxLength = 2000): string {
  const text = String(value ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/\r\n/g, '\n')
    .trim();
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
}

export function sanitizeUrl(raw: unknown, baseUrl?: string | URL): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const url = new URL(raw, baseUrl);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    url.username = '';
    url.password = '';
    url.search = '';
    url.hash = '';
    return url.href;
  } catch {
    return null;
  }
}

export function sanitizeError(error: unknown, maxLength = 2000): string {
  const message = error instanceof Error ? error.message : String(error ?? '');
  const withoutUrls = message.replace(/https?:\/\/[^\s"'<>]+/g, (candidate) => {
    return sanitizeUrl(candidate) ?? '[url removida]';
  });
  return sanitizeText(withoutUrls, maxLength);
}
