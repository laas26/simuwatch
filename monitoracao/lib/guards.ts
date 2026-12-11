export function isRecord(value: unknown): value is Record<string, any> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

export function isMonitorStatus(value: unknown): value is 'up' | 'degraded' | 'down' | 'unknown' {
  return value === 'up' || value === 'degraded' || value === 'down' || value === 'unknown';
}

export function isCheckStatus(value: unknown): value is 'pass' | 'fail' | 'unknown' {
  return value === 'pass' || value === 'fail' || value === 'unknown';
}
