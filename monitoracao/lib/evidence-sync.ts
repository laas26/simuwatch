import fs from 'node:fs';
import path from 'node:path';
import type { MonitorResult } from './types.js';

export interface EvidenceSyncSummary {
  rewritten: string[];
  removed: string[];
}

export interface EvidenceSyncOptions {
  /** Pasta que contém as cópias públicas live-<id>.png do painel. */
  evidenceRoot: string;
  /** Sobrescreve a checagem de arquivo nos testes. */
  fileExists?: (publicName: string) => boolean;
}

/**
 * Reescreve evidence.screenshotPath de um resultado live para as cópias
 * públicas geradas por syncDashboardReport, para que o JSON publicado em
 * monitor-data aponte para imagens que existem no GitHub Pages. Um
 * screenshot sem cópia pública perde o campo evidence em vez de apontar
 * para um caminho inexistente no site. Resultados mock não são alterados.
 */
export function syncEvidencePaths(
  result: MonitorResult,
  options: EvidenceSyncOptions,
): EvidenceSyncSummary {
  const summary: EvidenceSyncSummary = { rewritten: [], removed: [] };
  if (result.target.kind !== 'live') return summary;

  const exists = options.fileExists ?? ((publicName: string): boolean => {
    const candidate = path.join(options.evidenceRoot, publicName);
    return fs.existsSync(candidate) && fs.statSync(candidate).isFile();
  });

  for (const monitor of result.monitors) {
    const screenshotPath = monitor.evidence?.screenshotPath;
    if (!screenshotPath) continue;

    const isLocal = /^monitoracao\/out\/evidences\/[A-Za-z0-9._-]+\.png$/.test(screenshotPath);
    const isPublic = /^\.\/public\/evidences\/[A-Za-z0-9._-]+\.png$/.test(screenshotPath);
    if (!isLocal && !isPublic) continue;

    const publicName = `live-${monitor.id}.png`;
    if (/^[a-z0-9-]+$/.test(monitor.id) && exists(publicName)) {
      if (!isPublic) {
        monitor.evidence = { screenshotPath: `./public/evidences/${publicName}` };
        summary.rewritten.push(monitor.id);
      }
    } else {
      delete monitor.evidence;
      summary.removed.push(monitor.id);
    }
  }

  return summary;
}
