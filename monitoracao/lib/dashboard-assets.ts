import fs from 'node:fs';
import path from 'node:path';
import type { MonitorResult } from './types.js';

type ReportKind = 'live' | 'demo';

/**
 * Copies a normalized report and its screenshots into the static dashboard.
 * Paths are rewritten to remain relative to the dashboard at both `/` and
 * GitHub Pages project subpaths such as `/simuwatch/`.
 */
export function syncDashboardReport(
  monitorDir: string,
  report: MonitorResult,
  kind: ReportKind,
): { reportPath: string; copiedScreenshots: number; omittedScreenshots: number } {
  if (kind === 'live' && report.target.kind !== 'live') {
    throw new Error('O arquivo live-report.json exige um resultado live.');
  }
  if (kind === 'demo' && report.target.kind !== 'mock') {
    throw new Error('O arquivo demo-scenarios.json exige um resultado mock.');
  }

  const dashboardRoot = path.resolve(monitorDir, '..', 'dashboard');
  const publicRoot = path.join(dashboardRoot, 'public');
  const evidenceRoot = path.join(publicRoot, 'evidences');
  const dataRoot = path.join(publicRoot, 'data');
  const filePrefix = kind === 'live' ? 'live' : 'demo';
  const reportName = kind === 'live' ? 'live-report.json' : 'demo-scenarios.json';

  fs.mkdirSync(evidenceRoot, { recursive: true });
  fs.mkdirSync(dataRoot, { recursive: true });
  for (const file of fs.readdirSync(evidenceRoot)) {
    if (file.startsWith(`${filePrefix}-`) && file.endsWith('.png')) {
      fs.rmSync(path.join(evidenceRoot, file), { force: true });
    }
  }

  const dashboardReport = JSON.parse(JSON.stringify(report)) as MonitorResult;
  let copiedScreenshots = 0;
  let omittedScreenshots = 0;
  for (const monitor of dashboardReport.monitors) {
    const screenshotPath = monitor.evidence?.screenshotPath;
    const match = screenshotPath?.match(/^monitoracao\/out\/evidences\/([A-Za-z0-9._-]+\.png)$/);
    if (!match || !/^[a-z0-9-]+$/.test(monitor.id)) {
      if (monitor.evidence) delete monitor.evidence;
      if (screenshotPath) omittedScreenshots += 1;
      continue;
    }

    const source = path.join(monitorDir, 'out', 'evidences', match[1]);
    if (!fs.existsSync(source) || !fs.statSync(source).isFile()) {
      delete monitor.evidence;
      omittedScreenshots += 1;
      continue;
    }

    const publicName = `${filePrefix}-${monitor.id}.png`;
    fs.copyFileSync(source, path.join(evidenceRoot, publicName));
    monitor.evidence = { screenshotPath: `./public/evidences/${publicName}` };
    copiedScreenshots += 1;
  }

  const reportPath = path.join(dataRoot, reportName);
  fs.writeFileSync(reportPath, `${JSON.stringify(dashboardReport, null, 2)}\n`, 'utf8');
  return { reportPath, copiedScreenshots, omittedScreenshots };
}
