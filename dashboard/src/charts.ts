// Graficos SVG gerados por string: sem bibliotecas e sem DOM, para que o
// mesmo payload de SLA produza sempre o mesmo HTML (RF-5, RF-6, RN-2, RN-4).

import type {
  SlaAvailabilityPoint,
  SlaReport,
  SlaResponseTimePoint,
} from './sla.js';

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[character] as string));
}

function escapeAttr(value: unknown): string {
  return escapeHtml(value);
}

function formatPercent(value: number): string {
  return `${Number(value.toFixed(2)).toString()}%`;
}

function formatDuration(milliseconds: number): string {
  const value = Number(milliseconds) || 0;
  return value >= 1000
    ? `${(value / 1000).toFixed(1).replace('.', ',')} s`
    : `${Math.round(value)} ms`;
}

function formatGeneratedAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'UTC',
  }).format(date);
}

function sortedPoints<T extends { week: string }>(points: T[]): T[] {
  return [...points].sort((a, b) => {
    if (a.week < b.week) return -1;
    if (a.week > b.week) return 1;
    return 0;
  });
}

function shortWeek(week: string): string {
  return week.replace(/^\d{4}-/, '');
}

export function renderAvailabilityChart(report: SlaReport, route: string): string {
  const points = sortedPoints(
    report.availability.filter((point: SlaAvailabilityPoint) => point.route === route),
  );
  if (!points.length) return '';

  const width = 380;
  const height = 190;
  const left = 44;
  const right = 16;
  const top = 24;
  const bottom = 42;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const slot = plotWidth / points.length;
  const barWidth = Math.min(46, Math.max(14, slot - 10));

  const gridLines = [0, 25, 50, 75, 100].map((tick) => {
    const y = top + plotHeight - (tick / 100) * plotHeight;
    return `<line x1="${left}" y1="${y.toFixed(1)}" x2="${width - right}" y2="${y.toFixed(1)}" class="sla-grid-line" />`
      + `<text x="${left - 8}" y="${(y + 3).toFixed(1)}" text-anchor="end" class="sla-axis-text">${tick}%</text>`;
  }).join('');

  const bars = points.map((point, index) => {
    const value = Math.max(0, Math.min(100, point.availability));
    const barHeight = (value / 100) * plotHeight;
    const x = left + index * slot + (slot - barWidth) / 2;
    const y = top + plotHeight - barHeight;
    const centerX = x + barWidth / 2;
    const tone = value >= 99 ? 'sla-bar-up' : value > 0 ? 'sla-bar-degraded' : 'sla-bar-down';
    const label = `${point.week}: ${formatPercent(point.availability)}`;
    return `<g class="sla-bar-group">
      <title>${escapeHtml(label)}</title>
      <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barWidth.toFixed(1)}" height="${Math.max(0, barHeight).toFixed(1)}" rx="3" class="${tone}" />
      <text x="${centerX.toFixed(1)}" y="${(y - 6).toFixed(1)}" text-anchor="middle" class="sla-value-text">${escapeHtml(formatPercent(point.availability))}</text>
      <text x="${centerX.toFixed(1)}" y="${(top + plotHeight + 16).toFixed(1)}" text-anchor="middle" class="sla-axis-text sla-week-text">${escapeHtml(point.week)}</text>
    </g>`;
  }).join('');

  return `<svg viewBox="0 0 ${width} ${height}" width="100%" role="img" aria-label="Disponibilidade semanal de ${escapeAttr(route)}" preserveAspectRatio="xMidYMid meet" class="sla-chart">
    <title>Disponibilidade semanal de ${escapeHtml(route)}</title>
    <line x1="${left}" y1="${top + plotHeight}" x2="${width - right}" y2="${top + plotHeight}" class="sla-axis-line" />
    ${gridLines}
    ${bars}
  </svg>`;
}

export function renderResponseTimeChart(report: SlaReport, route: string): string {
  const points = sortedPoints(
    report.responseTime.filter((point: SlaResponseTimePoint) => point.route === route),
  );
  if (!points.length) return '';

  const width = 380;
  const height = 190;
  const left = 52;
  const right = 18;
  const top = 30;
  const bottom = 42;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const maxDuration = Math.max(1, ...points.map((point) => point.averageDurationMs));
  const stepX = points.length > 1 ? plotWidth / (points.length - 1) : 0;
  const coordinates = points.map((point, index) => {
    const x = points.length > 1 ? left + index * stepX : left + plotWidth / 2;
    const ratio = Math.max(0, point.averageDurationMs) / maxDuration;
    const y = top + plotHeight - ratio * plotHeight;
    return { point, x, y };
  });

  const gridLines = [0, 0.5, 1].map((ratio) => {
    const y = top + plotHeight - ratio * plotHeight;
    return `<line x1="${left}" y1="${y.toFixed(1)}" x2="${width - right}" y2="${y.toFixed(1)}" class="sla-grid-line" />`
      + `<text x="${left - 8}" y="${(y + 3).toFixed(1)}" text-anchor="end" class="sla-axis-text">${escapeHtml(formatDuration(maxDuration * ratio))}</text>`;
  }).join('');

  const polyline = coordinates
    .map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`)
    .join(' ');
  const dots = coordinates.map(({ point, x, y }) => {
    const label = `${point.week}: ${formatDuration(point.averageDurationMs)}`;
    return `<g class="sla-point-group">
      <title>${escapeHtml(label)}</title>
      <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4" class="sla-point" />
      <text x="${x.toFixed(1)}" y="${(y - 9).toFixed(1)}" text-anchor="middle" class="sla-value-text">${escapeHtml(formatDuration(point.averageDurationMs))}</text>
      <text x="${x.toFixed(1)}" y="${(top + plotHeight + 16).toFixed(1)}" text-anchor="middle" class="sla-axis-text sla-week-text">${escapeHtml(point.week)}</text>
    </g>`;
  }).join('');

  return `<svg viewBox="0 0 ${width} ${height}" width="100%" role="img" aria-label="Tempo de resposta semanal de ${escapeAttr(route)}" preserveAspectRatio="xMidYMid meet" class="sla-chart">
    <title>Tempo de resposta semanal de ${escapeHtml(route)}</title>
    <line x1="${left}" y1="${top + plotHeight}" x2="${width - right}" y2="${top + plotHeight}" class="sla-axis-line" />
    ${gridLines}
    ${points.length > 1 ? `<polyline points="${polyline}" class="sla-line" fill="none" />` : ''}
    ${dots}
  </svg>`;
}

function emptySlaPanel(message: string): string {
  return `<section class="panel sla-panel" aria-labelledby="sla-title">
    <div class="panel-heading"><div><p class="eyebrow">HISTÓRICO TEMPORAL</p><h3 id="sla-title">SLA</h3></div><span class="panel-stamp">SEM DADOS</span></div>
    <div class="empty-state compact-empty"><strong>Nenhum dado de SLA disponível</strong><span>${escapeHtml(message)}</span></div>
  </section>`;
}

export interface RenderSlaOptions {
  error?: string | null;
}

export function renderSlaSection(report: SlaReport | null, options: RenderSlaOptions = {}): string {
  if (!report) {
    return emptySlaPanel(options.error || 'Publique out/sla.json no monitoramento para calcular disponibilidade e tempo de resposta por rota.');
  }
  if (!report.routes.length) {
    return emptySlaPanel('O histórico ainda não tem execuções classificáveis. Execuções unknown não contam como sucesso no SLA.');
  }

  const routePanels = report.routes.map((route) => {
    const availability = renderAvailabilityChart(report, route);
    const responseTime = renderResponseTimeChart(report, route);
    const hasAvailability = Boolean(availability);
    const hasResponseTime = Boolean(responseTime);
    if (!hasAvailability && !hasResponseTime) return '';
    return `<article class="panel sla-route-panel" data-route="${escapeAttr(route)}">
      <div class="sla-route-heading">
        <div><p class="eyebrow">ROTA MONITORADA</p><h4>${escapeHtml(route)}</h4></div>
        <span class="panel-stamp">${hasAvailability ? 'DISPONIBILIDADE' : ''}${hasAvailability && hasResponseTime ? ' · ' : ''}${hasResponseTime ? 'TEMPO DE RESPOSTA' : ''}</span>
      </div>
      <div class="sla-charts-grid">
        <div class="sla-chart-card">
          <p class="eyebrow">DISPONIBILIDADE SEMANAL</p>
          <h5>Percentual de up por semana</h5>
          ${availability || '<p class="sla-chart-empty">Sem disponibilidade calculada para esta rota.</p>'}
        </div>
        <div class="sla-chart-card">
          <p class="eyebrow">TEMPO DE RESPOSTA</p>
          <h5>Média semanal de duração</h5>
          ${responseTime || '<p class="sla-chart-empty">Sem tempo de resposta calculado para esta rota.</p>'}
        </div>
      </div>
    </article>`;
  }).filter(Boolean).join('');

  const subtitle = `Calculado a partir do histórico JSON versionado · gerado em ${escapeHtml(formatGeneratedAt(report.generatedAt))} · execuções unknown não contam como sucesso.`;

  return `<section class="sla-panel" aria-labelledby="sla-title">
    <div class="panel sla-summary-panel">
      <div class="panel-heading"><div><p class="eyebrow">HISTÓRICO TEMPORAL</p><h3 id="sla-title">SLA</h3></div><span class="panel-stamp">${report.routes.length} ROTA(S)</span></div>
      <p class="panel-subtitle">${subtitle}</p>
    </div>
    <div class="sla-route-list">${routePanels || '<div class="empty-state compact-empty"><strong>Nenhum ponto de SLA para as rotas listadas</strong><span>As listas de disponibilidade e tempo de resposta estão vazias.</span></div>'}</div>
  </section>`;
}

export { shortWeek };
