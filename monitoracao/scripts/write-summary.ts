import fs from 'node:fs';
import path from 'node:path';
import { sanitizeError } from '../lib/time.js';
import type { MonitorCheck, MonitorResult, MonitorStatus } from '../lib/types.js';

function cell(value: unknown): string {
  return String(value ?? '—').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function statusLabel(status: unknown): string {
  const labels: Record<string, string> = {
    up: 'up',
    degraded: 'degraded',
    down: 'down',
    unknown: 'unknown',
  };
  if (typeof status === 'string' && status in labels) return labels[status];
  return String(status);
}

const file = process.argv.slice(2)[0];
if (!file) {
  console.error('Uso: node scripts/write-summary.ts <resultado.json>');
  process.exit(1);
}

try {
  const absolute = path.resolve(process.cwd(), file);
  const result: MonitorResult = JSON.parse(fs.readFileSync(absolute, 'utf8'));
  const lines: string[] = [];
  lines.push('## SimuWatch — monitoramento sintetico');
  lines.push('');
  lines.push(`- **Status geral:** \`${statusLabel(result.overallStatus)}\``);
  lines.push(`- **Atualizado em:** ${result.generatedAt}`);
  lines.push(`- **Modo:** ${result.target.kind} (${result.target.baseUrl})`);
  lines.push(`- **Execucao:** ${result.run.id} / tentativa ${result.run.attempt} (${result.run.trigger})`);
  lines.push(`- **Commit:** \`${result.run.commit}\``);
  lines.push('');
  lines.push(`| Up | Degraded | Down | Unknown | Testados | Total |`);
  lines.push(`|---:|---:|---:|---:|---:|---:|`);
  lines.push(`| ${result.summary.up} | ${result.summary.degraded} | ${result.summary.down} | ${result.summary.unknown} | ${result.summary.tested} | ${result.summary.total} |`);
  lines.push('');
  lines.push('| Simulador | Rota | HTTP | Iframe | Canvas | Status |');
  lines.push('|---|---|---:|---|---|---|');
  for (const monitor of result.monitors) {
    const iframe = monitor.iframe?.present ? (monitor.iframe.visible ? 'presente/visivel' : 'presente/oculto') : 'ausente';
    const canvas = !monitor.canvas?.inspectable
      ? 'nao inspecionavel'
      : monitor.canvas?.present
        ? `${monitor.canvas.visible ? 'visivel' : 'oculto'}/${monitor.canvas.plausible ? 'plausivel' : 'implausivel'}`
        : 'ausente';
    lines.push(`| ${cell(monitor.name)} | ${cell(monitor.route)} | ${cell(monitor.httpStatus ?? '—')} | ${cell(iframe)} | ${cell(canvas)} | \`${statusLabel(monitor.status)}\` |`);
  }
  lines.push('');
  lines.push('> A presenca e as dimensoes do canvas nao provam a logica interna do jogo.');
  console.log(lines.join('\n'));
} catch (error) {
  console.error(sanitizeError(error));
  process.exit(1);
}
