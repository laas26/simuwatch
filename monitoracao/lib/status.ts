import { isCheckStatus, isMonitorStatus, isRecord } from './guards.js';
import type {
  MonitorResultEntry,
  MonitorStatus,
  MonitorStatusInput,
  MonitorSummary,
} from './types.js';

export const MONITOR_STATUSES: readonly MonitorStatus[] = ['up', 'degraded', 'down', 'unknown'];

export function deriveMonitorStatus({
  tested,
  navigationError,
  httpStatus,
  iframe,
  requireIframe = true,
  canvas,
  requireCanvas = false,
  interaction,
  consoleErrors = [],
  evidenceCaptured,
}: MonitorStatusInput): MonitorStatus {
  if (!tested) return 'unknown';
  if (navigationError) return 'down';
  const status = typeof httpStatus === 'number' && Number.isInteger(httpStatus) ? httpStatus : null;
  if (status === null || status < 200 || status >= 400) return 'down';
  if (iframe?.present && !iframe.visible) return 'degraded';
  if (requireIframe && !iframe?.present) return 'degraded';
  if (canvas?.inspectable && canvas.present && (!canvas.visible || !canvas.plausible)) return 'degraded';
  if (requireCanvas && !canvas?.inspectable) return 'degraded';
  if (requireCanvas && !canvas?.present) return 'degraded';
  if (interaction && (!interaction.executed || interaction.responded !== true)) return 'degraded';
  if (consoleErrors.length > 0) return 'degraded';
  if (evidenceCaptured === false) return 'degraded';
  return 'up';
}

function monitorValue(monitor: Record<string, any>, field: string): unknown {
  return monitor[field];
}

export function deriveOverallStatus(monitors: unknown): MonitorStatus {
  const list = Array.isArray(monitors) ? monitors.filter(isRecord) : [];
  const tested = list.filter((monitor) => monitorValue(monitor, 'tested') === true);
  if (tested.length === 0) return 'unknown';
  const statuses = tested.map((monitor) => {
    const status = monitorValue(monitor, 'status');
    return isMonitorStatus(status) ? status : 'unknown';
  });
  if (statuses.every((status) => status === 'unknown')) return 'unknown';
  if (statuses.every((status) => status === 'up')) return 'up';
  if (statuses.every((status) => status === 'down')) return 'down';
  if (
    statuses.some((status) => status === 'down')
    && !statuses.some((status) => status === 'up' || status === 'degraded')
  ) {
    return 'down';
  }
  return 'degraded';
}

export function summarizeMonitors(monitors: unknown): MonitorSummary {
  const list = Array.isArray(monitors) ? monitors : [];
  const summary: MonitorSummary = {
    total: list.length,
    tested: 0,
    up: 0,
    degraded: 0,
    down: 0,
    unknown: 0,
    checks: { pass: 0, fail: 0, unknown: 0 },
  };

  for (const monitor of list) {
    if (!isRecord(monitor)) continue;
    if (monitor.tested === true) summary.tested += 1;
    if (isMonitorStatus(monitor.status)) summary[monitor.status] += 1;
    const checks = Array.isArray(monitor.checks) ? monitor.checks : [];
    for (const check of checks) {
      if (isRecord(check) && isCheckStatus(check.status)) summary.checks[check.status] += 1;
    }
  }

  return summary;
}

export function statusIsFailure(status: MonitorStatus | string): boolean {
  return status !== 'up';
}

export function monitorStatusOf(monitor: MonitorResultEntry): MonitorStatus {
  return monitor.status;
}
