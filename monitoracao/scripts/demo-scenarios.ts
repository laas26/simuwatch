import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { checkRoute } from '../lib/checks.js';
import { buildResult, writeJson } from '../lib/normalize.js';
import { syncDashboardReport } from '../lib/dashboard-assets.js';
import { nowIso } from '../lib/time.js';
import type { AllowlistRoute, MonitorResult, MonitorResultEntry } from '../lib/types.js';
import { createMockServer } from '../tests/mock-server.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const monitorDir = path.resolve(here, '..');

const scenarios: Array<{ entry: AllowlistRoute; expected: string; description: string }> = [
  {
    entry: {
      id: 'simulador-saudavel',
      name: 'Simulador saudável com interação',
      path: '/games/2d/arena-sumo/',
      startButtonText: 'Jogar',
      requireCanvas: true,
      criticality: 'alta',
      actions: [{ type: 'key', value: 'ArrowRight' }],
    },
    expected: 'up',
    description: 'Canvas acessível, interação muda a imagem e captura salva.',
  },
  {
    entry: { id: 'canvas-ausente', name: 'Canvas ausente', path: '/games/2d/canvas-missing/' },
    expected: 'up',
    description: 'Canvas não declarado obrigatório; permanece unknown sem reprovar.',
  },
  {
    entry: { id: 'canvas-oculto', name: 'Canvas oculto', path: '/games/2d/canvas-hidden/' },
    expected: 'degraded',
    description: 'O canvas existe, mas está oculto.',
  },
  {
    entry: { id: 'erro-console', name: 'Erro JavaScript', path: '/games/2d/console-error/' },
    expected: 'degraded',
    description: 'Um erro JavaScript é registrado no console.',
  },
  {
    entry: { id: 'erro-http', name: 'Falha HTTP', path: '/games/2d/broken/' },
    expected: 'down',
    description: 'A rota de demonstração responde HTTP 500.',
  },
];

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[char] as string));
}

function htmlReport(result: MonitorResult, expectedById: Map<string, string>): string {
  const rows = result.monitors.map((monitor) => {
    const expected = expectedById.get(monitor.id) ?? 'unknown';
    const file = monitor.evidence?.screenshotPath?.split('/').at(-1);
    const evidence = file
      ? `<a href="evidences/${encodeURIComponent(file)}">Abrir screenshot</a>`
      : 'Sem screenshot';
    const interaction = monitor.interaction
      ? `${monitor.interaction.executed ? 'executada' : 'não executada'} · resposta ${monitor.interaction.responded === null ? 'unknown' : monitor.interaction.responded}`
      : 'não configurada';
    return `<tr><td>${escapeHtml(monitor.name)}</td><td>${escapeHtml(expected)}</td><td>${escapeHtml(monitor.status)}</td><td>${escapeHtml(interaction)}</td><td>${evidence}</td></tr>`;
  }).join('\n');
  return `<!doctype html>
<html lang="pt-BR"><meta charset="utf-8"><title>SimuWatch - cenários demonstrativos</title>
<style>body{font:16px system-ui,sans-serif;max-width:1100px;margin:2rem auto;padding:0 1rem}table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #ccd5ce;padding:.7rem;text-align:left}th{background:#eef4f0}</style>
<h1>SimuWatch — cenários demonstrativos</h1><p>Servidor local em 127.0.0.1. Estados de exemplo, sem acesso a simuladores públicos.</p>
<table><thead><tr><th>Cenário</th><th>Esperado</th><th>Resultado</th><th>Interação</th><th>Evidência</th></tr></thead><tbody>${rows}</tbody></table>
</html>`;
}

export async function runDemoScenarios(): Promise<MonitorResult> {
  const server = await createMockServer({ port: 0 });
  const browser = await chromium.launch({ headless: true });
  const startedAt = nowIso();
  const startedMs = Date.now();
  const monitors: MonitorResultEntry[] = [];
  try {
    for (const scenario of scenarios) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      try {
        monitors.push(await checkRoute(page, server.url, scenario.entry, {
          timeoutMs: 10_000,
          evidenceDir: path.join(monitorDir, 'out', 'evidences'),
        }));
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
    await server.close();
  }

  const finishedAt = nowIso();
  const result = buildResult({
    monitors,
    target: { kind: 'mock', baseUrl: server.url },
    run: {
      id: `demo-${startedMs}`,
      attempt: 1,
      trigger: 'local',
      repository: 'local/simuwatch',
      commit: '0000000',
      branch: 'local',
      workflow: 'demo-scenarios',
      startedAt,
      finishedAt,
      durationMs: Date.now() - startedMs,
    },
  });

  const outDir = path.join(monitorDir, 'out');
  writeJson(path.join(outDir, 'demo-scenarios.json'), result);
  const dashboardAssets = syncDashboardReport(monitorDir, result, 'demo');
  const expectedById = new Map(scenarios.map(({ entry, expected }) => [entry.id, expected]));
  const mismatches = result.monitors.filter((monitor) => monitor.status !== expectedById.get(monitor.id));
  const html = htmlReport(result, expectedById);
  const reportPath = path.join(outDir, 'demo-scenarios.html');
  const fs = await import('node:fs');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(reportPath, html, 'utf8');
  console.log(JSON.stringify({
    mode: 'mock',
    target: '127.0.0.1',
    report: reportPath,
    json: path.join(outDir, 'demo-scenarios.json'),
    dashboardAssets,
    mismatches: mismatches.map((monitor) => ({ id: monitor.id, expected: expectedById.get(monitor.id), actual: monitor.status })),
  }, null, 2));
  if (mismatches.length) process.exitCode = 1;
  return result;
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  runDemoScenarios().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
