import type { MonitorResult } from './types.js';

export interface Alert {
  route: string;
  status: 'down' | 'degraded';
  message: string;
  dedupKey: string;
}

export function collectAlerts(result: MonitorResult): Alert[] {
  const alerts: Alert[] = [];
  for (const monitor of result.monitors) {
    if (monitor.status !== 'down' && monitor.status !== 'degraded') continue;

    const parts = [
      `Monitor ${monitor.route} esta ${monitor.status}`,
      `execucao ${result.run.id}-${result.run.attempt}`,
      `finalizada em ${monitor.finishedAt}`,
    ];
    if (monitor.error) parts.push(`erro: ${monitor.error}`);
    if (monitor.evidence?.screenshotPath) {
      parts.push(`evidencia: ${monitor.evidence.screenshotPath}`);
    }

    alerts.push({
      route: monitor.route,
      status: monitor.status,
      message: parts.join(' | '),
      dedupKey: `${monitor.route}|${monitor.status}`,
    });
  }
  return alerts;
}

export function dedupeAlerts(alerts: Alert[], seen: Set<string>): Alert[] {
  const fresh: Alert[] = [];
  for (const alert of alerts) {
    if (seen.has(alert.dedupKey)) continue;
    seen.add(alert.dedupKey);
    fresh.push(alert);
  }
  return fresh;
}
