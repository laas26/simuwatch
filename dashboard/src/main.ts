import { CATALOG, CATEGORIES, COVERAGE_LEVELS, getDemoRows } from './data.js';
import type { CatalogGame } from './data.js';
import {
  adaptMonitorResult,
  isMonitorStale,
  MONITOR_SCHEMA_VERSION,
  validateMonitorIndex,
  validateMonitorPayload,
} from './monitor-adapter.js';
import type {
  AdaptedMonitor,
  CanvasInfo,
  IframeInfo,
  MonitorEntry,
  MonitorIndex,
  MonitorSimulator,
  StaleInfo,
} from './monitor-adapter.js';
import { normalizeText, parsePlaywrightReport } from './parser.js';
import type { ParsedReport, ReportAttachment, ReportCase } from './parser.js';
import { RUNBOOKS } from './runbooks.js';
import { adaptSlaPayload, validateSlaPayload } from './sla.js';
import type { SlaReport } from './sla.js';
import { renderSlaSection } from './charts.js';
import {
  buildAllowlistConfig,
  CONFIG_CRITICALITIES,
  CONFIG_KEY_RE,
  configRouteId,
  createOnboardingFlow,
  parseConfigUrl,
} from './onboarding.js';
import type { ConfigDraft, ConfigTarget, ConfigUrlResult } from './onboarding.js';

function requireElement<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) {
    throw new Error(`Painel: elemento de interface não encontrado no documento: ${selector}`);
  }
  return element;
}

const app = requireElement<HTMLElement>('#app');
const fileInput = requireElement<HTMLInputElement>('#report-file');
const toast = requireElement<HTMLElement>('#toast');
const navButtons = [...document.querySelectorAll<HTMLButtonElement>('.nav-link[data-view]')];

const MONITOR_DATA_BASE = './monitor-data/';
const LIVE_REPORT_PATH = './public/data/live-report.json';
const DEMO_SCENARIOS_PATH = './public/data/demo-scenarios.json';
const MAX_MONITOR_BYTES = 5 * 1024 * 1024;

type SourceKind = 'demo' | 'imported' | 'monitor';
type ViewName = 'overview' | 'inventory' | 'sla' | 'runbooks' | 'guide';
type MonitorState = 'idle' | 'loading' | 'ready' | 'missing' | 'invalid' | 'error';
type MonitorView = 'automatic' | 'mock' | 'imported';

interface DashboardRow extends Omit<CatalogGame, 'route' | 'frameTitle' | 'criticality'> {
  status: string;
  coverage: string;
  cases: ReportCase[];
  evidence: ReportAttachment[];
  route: string | null;
  frameTitle: string | null;
  duration: number;
  lastRun: string;
  error: string | null;
  httpStatus: number | null;
  iframe: IframeInfo | null;
  canvas: CanvasInfo | null;
  interaction: MonitorSimulator['interaction'];
  tested: boolean;
  criticality: string | null;
}

interface AppState {
  view: ViewName;
  source: SourceKind;
  imported: ParsedReport | AdaptedMonitor | null;
  query: string;
  category: string;
  status: string;
  coverage: string;
  selectedId: string | null;
  preview: boolean;
  runbookId: string;
  monitor: AdaptedMonitor | null;
  demoScenarios: AdaptedMonitor | null;
  monitorView: MonitorView;
  monitorOrigin: 'packaged' | 'published' | null;
  monitorIndex: MonitorIndex | null;
  monitorState: MonitorState;
  monitorError: string | null;
  monitorStale: StaleInfo | null;
  monitorLoadedAt: string | null;
  // SLA semanal derivado do histórico versionado (fase 2).
  sla: SlaReport | null;
  slaError: string | null;
  // Vista de impressão dedicada (1.1.0): preview do relatório em vez do painel.
  printPreview: boolean;
  // Tour guiado (1.1.0): passo atual do spotlight; null = tour inativo.
  tourStep: number | null;
}

const state: AppState = {
  view: 'overview',
  source: 'demo',
  imported: null,
  query: '',
  category: 'all',
  status: 'all',
  coverage: 'all',
  selectedId: null,
  preview: false,
  runbookId: RUNBOOKS[0].id,
  monitor: null,
  demoScenarios: null,
  monitorView: 'automatic',
  monitorOrigin: null,
  monitorIndex: null,
  monitorState: 'idle',
  monitorError: null,
  monitorStale: null,
  monitorLoadedAt: null,
  sla: null,
  slaError: null,
  printPreview: false,
  tourStep: null,
};

interface StatusDetail {
  label: string;
  short: string;
  tone: string;
}

const STATUS: Record<string, StatusDetail> = {
  passed: { label: 'Aprovado', short: 'Aprovado', tone: 'success' },
  failed: { label: 'Falhou', short: 'Falha', tone: 'danger' },
  unstable: { label: 'Instável', short: 'Instável', tone: 'warning' },
  skipped: { label: 'Não executado', short: 'Não executado', tone: 'muted' },
  'not-run': { label: 'Sem caso neste arquivo', short: 'Sem caso', tone: 'muted' },
  up: { label: 'No ar', short: 'No ar', tone: 'success' },
  degraded: { label: 'Degradado', short: 'Degradado', tone: 'warning' },
  down: { label: 'Fora do ar', short: 'Fora do ar', tone: 'danger' },
  unknown: { label: 'Não testado', short: 'Não testado', tone: 'muted' },
};

const TITLES: Record<ViewName, [string, string]> = {
  overview: ['Visão geral', 'Saúde do catálogo público'],
  inventory: ['Inventário', 'Simuladores monitorados'],
  sla: ['SLA', 'Disponibilidade e tempo de resposta por rota'],
  runbooks: ['Operação', 'Runbooks de triagem'],
  guide: ['Guia', 'Como usar o SimuWatch'],
};

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[character] as string));
}

function errorText(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error && typeof (error as any).message === 'string') return (error as any).message;
  return error ? JSON.stringify(error) : '';
}

function getRows(): DashboardRow[] {
  if (state.source === 'demo' || !state.imported) return getDemoRows() as unknown as DashboardRow[];
  const isMonitor = state.source === 'monitor';
  const imported = state.imported;
  return CATALOG.map((game) => {
    const result = imported.bySimulator.get(game.id);
    return {
      ...game,
      status: result?.status ?? (isMonitor ? 'unknown' : 'not-run'),
      coverage: result?.coverage ?? 'Não declarada',
      cases: result?.cases ?? [],
      evidence: result?.evidence ?? [],
      route: result?.route ?? game.route ?? null,
      frameTitle: result?.frameTitle ?? game.frameTitle ?? null,
      duration: result?.duration ?? 0,
      lastRun: result?.lastRun ?? (isMonitor ? 'Sem monitoramento' : 'Sem caso associado neste arquivo'),
      error: result?.error ?? null,
      httpStatus: result?.httpStatus ?? null,
      iframe: result?.iframe ?? null,
      canvas: result?.canvas ?? null,
      interaction: result?.interaction ?? null,
      tested: result?.tested ?? false,
      criticality: result?.criticality ?? null,
    };
  });
}

function activeMonitor(): AdaptedMonitor | null {
  if (state.source === 'monitor' && state.imported && 'kind' in state.imported && state.imported.kind === 'monitor') {
    return state.imported;
  }
  return state.monitor;
}

interface Metrics {
  passed: number;
  failed: number;
  unstable: number;
  skipped: number;
  observed: number;
}

function metrics(rows: DashboardRow[] = getRows()): Metrics {
  const isUp = (status: string) => status === 'passed' || status === 'up';
  const isDown = (status: string) => status === 'failed' || status === 'down';
  const isDegraded = (status: string) => status === 'unstable' || status === 'degraded';
  return {
    passed: rows.filter((row) => isUp(row.status)).length,
    failed: rows.filter((row) => isDown(row.status)).length,
    unstable: rows.filter((row) => isDegraded(row.status)).length,
    skipped: rows.filter((row) => ['skipped', 'not-run', 'unknown'].includes(row.status)).length,
    observed: rows.filter((row) => isUp(row.status) || isDown(row.status) || isDegraded(row.status)).length,
  };
}

function monitorMetrics(monitor: AdaptedMonitor | null): Metrics {
  if (!monitor) return metrics();
  const { up, degraded, down, unknown } = monitor.summary;
  return {
    passed: up,
    failed: down,
    unstable: degraded,
    skipped: unknown,
    observed: up + degraded + down,
  };
}

function statusPill(status: string): string {
  const details = STATUS[status] ?? STATUS['not-run'];
  return `<span class="status-pill status-${details.tone}"><span class="status-mark" aria-hidden="true"></span>${details.label}</span>`;
}

function statusLabel(status: string): string {
  return (STATUS[status] ?? STATUS['not-run']).short;
}

const CRITICALITY: Record<string, { label: string; short: string }> = {
  alta: { label: 'CRITICIDADE ALTA', short: 'criticidade alta' },
  media: { label: 'CRITICIDADE MÉDIA', short: 'criticidade média' },
  baixa: { label: 'CRITICIDADE BAIXA', short: 'criticidade baixa' },
};

// A criticidade vem da allowlist do monitor. Sem valor declarado o chip nao
// e renderizado: o painel nao infere prioridade a partir de outros campos.
function criticalityChip(value: string | null | undefined): string {
  const detail = value ? CRITICALITY[value] : undefined;
  if (!detail || !value) return '';
  return `<span class="criticality-chip criticality-${escapeHtml(value)}">${detail.label}</span>`;
}

function criticalityShort(value: string | null | undefined): string {
  const detail = value ? CRITICALITY[value] : undefined;
  return detail ? `${detail.short} · ` : '';
}

function durationLabel(milliseconds: number): string {
  const value = Number(milliseconds) || 0;
  if (!value) return '—';
  return value >= 1000 ? `${(value / 1000).toFixed(1).replace('.', ',')} s` : `${Math.round(value)} ms`;
}

function dateLabel(value: string | null | undefined): string {
  if (!value || value === 'Amostra demonstrativa' || value === 'Importado nesta sessão') return value || '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

// Selo de frescor: mostra quando o painel buscou os dados publicados, que
// acompanha a verificacao automatica configurada em MONITOR_REFRESH_MS.
function freshnessAge(): string {
  if (state.source !== 'monitor' || state.monitorState !== 'ready' || !state.monitorLoadedAt) return '';
  const loadedAt = Date.parse(state.monitorLoadedAt);
  if (Number.isNaN(loadedAt)) return '';
  const minutes = Math.floor((Date.now() - loadedAt) / 60_000);
  if (minutes < 1) return 'agora';
  return `há ${minutes} min`;
}

function approvedGameUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase();
    const approved = url.protocol === 'https:' && !url.username && !url.password && (
      host === 'laas26.github.io' || host.endsWith('.laas26.github.io')
    );
    return approved ? url.href : null;
  } catch {
    return null;
  }
}

// Rota publica do simulador no GitHub Pages. So caminhos relativos do proprio
// painel sao aceitos, de modo que o link aberto em nova aba nunca saia da
// origem publicada (https://laas26.github.io/simuwatch/).
function simulatorPlayUrl(id: string): string | null {
  const route = CATALOG.find((game) => game.id === id)?.route ?? null;
  return route && ((route.startsWith('/') && !route.startsWith('//')) || route.startsWith('https://')) ? route : null;
}

// Link discreto "Abrir simulador" usado nos cartoes da visao geral e na ficha
// de cada simulador, para que o visitante jogue os dois direto pelo painel.
function simulatorOpenLink(id: string, className: string, name?: string): string {
  const href = simulatorPlayUrl(id);
  if (!href) return '';
  const label = name ? ` aria-label="Abrir ${escapeHtml(name)} em nova aba"` : '';
  return `<a class="${className}" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer"${label}>Abrir simulador <span aria-hidden="true">↗</span></a>`;
}

function safeHttpsUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function monitorNotice(): string {
  if (state.monitorState === 'loading') {
    return '<p class="monitor-inline-note">Verificando dados automáticos publicados em <code>./monitor-data/</code>…</p>';
  }
  if (state.monitorState === 'missing') {
    return `<p class="monitor-inline-note monitor-inline-warn"><b>Sem dados automáticos publicados.</b> ${escapeHtml(state.monitorError || 'O painel segue em modo demonstrativo.')}</p>`;
  }
  if (state.monitorState === 'invalid' || state.monitorState === 'error') {
    return `<p class="monitor-inline-note monitor-inline-warn"><b>Dados automáticos indisponíveis.</b> ${escapeHtml(state.monitorError || 'O painel segue em modo demonstrativo.')}</p>`;
  }
  return '';
}

function monitorSourceBanner(monitor: AdaptedMonitor): string {
  const stale = monitor === state.monitor && Boolean(state.monitorStale?.stale);
  const mode = monitor.target.kind === 'mock' ? 'MOCK LOCAL' : 'LIVE';
  const selectedMockScenarios = state.monitorView === 'mock' && monitor === state.demoScenarios;
  const heading = selectedMockScenarios
    ? 'CENÁRIOS MOCK'
    : stale
      ? monitor.target.kind === 'live' ? 'EXECUÇÃO REAL DESATUALIZADA' : 'DADOS AUTOMÁTICOS DESATUALIZADOS'
      : monitor.target.kind === 'live' ? 'EXECUÇÃO REAL MAIS RECENTE' : 'DADOS AUTOMÁTICOS';
  const counts = monitor.summary;
  const ageHours = Math.max(0, Math.round(monitor === state.monitor ? state.monitorStale?.ageHours ?? 0 : 0));
  const freshness = freshnessAge();
  return `<section class="source-banner ${stale ? 'source-stale' : 'source-monitor'}" aria-label="${monitor.target.kind === 'mock' ? 'Cenários demonstrativos mock' : 'Última execução real do monitoramento'}">
    <span class="source-icon" aria-hidden="true">${monitor.target.kind === 'mock' ? 'D' : 'L'}</span>
    <div>
      <strong>${heading}</strong>
      <p>Última execução ${escapeHtml(dateLabel(monitor.generatedAt))} · ${mode} · run <b>${escapeHtml(monitor.run.id)}</b> / tentativa ${escapeHtml(monitor.run.attempt)} · commit <b>${escapeHtml(String(monitor.run.commit).slice(0, 9))}</b>.</p>
      <p>${counts.up} no ar · ${counts.degraded} degradado(s) · ${counts.down} fora do ar · ${counts.unknown} não testado(s).</p>
      ${selectedMockScenarios ? '<p class="monitor-refresh-note">Capturas sintéticas dos cenários de teste. As imagens dos jogos ficam na execução real.</p>' : ''}
      ${freshness ? `<p class="monitor-refresh-note">Dados carregados ${escapeHtml(freshness)} · verificação automática a cada 5 min.</p>` : ''}
      ${stale ? `<p class="monitor-alert">A última execução tem cerca de ${ageHours} h. Isso excede a janela esperada de 12 h; confira a atualização antes de tratar o estado como atual.</p>` : ''}
    </div>
    <span class="source-banner-side">${stale ? monitor.target.kind === 'live' ? 'VERIFICAR ATUALIZAÇÃO' : 'VERIFICAR WORKFLOW' : selectedMockScenarios ? 'MODO DEMONSTRATIVO' : monitor.target.kind === 'mock' ? 'ORIGEM: MONITOR' : 'DADOS REAIS'}</span>
  </section>`;
}

function importedMonitorBanner(monitor: AdaptedMonitor): string {
  const counts = monitor.summary;
  return `<section class="source-banner source-monitor" aria-label="Aviso sobre resultado normalizado importado">
    <span class="source-icon" aria-hidden="true">M</span>
    <div><strong>RESULTADO NORMALIZADO IMPORTADO</strong><p>${escapeHtml(monitor.metadata.fileName)} · ${escapeHtml(dateLabel(monitor.generatedAt))}. O JSON e as capturas foram lidos localmente nesta sessão.</p>
      <p>${counts.up} no ar · ${counts.degraded} degradado(s) · ${counts.down} fora do ar · ${counts.unknown} não testado(s).</p></div>
    <span class="source-banner-side">SOMENTE NESTA SESSÃO</span>
  </section>`;
}

function sourceBanner(): string {
  const currentMonitor = activeMonitor();
  if (state.source === 'monitor' && currentMonitor) {
    return state.monitorView === 'imported'
      ? importedMonitorBanner(currentMonitor)
      : monitorSourceBanner(currentMonitor);
  }
  if (state.source === 'demo') {
    return `<section class="source-banner source-demo" aria-label="Aviso sobre dados demonstrativos">
      <span class="source-icon" aria-hidden="true">D</span>
      <div><strong>DADOS DEMONSTRATIVOS</strong><p>Amostra cenográfica para apresentar estados e triagem. Não representa execução, disponibilidade nem incidentes reais do site.</p><p class="monitor-refresh-note">Criticidade ilustrativa: em dados do monitor, a classificação vem da allowlist.</p>${monitorNotice()}</div>
      <span class="source-banner-side">MODO DE APRESENTAÇÃO</span>
    </section>`;
  }
  const name = state.imported?.metadata.fileName || 'relatório Playwright';
  const when = state.imported?.metadata.startedAt ? ` · ${dateLabel(state.imported.metadata.startedAt)}` : '';
  return `<section class="source-banner source-imported" aria-label="Aviso sobre relatório importado">
    <span class="source-icon" aria-hidden="true">I</span>
    <div><strong>RELATÓRIO IMPORTADO LOCALMENTE</strong><p>${escapeHtml(name)}${escapeHtml(when)}. O arquivo foi lido no navegador e não foi enviado a um servidor.</p></div>
    <span class="source-banner-side">SOMENTE NESTA SESSÃO</span>
  </section>`;
}

// Entrada do tour guiado (1.1.0): um único percurso (vistas + fluxos)
// com entrada apenas na vista Guia, onde ele também é apresentado.
const tourButton = '<button class="button button-secondary" type="button" data-action="start-tour">Fazer tour</button>';

function actionButtons(): string {
  const currentMonitor = activeMonitor();
  const viewingLive = state.source === 'monitor' && currentMonitor?.target.kind === 'live' && state.monitorView === 'automatic';
  const viewingMock = state.source === 'monitor' && currentMonitor?.target.kind === 'mock' && state.monitorView === 'mock';
  // Botão de demonstração (1.1.0): só carrega os cenários mock e some
  // quando já se está neles. A amostra cenográfica deixou de ser um modo
  // selecionável — ela permanece apenas como fallback quando não há
  // resultado publicado. O caminho de volta a partir dos cenários mock ou
  // de um arquivo importado é "Execução real" (quando há resultado
  // publicado) ou recarregar a página.
  const demoToggle = viewingMock
    ? ''
    : '<button class="button button-secondary" type="button" data-action="use-mock">Cenários mock</button>';
  const liveToggle = state.monitor && !viewingLive
    ? '<button class="button button-secondary" type="button" data-action="use-live">Execução real</button>'
    : '';
  const reload = viewingLive
    ? '<button class="button button-secondary" type="button" data-action="reload-monitor">Atualizar execução</button>'
    : '';
  // Exportação de PDF (1.1.0): sai pela impressão do próprio navegador,
  // sem backend. Fica só na aba Simuladores, onde está a lista completa
  // que a folha do relatório resume.
  const exportPdf = state.view === 'inventory'
    ? '<button class="button button-secondary" type="button" data-action="export-pdf">Exportar PDF</button>'
    : '';
  // Gerador de allowlist: ação secundária que abre o modal estático do
  // index.html; fica no fim da linha para não deslocar os demais botões.
  const onboarding = '<button class="button button-secondary button-onboarding" type="button" data-action="open-onboarding">Assistente de onboarding</button>';
  const configGenerator = '<button class="button button-secondary button-config" type="button" data-action="open-config">Gerar configuração</button>';
  return `<div class="heading-actions">
    <div class="import-action">
      <button class="button button-primary" type="button" data-action="open-import" aria-describedby="import-formats"><span class="button-icon" aria-hidden="true">＋</span>Importar arquivo</button>
      <span class="import-hint" id="import-formats">Relatório Playwright ou resultado do monitor (.json)</span>
    </div>
    ${demoToggle}${liveToggle}${reload}${exportPdf}${onboarding}${configGenerator}
  </div>`;
}

function pageHeading(): string {
  const [eyebrow, title] = TITLES[state.view];
  const description = state.view === 'overview'
    ? state.source === 'monitor'
      ? activeMonitor()?.target.kind === 'mock'
        ? 'Explore resultados e capturas dos cenários executados localmente; eles não representam disponibilidade real.'
        : 'Acompanhe a última execução real, seus screenshots e a data em que os simuladores foram verificados.'
      : 'Acompanhe sinais públicos e encontre instruções úteis para quem mantém o site.'
    : state.view === 'inventory'
      ? state.source === 'monitor'
        ? 'Inventário do catálogo público; simulador sem monitoramento permanece não testado, nunca aprovado.'
        : 'Inventário do catálogo público; um simulador sem caso importado não é considerado aprovado nem falho.'
      : state.view === 'sla'
        ? 'Disponibilidade semanal e tempo de resposta por rota, calculados do histórico versionado; execuções unknown não contam como sucesso.'
        : state.view === 'guide'
          ? 'Entenda a finalidade do painel, de onde vêm os dados e como interpretar cada estado antes de agir.'
          : 'Procedimentos para investigar falhas sem acesso ao código-fonte do site.';
  const isGuide = state.view === 'guide';
  return `<section class="page-heading">
    <div><p class="eyebrow">${eyebrow} <span class="eyebrow-slash">/</span> SIMUWATCH</p><h1>${title}</h1><p class="page-description">${description}</p></div>
    ${isGuide ? `<div class="heading-actions">${tourButton}</div>` : actionButtons()}
  </section>${isGuide ? '' : sourceBanner()}`;
}

function countByCategory(): { category: string; count: number }[] {
  return CATEGORIES.map((category) => ({
    category,
    count: CATALOG.filter((game) => game.category === category).length,
  }));
}

function coverageRows(rows: DashboardRow[]): string {
  const visibleLevels = COVERAGE_LEVELS.filter((level) => level !== 'Não declarada');
  const observed = rows.filter((row) => !['not-run', 'skipped', 'unknown'].includes(row.status));
  const total = observed.length || 1;
  return visibleLevels.map((level) => {
    const count = observed.filter((row) => row.coverage === level).length;
    return `<div class="coverage-row"><div class="coverage-label"><span>${escapeHtml(level)}</span><strong>${count}</strong></div><div class="coverage-track"><span style="width:${Math.min(100, Math.round((count / total) * 100))}%"></span></div></div>`;
  }).join('');
}

function monitorReportDetails(): string {
  const monitor = activeMonitor();
  if (!monitor) return '';
  const summary = monitor.summary;
  return `<div class="report-meta">
    <span>run <b>${escapeHtml(monitor.run.id)}</b> / tentativa ${escapeHtml(monitor.run.attempt)}</span>
    <span>modo: <b>${monitor.target.kind === 'mock' ? 'mock local' : 'live'}</b></span>
    <span>commit: <b>${escapeHtml(String(monitor.run.commit).slice(0, 9))}</b></span>
    <span>${summary.up} no ar · ${summary.degraded} degradado(s) · ${summary.down} fora do ar · ${summary.unknown} não testado(s)</span>
  </div>`;
}

function monitorHistoryMarkup(): string {
  if (state.monitorOrigin === 'packaged' || state.monitorView !== 'automatic') return '';
  const index = state.monitorIndex;
  if (!index) {
    return `<section class="panel monitor-history-panel"><div class="panel-heading"><div><p class="eyebrow">HISTÓRICO</p><h3>Histórico automático</h3></div><span class="panel-stamp">INDISPONÍVEL</span></div><div class="empty-state compact-empty"><strong>Índice histórico não publicado</strong><span>O último resultado foi carregado, mas <code>index.json</code> não está disponível ou é inválido.</span></div></section>`;
  }
  const runs = Array.isArray(index.runs) ? index.runs.slice(0, 8) : [];
  const stale = Boolean(state.monitorStale?.stale);
  return `<section class="panel monitor-history-panel">
    <div class="panel-heading"><div><p class="eyebrow">HISTÓRICO</p><h3>Execuções publicadas</h3></div><span class="panel-stamp">${index.runs.length} REGISTRO(S)</span></div>
    <p class="panel-subtitle">Retenção: ${escapeHtml(index.retention.days)} dias · até ${escapeHtml(index.retention.maxRuns)} execuções. Índice gerado em ${escapeHtml(dateLabel(index.generatedAt))}.</p>
    ${stale ? '<div class="monitor-alert monitor-alert-block">O resultado mais recente está fora da janela de 12 h. O histórico abaixo pode não refletir o estado atual.</div>' : ''}
    <div class="history-list">
      ${runs.length ? runs.map((run) => `<div class="history-row">
        <div class="history-when"><strong>${escapeHtml(dateLabel(run.generatedAt))}</strong><small>run ${escapeHtml(run.runId)} / tentativa ${escapeHtml(run.attempt)} · ${run.target.kind === 'mock' ? 'mock' : 'live'}</small></div>
        <span class="history-counts">${run.summary.up} no ar · ${run.summary.down} fora · ${run.summary.unknown} sem teste</span>
        ${statusPill(run.overallStatus)}
        <a class="history-link" href="${escapeHtml(`./monitor-data/${run.path}`)}" target="_blank" rel="noopener noreferrer">Abrir JSON <span aria-hidden="true">↗</span></a>
      </div>`).join('') : '<div class="empty-state compact-empty"><strong>Nenhuma execução no índice</strong><span>O workflow ainda não publicou um resultado válido.</span></div>'}
    </div>
  </section>`;
}

// Caminho de evidência aceito pelo painel: só PNGs da pasta pública ou do
// out/ do coletor, sempre em referência relativa válida no Pages. Usado
// pela galeria de execução e pela vista de impressão (1.1.0).
function evidenceUrl(rawPath: string | undefined): string | null {
  if (!rawPath) return null;
  if (/^\.\/public\/evidences\/[A-Za-z0-9._-]+\.png$/.test(rawPath)) return rawPath;
  if (/^monitoracao\/out\/evidences\/[A-Za-z0-9._-]+\.png$/.test(rawPath)) return `../${rawPath}`;
  return null;
}

function monitorExecutionGallery(): string {
  const monitor = activeMonitor();
  if (state.source !== 'monitor' || !monitor) return '';
  const entries = monitor.monitors;
  if (!entries.length) return '';
  const isMock = monitor.target.kind === 'mock';
  return `<section class="panel execution-gallery" aria-label="${isMock ? 'Resultados dos cenários mock' : 'Execução real mais recente'}">
    <div class="panel-heading"><div><p class="eyebrow">${isMock ? 'DEMONSTRAÇÃO' : 'EVIDÊNCIAS REAIS'}</p><h3>${isMock ? 'Cenários mock' : 'Última execução real'}</h3></div><span class="panel-stamp">${entries.length} SIMULADOR(ES)</span></div>
    <p class="panel-subtitle">${isMock ? 'Estados e capturas produzidos nos cenários locais de demonstração.' : `Executado em ${escapeHtml(dateLabel(monitor.generatedAt))}. As imagens abaixo pertencem a esta execução.`}</p>
    <div class="execution-grid">${entries.map((entry) => {
      const screenshot = evidenceUrl(entry.evidence?.screenshotPath);
      const interaction = entry.interaction
        ? `Interação ${entry.interaction.executed ? 'executada' : 'não executada'} · resposta ${entry.interaction.responded === null ? 'desconhecida' : entry.interaction.responded ? 'detectada' : 'não detectada'}`
        : 'Interação não configurada';
      return `<article class="execution-card"><div class="execution-card-heading"><div><strong>${escapeHtml(entry.name)}</strong><small>${escapeHtml(dateLabel(entry.finishedAt))} · HTTP ${entry.httpStatus ?? '—'}</small></div><div class="execution-card-status">${statusPill(entry.status)}${criticalityChip(entry.criticality)}</div></div>
        ${screenshot ? `<a class="execution-image-link" href="${escapeHtml(screenshot)}" target="_blank" rel="noopener noreferrer"><img src="${escapeHtml(screenshot)}" alt="Screenshot de ${escapeHtml(entry.name)}" loading="lazy"><span>Abrir screenshot ↗</span></a>` : '<div class="execution-image-missing">Screenshot não disponível nesta execução.</div>'}
        <p class="execution-card-meta">${escapeHtml(interaction)}</p>
        ${simulatorOpenLink(entry.id, 'execution-card-open', entry.name)}</article>`;
    }).join('')}</div>
  </section>`;
}

function renderOverview(): string {
  const isMonitor = state.source === 'monitor';
  const rows = getRows();
  const selectedMonitor = activeMonitor();
  const stats = isMonitor ? monitorMetrics(selectedMonitor) : metrics(rows);
  const issueRows = rows.filter((row) => ['failed', 'unstable', 'down', 'degraded'].includes(row.status)).slice(0, 4);
  const monitorIssues = (selectedMonitor?.monitors ?? []).filter((monitor) => ['down', 'degraded'].includes(monitor.status)).slice(0, 4);
  const issueCount = isMonitor ? monitorIssues.length : issueRows.length;
  const categories = countByCategory();
  const fileCases = state.imported?.cases ?? [];
  const topCases = fileCases.slice(0, 4);
  const resultTotal = isMonitor ? selectedMonitor?.summary.total ?? 0 : CATALOG.length;
  const percentage = resultTotal ? Math.round((stats.observed / resultTotal) * 100) : 0;
  const actualCases = state.imported ? fileCases.length : CATALOG.length;
  const reportDetails = isMonitor
    ? monitorReportDetails()
    : state.imported
      ? `<div class="report-meta"><span>${actualCases} caso(s) no arquivo</span>${state.imported.metadata.branch ? `<span>branch: <b>${escapeHtml(state.imported.metadata.branch)}</b></span>` : ''}${state.imported.metadata.commit ? `<span>commit: <b>${escapeHtml(state.imported.metadata.commit.slice(0, 9))}</b></span>` : ''}</div>`
      : `<div class="report-meta"><span>${CATALOG.length} estados de exemplo</span><span>sem execução real</span></div>`;
  const artifacts = state.imported?.artifacts ?? [];
  const runUrl = safeHttpsUrl(state.imported?.metadata.runUrl);
  const artifactEntries = [
    ...(runUrl ? [{ name: 'Execução do workflow', url: runUrl, path: '' }] : []),
    ...artifacts,
  ];
  const artifactLinks = artifactEntries.length ? `<div class="artifact-list">${artifactEntries.map((artifact) => {
    const link = safeHttpsUrl(artifact.url);
    return link
      ? `<a href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer">${escapeHtml(artifact.name)} <span aria-hidden="true">↗</span></a>`
      : `<span class="artifact-path">${escapeHtml(artifact.name)}${artifact.path ? ` · ${escapeHtml(artifact.path)}` : ' · sem URL no JSON'}</span>`;
  }).join('')}</div>` : '';

  return `<section class="hero-panel">
      <div class="hero-copy">
        <p class="hero-kicker"><span class="hero-kicker-line"></span> MONITORAMENTO DE CAIXA-PRETA</p>
        <h2>Veja o sinal.<br /><em>Encontre o próximo passo.</em></h2>
        <p>Uma visão pós-publicação do catálogo e dos simuladores. Evidências e runbooks ajudam o responsável a investigar, sem depender do código-fonte do simulador.</p>
        <div class="hero-actions">${isMonitor ? `<button class="button button-light" type="button" data-action="${state.monitorView === 'mock' ? 'use-live' : 'reload-monitor'}">${state.monitorView === 'mock' ? 'Ver execução real' : 'Atualizar execução'} <span aria-hidden="true">↗</span></button><button class="text-button" type="button" data-view="inventory">Explorar inventário <span aria-hidden="true">→</span></button>` : '<button class="button button-light" type="button" data-view="inventory">Explorar inventário <span aria-hidden="true">→</span></button>'}</div>
      </div>
      <div class="hero-visual" aria-label="Inventário de ${CATALOG.length} simuladores em ${CATEGORIES.length} categorias">
        <div class="hero-orbit orbit-one"></div><div class="hero-orbit orbit-two"></div>
        <div class="hero-center"><span class="hero-center-label">CATÁLOGO</span><strong>${CATALOG.length}</strong><span>simuladores</span></div>
        <span class="orbit-tag tag-one">${CATEGORIES.length} categorias</span><span class="orbit-tag tag-two">público</span><span class="orbit-tag tag-three">sem código</span>
      </div>
      <div class="hero-bottom"><span><i class="tiny-square"></i> OBSERVAÇÃO PÚBLICA</span><span>Sem acesso ao repositório de publicação</span></div>
    </section>

    ${isMonitor ? monitorExecutionGallery() : ''}

    <section class="metric-grid" aria-label="Indicadores do painel">
      <article class="metric-card metric-primary"><div class="metric-top"><span>Inventário público</span><span class="metric-symbol">01</span></div><div class="metric-value">${CATALOG.length}<span class="metric-unit"> simuladores</span></div><p>Listados no catálogo · ${CATEGORIES.length} categorias</p><div class="metric-foot"><span class="metric-dot dot-green"></span><span>Fonte pública inventariada</span></div></article>
      <article class="metric-card"><div class="metric-top"><span>Com resultado</span><span class="metric-symbol">02</span></div><div class="metric-value">${stats.observed}<span class="metric-unit"> / ${resultTotal}</span></div><p>Simuladores com status classificável</p><div class="metric-foot"><span class="metric-bar"><i style="width:${percentage}%"></i></span><span>${percentage}% ${isMonitor ? 'desta execução' : state.source === 'demo' ? 'na amostra' : 'do inventário'}</span></div></article>
      <article class="metric-card"><div class="metric-top"><span>Falhas</span><span class="metric-symbol metric-symbol-red">03</span></div><div class="metric-value">${stats.failed}<span class="metric-unit"> simuladores</span></div><p>${isMonitor ? 'Fora do ar no último resultado' : 'Falha final no dado exibido'}</p><div class="metric-foot"><span class="metric-dot dot-red"></span><span>${isMonitor ? 'Monitor automático' : state.source === 'demo' ? 'Exemplo, não incidente real' : 'No arquivo importado'}</span></div></article>
      <article class="metric-card"><div class="metric-top"><span>Instabilidade</span><span class="metric-symbol metric-symbol-amber">04</span></div><div class="metric-value">${stats.unstable}<span class="metric-unit"> simuladores</span></div><p>${isMonitor ? 'Degradado no último resultado' : 'Falhou em tentativa anterior e passou'}</p><div class="metric-foot"><span class="metric-dot dot-amber"></span><span>${isMonitor ? 'Monitor automático' : state.source === 'demo' ? 'Exemplo de retry' : 'Importado do último resultado'}</span></div></article>
    </section>

    <section class="dashboard-grid">
      <article class="panel panel-categories">
        <div class="panel-heading"><div><p class="eyebrow">INVENTÁRIO</p><h3>Distribuição do catálogo</h3></div><span class="panel-stamp">${CATALOG.length} ITENS</span></div>
        <p class="panel-subtitle">Contagem por categoria conforme a listagem pública; isto não é cobertura de teste.</p>
        <div class="category-list">${categories.map(({ category, count }, index) => `<div class="category-row"><span class="category-index">0${index + 1}</span><span class="category-name">${escapeHtml(category)}</span><div class="category-track"><i style="width:${Math.round((count / Math.max(1, CATALOG.length)) * 100)}%"></i></div><strong>${count.toString().padStart(2, '0')}</strong></div>`).join('')}</div>
        <button class="panel-link" type="button" data-view="inventory">Abrir inventário completo <span aria-hidden="true">→</span></button>
      </article>

      <article class="panel panel-coverage">
        <div class="panel-heading"><div><p class="eyebrow">NÍVEL DE VERIFICAÇÃO</p><h3>${state.source === 'demo' ? 'Cobertura de exemplo' : isMonitor ? 'Cobertura automática' : 'Cobertura declarada'}</h3></div><span class="coverage-mark" aria-hidden="true">◎</span></div>
        <p class="panel-subtitle">${state.source === 'demo' ? 'Níveis ilustrativos. Não comprovam execução real.' : isMonitor ? 'Nível declarado pelo monitor; presença de iframe e canvas não comprova a regra do jogo.' : 'O JSON nativo pode não declarar o nível; o painel não infere mecânicas.'}</p>
        <div class="coverage-list">${coverageRows(rows)}</div>
        <div class="coverage-note"><span class="note-line"></span><span>${state.source === 'demo' ? 'Amostra estática · importação substitui estes estados' : isMonitor ? 'Nível ausente permanece como “Não declarada”' : 'Nível ausente permanece como “Não declarada”'}</span></div>
      </article>

      <article class="panel panel-attention">
        <div class="panel-heading"><div><p class="eyebrow">TRIAGEM</p><h3>Itens que pedem atenção</h3></div><span class="attention-count">${issueCount.toString().padStart(2, '0')}</span></div>
        <p class="panel-subtitle">${state.source === 'demo' ? 'Falhas e retries cenográficos para demonstrar o fluxo.' : isMonitor ? selectedMonitor?.target.kind === 'mock' ? 'Falhas observadas nos cenários mock locais.' : 'Estados down e degraded do último resultado real.' : 'Falhas finais e resultados instáveis associados a simuladores.'}</p>
        ${isMonitor
          ? monitorIssues.length
            ? `<div class="issue-list">${monitorIssues.map((entry, index) => `<div class="issue-row"><span class="issue-index">${(index + 1).toString().padStart(2, '0')}</span><span class="issue-copy"><strong>${escapeHtml(entry.name)}</strong><small>${escapeHtml(criticalityShort(entry.criticality))}${escapeHtml(entry.coverage)} · ${escapeHtml(entry.route)}</small></span>${statusPill(entry.status)}</div>`).join('')}</div>`
            : '<div class="empty-state compact-empty"><strong>Nenhuma falha nem instabilidade</strong><span>O resultado exibido não registrou estados down ou degraded.</span></div>'
          : issueRows.length
            ? `<div class="issue-list">${issueRows.map((row, index) => `<button type="button" class="issue-row" data-action="detail" data-id="${escapeHtml(row.id)}"><span class="issue-index">${(index + 1).toString().padStart(2, '0')}</span><span class="issue-copy"><strong>${escapeHtml(row.name)}</strong><small>${escapeHtml(criticalityShort(row.criticality))}${escapeHtml(row.category)} · ${escapeHtml(row.coverage)}</small></span>${statusPill(row.status)}<span class="issue-arrow" aria-hidden="true">↗</span></button>`).join('')}</div>`
            : '<div class="empty-state compact-empty"><strong>Nenhuma falha nem instabilidade</strong><span>Consulte os casos e o escopo do arquivo importado.</span></div>'}
        <button class="panel-link" type="button" data-view="inventory">Investigar simuladores <span aria-hidden="true">→</span></button>
      </article>

      <article class="panel panel-report">
        <div class="panel-heading"><div><p class="eyebrow">ORIGEM DOS DADOS</p><h3>${state.source === 'demo' ? 'Cenário de apresentação' : isMonitor ? selectedMonitor?.target.kind === 'mock' ? 'Cenários mock' : 'Execução real' : 'Arquivo carregado'}</h3></div><span class="report-file-icon" aria-hidden="true">{ }</span></div>
        <p class="panel-subtitle">${state.source === 'demo' ? 'A tela começa com dados simulados e identificados.' : isMonitor ? selectedMonitor?.target.kind === 'mock' ? 'Relatório local de demonstração, sem representar a disponibilidade do site.' : 'Resultado real versionado junto ao painel, sem acesso externo durante o build.' : 'Resultados derivados do relatório fornecido nesta sessão.'}</p>
        ${reportDetails}
        ${artifactLinks}
        ${isMonitor && state.monitorView !== 'mock' && selectedMonitor?.unassigned.length ? `<div class="unassigned-note"><b>${selectedMonitor.unassigned.length} monitor(es) fora do catálogo</b><span>O resultado foi carregado, mas o identificador e o nome não correspondem a um item do inventário.</span></div>` : ''}
        ${state.source === 'imported' && state.imported?.unassigned.length ? `<div class="unassigned-note"><b>${state.imported.unassigned.length} caso(s) sem correspondência</b><span>Os títulos não foram associados automaticamente a um item do catálogo.</span></div>` : ''}
        ${isMonitor ? `<button class="panel-link" type="button" data-action="${state.monitorView === 'mock' ? 'use-live' : 'reload-monitor'}">${state.monitorView === 'mock' ? 'Ver execução real' : 'Atualizar execução'} <span aria-hidden="true">→</span></button>` : '<p class="panel-import-note">Use <b>Importar arquivo</b> no topo para carregar um relatório Playwright ou um resultado do monitor.</p>'}
      </article>
    </section>

    ${isMonitor ? monitorHistoryMarkup() : ''}

    ${(state.source === 'imported' || isMonitor) && topCases.length ? `<section class="panel cases-panel"><div class="panel-heading"><div><p class="eyebrow">${isMonitor ? 'MONITOR' : 'PLAYWRIGHT'}</p><h3>${isMonitor ? 'Verificações no último resultado' : 'Casos no relatório'}</h3></div><span class="panel-stamp">${fileCases.length} ${isMonitor ? 'VERIFICAÇÃO(ÕES)' : 'CASO(S)'}</span></div><div class="case-list">${topCases.map((item) => `<div class="case-row"><span class="case-mark">${item.status === 'failed' ? '!' : item.status === 'passed' ? '✓' : '·'}</span><div><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.file || 'Arquivo não declarado')} · ${escapeHtml(item.project || 'projeto não declarado')}</small></div>${statusPill(item.status)}</div>`).join('')}</div></section>` : ''}

    <section class="next-step-band"><div class="next-step-mark">↗</div><div><p class="eyebrow">PRÓXIMO PASSO</p><h3>O alerta aponta a direção. O runbook organiza a investigação.</h3><p>O responsável corrige o componente no sistema de origem; este painel conserva o sinal e orienta a triagem.</p></div><button class="button button-secondary" type="button" data-view="runbooks">Abrir runbooks <span aria-hidden="true">→</span></button></section>`;
}

function statusChoices(): [string, string][] {
  return state.source === 'monitor'
    ? [
      ['all', 'Todos os estados'], ['up', 'No ar'], ['degraded', 'Degradado'],
      ['down', 'Fora do ar'], ['unknown', 'Não testado'],
    ]
    : [
      ['all', 'Todos os estados'], ['passed', 'Aprovado'], ['failed', 'Falhou'], ['unstable', 'Instável'],
      ['skipped', 'Não executado'], ['not-run', 'Sem caso neste arquivo'],
    ];
}

function statusOptions(selected: string): string {
  const options = statusChoices();
  // Um filtro vindo da URL pode citar estado de outra origem; a opcao extra
  // mantem o select coerente com o filtro aplicado.
  if (selected !== 'all' && !options.some(([value]) => value === selected)) {
    options.push([selected, STATUS[selected]?.label ?? selected]);
  }
  return options.map(([value, label]) => `<option value="${escapeHtml(value)}" ${selected === value ? 'selected' : ''}>${escapeHtml(label)}</option>`).join('');
}

function normalizeStatusFilter(): void {
  if (state.status !== 'all' && !statusChoices().some(([value]) => value === state.status)) {
    state.status = 'all';
  }
}

function coverageOptions(selected: string): string {
  return ([['all', 'Todos os níveis'], ...COVERAGE_LEVELS.map((level) => [level, level])] as [string, string][])
    .map(([value, label]) => `<option value="${escapeHtml(value)}" ${selected === value ? 'selected' : ''}>${escapeHtml(label)}</option>`).join('');
}

function visibleRows(): DashboardRow[] {
  const query = normalizeText(state.query);
  return getRows().filter((row) => {
    const matchesQuery = !query || normalizeText(`${row.name} ${row.category}`).includes(query);
    return matchesQuery
      && (state.category === 'all' || row.category === state.category)
      && (state.status === 'all' || row.status === state.status)
      && (state.coverage === 'all' || row.coverage === state.coverage);
  });
}

function attachmentMarkup(attachment: ReportAttachment): string {
  const link = safeHttpsUrl(attachment.url) || safeHttpsUrl(attachment.href);
  const title = escapeHtml(attachment.name || 'Evidência');
  if (link) return `<a class="evidence-link" href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer"><span class="evidence-icon">↗</span><span><strong>${title}</strong><small>${escapeHtml(new URL(link).hostname)}</small></span></a>`;
  if (attachment.contentType === 'image/png' && /^(?:monitoracao\/out\/evidences\/|\.\/public\/evidences\/)[A-Za-z0-9._-]+\.png$/.test(attachment.path)) {
    const localPath = attachment.path.startsWith('./public/') ? attachment.path : `../${attachment.path}`;
    return `<a class="evidence-image-link" href="${escapeHtml(localPath)}" target="_blank" rel="noopener noreferrer"><img src="${escapeHtml(localPath)}" alt="${title}" loading="lazy"><span>${title} · abrir captura</span></a>`;
  }
  if (attachment.path) return `<div class="evidence-file"><span class="evidence-icon">⌁</span><span><strong>${title}</strong><small>Caminho no JSON: ${escapeHtml(attachment.path)} · arquivo não incluído</small></span></div>`;
  return `<div class="evidence-file"><span class="evidence-icon">·</span><span><strong>${title}</strong><small>Referência sem URL ou caminho utilizável no JSON.</small></span></div>`;
}

function monitorDetailFacts(row: DashboardRow): string {
  const iframe = row.iframe;
  const canvas = row.canvas;
  const iframeText = !iframe
    ? 'não avaliado'
    : iframe.present
      ? iframe.visible ? 'presente e visível' : 'presente e oculto'
      : 'ausente';
  const canvasText = !canvas
    ? 'não avaliado'
    : !canvas.inspectable
      ? 'não inspecionável'
      : !canvas.present
        ? 'ausente'
        : `${canvas.visible ? 'visível' : 'oculto'} · ${canvas.plausible ? 'dimensão plausível' : 'dimensão implausível'}`;
  const interaction = row.interaction;
  const interactionText = !interaction
    ? 'não configurada'
    : !interaction.executed
      ? 'não executada'
      : interaction.responded === null
        ? 'resposta desconhecida'
        : interaction.responded
          ? 'resposta visual detectada'
          : 'sem mudança visual detectada';
  return `<div class="monitor-facts">
    <div><span>HTTP</span><strong>${escapeHtml(row.httpStatus ?? '—')}</strong></div>
    <div><span>IFRAME</span><strong>${escapeHtml(iframeText)}</strong></div>
    <div><span>CANVAS</span><strong>${escapeHtml(canvasText)}</strong></div>
    <div><span>INTERAÇÃO</span><strong>${escapeHtml(interactionText)}</strong></div>
    <div><span>MONITOR</span><strong>${row.tested ? 'Executado' : 'Não testado'}</strong></div>
  </div>`;
}

function simulatorDetail(row: DashboardRow): string {
  const route = approvedGameUrl(row.route);
  const routeValue = route || (row.route ? 'Rota anotada, mas domínio/protocolo não permitido para prévia' : 'Não mapeada no inventário disponível');
  const titleValue = row.frameTitle || 'Título do iframe não declarado';
  const cases = row.cases ?? [];
  const evidence = row.evidence ?? [];
  const preview = state.preview && route
    ? `<div class="iframe-wrap"><div class="iframe-toolbar"><span><i class="live-dot"></i> PRÉVIA SOLICITADA PELO USUÁRIO</span><button type="button" data-action="close-preview">Fechar</button></div><iframe src="${escapeHtml(route)}" title="${escapeHtml(titleValue === 'Título do iframe não declarado' ? row.name : titleValue)}" loading="lazy" sandbox="allow-scripts allow-same-origin allow-forms allow-pointer-lock" allow="fullscreen; gamepad" referrerpolicy="no-referrer"></iframe><p class="iframe-caption">Conteúdo externo em outra origem. A presença do frame não comprova renderização nem funcionamento das regras do jogo.</p></div>`
    : '';
  const caseCards = cases.length
    ? `<div class="detail-cases">${cases.map((item) => `<article class="detail-case"><div class="detail-case-top"><strong>${escapeHtml(item.title)}</strong>${statusPill(item.status)}</div><div class="detail-case-meta"><span>${escapeHtml(item.file || 'Arquivo não declarado')}</span><span>${escapeHtml(item.project || 'projeto não declarado')}</span><span>${durationLabel(item.duration)}</span><span>Cobertura: ${escapeHtml(item.coverage)}</span></div>${item.error ? `<p class="case-error">${escapeHtml(errorText(item.error))}</p>` : ''}${item.attachments?.length ? `<div class="evidence-list">${item.attachments.map(attachmentMarkup).join('')}</div>` : evidence.length ? '<p class="missing-evidence-note">A captura está associada à execução abaixo.</p>' : '<p class="missing-evidence-note">Nenhum anexo de screenshot, trace ou vídeo veio neste caso do JSON.</p>'}</article>`).join('')}</div>`
    : `<div class="empty-state detail-empty"><strong>${state.source === 'demo' ? 'Nenhuma evidência real nesta demonstração' : 'Nenhum caso associado a este simulador'}</strong><span>${state.source === 'demo' ? 'Importe o JSON do workflow para ver resultados e anexos reais.' : 'Confirme o título do teste e a anotação de cobertura no relatório.'}</span></div>`;

  return `<section class="detail-panel" id="simulator-detail">
    <div class="detail-header"><div><p class="eyebrow">FICHA DO SIMULADOR</p><h3>${escapeHtml(row.name)}</h3><p>${escapeHtml(row.category)} <span>·</span> ${escapeHtml(row.format)}</p></div><div class="detail-header-actions"><div class="detail-status">${statusPill(row.status)}${criticalityChip(row.criticality)}</div>${simulatorOpenLink(row.id, 'detail-open-simulator', row.name)}<button class="icon-button" type="button" data-action="close-detail" aria-label="Fechar detalhes">×</button></div></div>
    ${state.source === 'demo' ? '<div class="demo-detail-note"><b>DEMONSTRAÇÃO</b> Os estados abaixo são exemplos. Nenhuma falha real foi observada.</div>' : ''}
    ${state.source === 'monitor' ? '<div class="demo-detail-note monitor-detail-note"><b>MONITOR AUTOMÁTICO</b> Presença, visibilidade e dimensões não provam a lógica interna do jogo.</div>' : ''}
    ${state.source === 'monitor' ? monitorDetailFacts(row) : ''}
    <div class="detail-facts">
      <div><span>RESULTADO</span><strong>${statusLabel(row.status)}</strong></div><div><span>NÍVEL DECLARADO</span><strong>${escapeHtml(row.coverage)}</strong></div><div><span>DURAÇÃO</span><strong>${durationLabel(row.duration)}</strong></div><div><span>EXECUÇÃO</span><strong>${escapeHtml(dateLabel(row.lastRun))}</strong></div>
    </div>
    <div class="detail-split">
      <div class="detail-block"><p class="eyebrow">ROTA / PÁGINA DO JOGO</p><div class="route-box"><code>${escapeHtml(routeValue)}</code>${route ? `<div class="route-actions"><a href="${escapeHtml(route)}" target="_blank" rel="noopener noreferrer">Abrir rota <span aria-hidden="true">↗</span></a><button type="button" data-action="copy-route" data-route="${escapeHtml(route)}">Copiar URL</button></div>` : '<small>Rota ainda não mapeada; o endereço não foi inferido.</small>'}</div></div>
      <div class="detail-block"><p class="eyebrow">IFRAME</p><div class="frame-facts"><span class="frame-indicator"><i></i></span><div><strong>${escapeHtml(titleValue)}</strong><small>${route ? 'Rota conhecida; teste real depende de relatório importado.' : 'Título e src dependem do workflow ou de mapeamento autorizado.'}</small></div></div>${route ? `<button class="frame-load-button" type="button" data-action="preview">${state.preview ? 'Recarregar prévia' : 'Carregar prévia em iframe'} <span aria-hidden="true">↗</span></button>` : ''}</div>
    </div>
    ${preview}
    <div class="detail-block detail-evidence"><div class="evidence-heading"><div><p class="eyebrow">EVIDÊNCIAS E CASOS</p><h4>${cases.length ? `${cases.length} caso(s) associado(s)` : 'Histórico disponível'}</h4></div><span class="panel-stamp">${evidence.length} REFERÊNCIA(S)</span></div>${row.error ? `<div class="detail-error"><span>!</span><p><strong>${state.source === 'demo' ? 'Erro de exemplo' : 'Erro registrado'}</strong>${escapeHtml(errorText(row.error))}</p></div>` : ''}${caseCards}${evidence.length ? `<div class="evidence-list monitor-run-evidence">${evidence.map(attachmentMarkup).join('')}</div>` : ''}</div>
  </section>`;
}

function sourceFooterLabel(): string {
  if (state.source === 'monitor') return state.monitorView === 'mock' ? 'CENÁRIOS MOCK' : state.monitorView === 'imported' ? 'JSON DE MONITOR IMPORTADO' : 'EXECUÇÃO AUTOMÁTICA';
  if (state.source === 'imported') return 'JSON IMPORTADO';
  return 'DADOS DE AMOSTRA';
}

function renderInventory(): string {
  const rows = visibleRows();
  const selected = state.selectedId ? getRows().find((row) => row.id === state.selectedId) ?? null : null;
  const categoryOptions = ([['all', 'Todas as categorias'], ...CATEGORIES.map((category) => [category, category])] as [string, string][])
    .map(([value, label]) => `<option value="${escapeHtml(value)}" ${state.category === value ? 'selected' : ''}>${escapeHtml(label)}</option>`).join('');
  return `<section class="inventory-panel panel">
    <div class="inventory-heading"><div><p class="eyebrow">CATÁLOGO PÚBLICO</p><h3>Inventário de simuladores</h3><p>${state.source === 'monitor' ? `Os ${CATALOG.length} títulos aparecem mesmo sem monitoramento; “não testado” não significa aprovação.` : `Os ${CATALOG.length} títulos aparecem mesmo sem relatório; “sem caso” não significa falha nem aprovação.`}</p></div><span class="inventory-count"><b>${rows.length.toString().padStart(2, '0')}</b><small>itens</small></span></div>
    <div class="filters-row">
      <label class="search-field"><span class="search-icon" aria-hidden="true">⌕</span><span class="visually-hidden">Pesquisar simulador</span><input id="search-filter" type="search" placeholder="Buscar pelo nome…" value="${escapeHtml(state.query)}" autocomplete="off" /></label>
      <label class="select-field"><span class="visually-hidden">Filtrar por categoria</span><select id="category-filter">${categoryOptions}</select></label>
      <label class="select-field"><span class="visually-hidden">Filtrar por estado</span><select id="status-filter">${statusOptions(state.status)}</select></label>
      <label class="select-field"><span class="visually-hidden">Filtrar por nível de cobertura</span><select id="coverage-filter">${coverageOptions(state.coverage)}</select></label>
    </div>
    <div class="table-wrap"><table class="inventory-table"><thead><tr><th>SIMULADOR</th><th>CATEGORIA</th><th>NÍVEL</th><th>ÚLTIMO REGISTRO</th><th>ESTADO</th><th><span class="visually-hidden">Ação</span></th></tr></thead><tbody>${rows.length ? rows.map((row, index) => `<tr><td data-label="SIMULADOR"><div class="game-cell"><span class="row-index">${(index + 1).toString().padStart(2, '0')}</span><span class="game-cell-copy"><strong>${escapeHtml(row.name)}</strong><small>${escapeHtml(row.format)}${row.route ? ' · rota conhecida' : ' · rota a mapear'}</small></span></div></td><td data-label="CATEGORIA"><div class="category-cell"><span class="category-chip">${escapeHtml(row.category)}</span>${criticalityChip(row.criticality)}</div></td><td data-label="NÍVEL"><span class="coverage-label-chip">${escapeHtml(row.coverage)}</span></td><td data-label="ÚLTIMO REGISTRO"><span class="last-run">${escapeHtml(dateLabel(row.lastRun))}</span></td><td data-label="ESTADO">${statusPill(row.status)}</td><td data-label="AÇÃO"><button class="row-action" type="button" data-action="detail" data-id="${escapeHtml(row.id)}" aria-label="Abrir detalhes de ${escapeHtml(row.name)}">Detalhes <span aria-hidden="true">↗</span></button></td></tr>`).join('') : '<tr><td colspan="6"><div class="empty-state table-empty"><strong>Nenhum simulador corresponde aos filtros</strong><span>Altere a busca ou remova um filtro.</span></div></td></tr>'}</tbody></table></div>
    <div class="table-footer"><span>Fonte do inventário: catálogo público do SimuWatch · todos os estados vêm do modo selecionado</span><span>${sourceFooterLabel()}</span></div>
  </section>${selected ? simulatorDetail(selected) : '<section class="detail-placeholder"><div class="placeholder-glyph">↗</div><div><strong>Escolha um simulador para investigar</strong><span>Veja rota, metadados do iframe, casos e evidências disponíveis.</span></div></section>'}`;
}

function renderRunbooks(): string {
  const selected = RUNBOOKS.find((item) => item.id === state.runbookId) ?? RUNBOOKS[0];
  return `<section class="runbook-intro"><div><p class="eyebrow">OPERAÇÃO SEM ACESSO AO CÓDIGO</p><h2>Da falha observada à próxima ação.</h2><p>O repositório da equipe guarda testes, evidências e instruções. Quem mantém o site recebe informação para atuar no sistema de origem.</p></div><div class="runbook-boundary"><span class="boundary-mark">i</span><p><strong>Limite da solução</strong>Monitoramento público não prova qual alteração causou a falha e não corrige nem bloqueia o deploy do site.</p></div></section>
    <section class="runbook-layout"><nav class="runbook-nav" aria-label="Escolha de runbook"><p class="eyebrow">GUIAS DE TRIAGEM</p>${RUNBOOKS.map((item) => `<button type="button" class="runbook-tab ${selected.id === item.id ? 'is-selected' : ''}" data-action="runbook" data-id="${item.id}" aria-current="${selected.id === item.id ? 'page' : 'false'}"><span>${item.number}</span><strong>${escapeHtml(item.title)}</strong><i aria-hidden="true">→</i></button>`).join('')}<div class="runbook-nav-note"><strong>Baixa carga · anônimo</strong><span>Sem login, gravação de progresso ou DAST ativo sem autorização.</span></div></nav>
      <article class="runbook-content"><div class="runbook-content-head"><div><p class="eyebrow">RUNBOOK ${selected.number} / 05</p><h3>${escapeHtml(selected.title)}</h3><p>${escapeHtml(selected.summary)}</p></div><span class="runbook-number">${selected.number}</span></div>
        <div class="signal-box"><span class="signal-mark">!</span><div><strong>SINAL DE ENTRADA</strong><p>${escapeHtml(selected.signal)}</p></div></div>
        <div class="runbook-section"><p class="eyebrow">SEQUÊNCIA DE VERIFICAÇÃO</p><ol class="check-list">${selected.checks.map((check, index) => `<li><span>${(index + 1).toString().padStart(2, '0')}</span><p>${escapeHtml(check)}</p></li>`).join('')}</ol></div>
        <div class="runbook-bottom-grid"><div class="evidence-box"><p class="eyebrow">EVIDÊNCIA ÚTIL</p><p>${escapeHtml(selected.evidence)}</p></div><div class="handoff-box"><p class="eyebrow">ENCAMINHAMENTO</p><p>${escapeHtml(selected.handoff)}</p></div></div>
      </article>
    </section>`;
}

function renderSla(): string {
  return renderSlaSection(state.sla, { error: state.slaError });
}

function renderGuide(): string {
  return `<section class="guide-hero">
      <div class="guide-hero-copy">
        <p class="eyebrow">GUIA DE USO</p>
        <h2>O painel mostra sinais públicos. A decisão continua humana.</h2>
        <p>O SimuWatch acompanha ${CATALOG.length} simuladores educacionais por fora, sem acesso ao código do site. Ele não corrige o jogo: mostra o que um visitante conseguiria observar e ajuda a direcionar a investigação.</p>
      </div>
      <div class="guide-hero-card">
        <span class="guide-card-label">LEITURA RÁPIDA</span>
        <ol>
          <li><b>Veja a origem</b><span>Real, mock ou arquivo importado.</span></li>
          <li><b>Leia o estado</b><span>No ar, degradado, fora do ar ou não testado.</span></li>
          <li><b>Abra a evidência</b><span>Detalhe, captura e runbook de triagem.</span></li>
        </ol>
      </div>
    </section>

    <section class="guide-steps" aria-label="Primeiros passos">
      <article class="guide-step"><span>01</span><h3>Confira a origem</h3><p>O aviso colorido acima dos cards informa se os dados são de uma execução real, de cenários mock ou de um arquivo carregado nesta sessão.</p></article>
      <article class="guide-step"><span>02</span><h3>Leia o estado</h3><p>Os cards e o inventário mostram o último sinal observado. Um estado desconhecido nunca significa aprovação: significa que o simulador ainda não foi testado.</p></article>
      <article class="guide-step"><span>03</span><h3>Investigue o detalhe</h3><p>Abra um simulador para ver rota, iframe, canvas, checks, screenshot e os casos associados. Use os runbooks para transformar o sinal em próxima ação.</p></article>
    </section>

    <section class="guide-section">
      <div class="guide-section-head"><p class="eyebrow">ORIGENS DOS DADOS</p><h3>Quatro formas de olhar o mesmo catálogo.</h3><p>Cada origem responde a uma pergunta diferente. Confira o rótulo antes de concluir qualquer coisa sobre o site.</p></div>
      <div class="guide-source-grid">
        <article class="guide-source-card"><span class="guide-card-label">AUTOMÁTICO</span><h4>Execução real</h4><p>Último resultado publicado pelo monitor. Traz HTTP, iframe, canvas, interação e capturas dos simuladores verificados.</p><small>Use para acompanhar a saúde atual do catálogo.</small></article>
        <article class="guide-source-card"><span class="guide-card-label">DEMONSTRAÇÃO</span><h4>Cenários mock</h4><p>Execuções sintéticas feitas para mostrar estados de falha, como canvas ausente, erro de console e HTTP fora do ar.</p><small>Use para apresentar o fluxo, nunca como disponibilidade real.</small></article>
        <article class="guide-source-card"><span class="guide-card-label">IMPORTADO</span><h4>Relatório Playwright</h4><p>Arquivo bruto da suíte de testes. Agrupa casos por simulador e mostra status, cobertura declarada e anexos.</p><small>Use para revisar evidências de teste e falhas da automação.</small></article>
        <article class="guide-source-card"><span class="guide-card-label">IMPORTADO</span><h4>Resultado do monitor</h4><p>JSON normalizado do SimuWatch. Traz o resumo operacional, os checks e as evidências da execução sem precisar rodar o monitor.</p><small>Use para analisar um resultado específico ou um histórico.</small></article>
      </div>
    </section>

    <section class="guide-section">
      <div class="guide-section-head"><p class="eyebrow">LEITURA DE ESTADO</p><h3>O que cada status significa.</h3><p>O status resume os sinais observáveis. Ele não substitui a análise da causa nem garante a regra interna do jogo.</p></div>
      <div class="guide-status-grid">
        <div class="guide-status-row">${statusPill('up')}<p><b>No ar.</b> A página respondeu e os sinais esperados foram encontrados.</p></div>
        <div class="guide-status-row">${statusPill('degraded')}<p><b>Degradado.</b> A página carregou, mas algum sinal ficou incompleto ou instável.</p></div>
        <div class="guide-status-row">${statusPill('down')}<p><b>Fora do ar.</b> A verificação encontrou uma falha que impede o uso esperado.</p></div>
        <div class="guide-status-row">${statusPill('unknown')}<p><b>Não testado.</b> Não houve verificação. Permanece pendente, nunca aprovado.</p></div>
      </div>
    </section>

    <section class="guide-two-col">
      <article class="guide-section guide-limits">
        <div class="guide-section-head"><p class="eyebrow">LIMITES</p><h3>O que a plataforma não faz.</h3></div>
        <ul class="guide-list">
          <li>Não acessa o código-fonte, o banco ou o servidor do site.</li>
          <li>Não prova a regra do jogo; trabalha com sinais públicos observáveis.</li>
          <li>Não aprova simulador sem teste. O estado desconhecido continua pendente.</li>
          <li>Não envia dados de estudantes, credenciais ou informações pessoais.</li>
        </ul>
      </article>
      <article class="guide-section guide-import">
        <div class="guide-section-head"><p class="eyebrow">IMPORTAÇÃO</p><h3>Um arquivo, dois formatos.</h3></div>
        <p>O painel identifica o formato automaticamente:</p>
        <ul class="guide-list">
          <li><b>Relatório Playwright:</b> casos, falhas e anexos da suíte de testes.</li>
          <li><b>Resultado do monitor:</b> status, HTTP, iframe, canvas e screenshot.</li>
        </ul>
        <p class="guide-note">A leitura é local e vale só para a sessão. Recarregar a página volta à fonte publicada.</p>
      </article>
    </section>

    <section class="guide-next">
      <div><p class="eyebrow">PRÓXIMO PASSO</p><h3>Comece pela visão geral ou vá direto ao inventário.</h3></div>
      <div class="guide-next-actions">
        <button class="button button-primary" type="button" data-view="overview">Abrir visão geral</button>
        <button class="button button-secondary" type="button" data-view="inventory">Explorar inventário</button>
        <button class="button button-secondary" type="button" data-view="runbooks">Ver runbooks</button>
      </div>
    </section>`;
}

// Rodapé da folha de impressão (1.1.0): invisível na tela, aparece só
// no PDF gerado pelo navegador. Ele identifica a fonte dos dados e, quando
// forem resultados do monitor, carimba o schemaVersion do contrato. Uma
// amostra demonstrativa nunca imprime contrato nem execução real.
function printFooter(): string {
  const monitor = activeMonitor();
  const source = state.source === 'monitor'
    ? monitor?.target.kind === 'mock' ? 'cenários mock locais' : 'execução real'
    : state.source === 'imported' ? 'arquivo importado nesta sessão' : 'amostra demonstrativa';
  const contract = state.source === 'monitor'
    ? `contrato de resultados schemaVersion ${MONITOR_SCHEMA_VERSION}`
    : null;
  const when = state.source === 'monitor' && monitor
    ? `resultado de ${dateLabel(monitor.generatedAt)}`
    : null;
  const parts = [
    `SimuWatch · fonte: ${source}`,
    when,
    contract,
    `exportado em ${dateLabel(new Date().toISOString())}`,
  ].filter((part): part is string => Boolean(part));
  return `<p class="print-footer">${escapeHtml(parts.join(' · '))}</p>`;
}

/* ------------------------------------------------------------
   Vista de impressão dedicada (1.1.0)

   Em vez de imprimir a tela do painel, o "Exportar PDF" troca para
   esta folha de relatório: proveniência, execução, resumo, tabela
   por simulador, verificações detalhadas, evidências e rodapé
   carimbado. A navegação fica escondida enquanto o preview está
   aberto (body.print-mode) e a impressão continua sendo a mesma
   window.print() do navegador, sem backend nem dependências.
   ------------------------------------------------------------ */

function printSourceLabel(): string {
  const monitor = activeMonitor();
  if (state.source === 'monitor') {
    return monitor?.target.kind === 'mock' ? 'Cenários mock locais' : 'Execução real';
  }
  if (state.source === 'imported') return 'Arquivo importado nesta sessão';
  return 'Amostra demonstrativa';
}

// Rótulos curtos para a folha: sempre descrevem o que foi observado,
// sem transformar ausência em aprovação (unknown continua explícito).
function reportIframeLabel(iframe: IframeInfo | null): string {
  if (!iframe?.present) return 'ausente';
  return iframe.visible ? 'presente e visível' : 'presente, oculto';
}

function reportCanvasLabel(canvas: CanvasInfo | null): string {
  if (!canvas?.present) return 'ausente';
  const parts = [canvas.visible ? 'visível' : 'oculto'];
  if (canvas.inspectable) parts.push('inspecionável');
  return `presente (${parts.join(', ')})`;
}

function reportInteractionLabel(interaction: MonitorEntry['interaction']): string {
  if (!interaction) return 'não configurada';
  const response = interaction.responded === null
    ? 'resposta não avaliável'
    : interaction.responded ? 'resposta detectada' : 'resposta não detectada';
  return `${interaction.executed ? 'executada' : 'não executada'} · ${response}`;
}

function renderPrintView(): string {
  const monitor = state.source === 'monitor' ? activeMonitor() : null;
  const rows = getRows();
  const stats = monitor ? monitorMetrics(monitor) : metrics(rows);
  const sourceLabel = printSourceLabel();
  const contract = monitor ? `contrato de resultados schemaVersion ${MONITOR_SCHEMA_VERSION}` : null;

  const runBlock = monitor ? `<section class="report-block">
    <p class="eyebrow">EXECUÇÃO</p>
    <div class="report-facts">
      <div><span>Run</span><strong>${escapeHtml(monitor.run.id)} / tentativa ${escapeHtml(monitor.run.attempt)}</strong></div>
      <div><span>Gatilho</span><strong>${escapeHtml(monitor.run.trigger)}</strong></div>
      <div><span>Repositório</span><strong>${escapeHtml(monitor.run.repository)}@${escapeHtml(String(monitor.run.commit).slice(0, 9))}</strong></div>
      <div><span>Branch</span><strong>${escapeHtml(monitor.run.branch)}</strong></div>
      <div><span>Início</span><strong>${escapeHtml(dateLabel(monitor.run.startedAt))}</strong></div>
      <div><span>Fim</span><strong>${escapeHtml(dateLabel(monitor.run.finishedAt))}</strong></div>
      <div><span>Duração</span><strong>${escapeHtml(durationLabel(monitor.run.durationMs))}</strong></div>
      <div><span>Modo</span><strong>${monitor.target.kind === 'mock' ? 'mock local' : 'live'}</strong></div>
      <div><span>Origem</span><strong>${escapeHtml(monitor.target.baseUrl)}</strong></div>
    </div>
  </section>` : '';

  const summaryBlock = `<section class="report-block">
    <p class="eyebrow">RESUMO</p>
    <div class="report-counts">
      <div class="report-count"><strong>${monitor ? monitor.summary.total : rows.length}</strong><span>simuladores</span></div>
      ${monitor ? `
      <div class="report-count report-count-good"><strong>${monitor.summary.up}</strong><span>no ar</span></div>
      <div class="report-count report-count-warn"><strong>${monitor.summary.degraded}</strong><span>degradado(s)</span></div>
      <div class="report-count report-count-bad"><strong>${monitor.summary.down}</strong><span>fora do ar</span></div>
      <div class="report-count report-count-muted"><strong>${monitor.summary.unknown}</strong><span>não testado(s)</span></div>
      <div class="report-count"><strong>${monitor.summary.checks.pass}</strong><span>checks ok</span></div>
      <div class="report-count report-count-bad"><strong>${monitor.summary.checks.fail}</strong><span>checks falhos</span></div>
      <div class="report-count report-count-muted"><strong>${monitor.summary.checks.unknown}</strong><span>checks não testados</span></div>`
      : `
      <div class="report-count report-count-good"><strong>${stats.passed}</strong><span>aprovado(s)</span></div>
      <div class="report-count report-count-bad"><strong>${stats.failed}</strong><span>falha(s)</span></div>
      <div class="report-count report-count-warn"><strong>${stats.unstable}</strong><span>instável(is)</span></div>
      <div class="report-count report-count-muted"><strong>${stats.skipped}</strong><span>não executado(s)</span></div>`}
    </div>
  </section>`;

  const tableBlock = monitor ? `<section class="report-block">
    <p class="eyebrow">SIMULADORES</p>
    <table class="report-table">
      <thead><tr><th>#</th><th>SIMULADOR</th><th>ROTA</th><th>ESTADO</th><th>CRITICIDADE</th><th>NÍVEL</th><th>HTTP</th><th>DURAÇÃO</th></tr></thead>
      <tbody>${monitor.monitors.map((entry, index) => `<tr>
        <td>${(index + 1).toString().padStart(2, '0')}</td>
        <td><strong>${escapeHtml(entry.name)}</strong></td>
        <td>${escapeHtml(entry.route)}</td>
        <td>${statusPill(entry.status)}</td>
        <td>${criticalityChip(entry.criticality) || '<span class="report-na">—</span>'}</td>
        <td>${escapeHtml(entry.coverage)}</td>
        <td>${entry.httpStatus ?? '—'}</td>
        <td>${escapeHtml(durationLabel(entry.durationMs))}</td>
      </tr>`).join('')}</tbody>
    </table>
  </section>` : `<section class="report-block">
    <p class="eyebrow">SIMULADORES</p>
    <table class="report-table">
      <thead><tr><th>#</th><th>SIMULADOR</th><th>CATEGORIA</th><th>NÍVEL</th><th>ESTADO</th><th>ÚLTIMO REGISTRO</th></tr></thead>
      <tbody>${rows.map((row, index) => `<tr>
        <td>${(index + 1).toString().padStart(2, '0')}</td>
        <td><strong>${escapeHtml(row.name)}</strong></td>
        <td>${escapeHtml(row.category)}</td>
        <td>${escapeHtml(row.coverage)}</td>
        <td>${statusPill(row.status)}</td>
        <td>${escapeHtml(dateLabel(row.lastRun))}</td>
      </tr>`).join('')}</tbody>
    </table>
  </section>`;

  const checksBlock = monitor ? `<section class="report-block">
    <p class="eyebrow">VERIFICAÇÕES DETALHADAS</p>
    <div class="report-checks">${monitor.monitors.map((entry) => {
      const screenshot = evidenceUrl(entry.evidence?.screenshotPath);
      return `<article class="report-card">
        <div class="report-card-head"><strong>${escapeHtml(entry.name)}</strong>${statusPill(entry.status)}</div>
        <ul class="report-check-list">${entry.checks.length
          ? entry.checks.map((check) => `<li><span class="report-check-mark report-check-${escapeHtml(check.status)}" aria-hidden="true">${check.status === 'pass' ? '✓' : check.status === 'fail' ? '!' : '?'}</span><div><strong>${escapeHtml(check.label)}</strong><small>${escapeHtml(check.detail || 'Sem detalhe')} · ${escapeHtml(durationLabel(check.durationMs))}</small></div></li>`).join('')
          : '<li><span class="report-check-mark report-check-unknown" aria-hidden="true">?</span><div><strong>Sem verificações registradas</strong></div></li>'}</ul>
        <div class="report-meta-grid">
          <div><span>HTTP</span><strong>${entry.httpStatus ?? '—'}</strong></div>
          <div><span>Iframe</span><strong>${escapeHtml(reportIframeLabel(entry.iframe))}</strong></div>
          <div><span>Canvas</span><strong>${escapeHtml(reportCanvasLabel(entry.canvas))}</strong></div>
          <div><span>Interação</span><strong>${escapeHtml(reportInteractionLabel(entry.interaction))}</strong></div>
        </div>
        ${screenshot
          ? `<img class="report-evidence" src="${escapeHtml(screenshot)}" alt="Screenshot de ${escapeHtml(entry.name)}">`
          : '<p class="report-evidence-missing">Screenshot não disponível nesta execução.</p>'}
      </article>`;
    }).join('')}</div>
  </section>` : '';

  const cases = state.source === 'imported' ? state.imported?.cases ?? [] : [];
  const casesBlock = cases.length ? `<section class="report-block">
    <p class="eyebrow">CASOS NO RELATÓRIO</p>
    <ul class="report-case-list">${cases.slice(0, 20).map((item) => `<li>${statusPill(item.status)}<strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.file || 'Arquivo não declarado')}</small></li>`).join('')}</ul>
    ${cases.length > 20 ? `<p class="report-note">+ ${cases.length - 20} caso(s) não listados neste relatório.</p>` : ''}
  </section>` : '';

  return `<div class="page-wrap"><article class="report-sheet" aria-label="Relatório do SimuWatch para impressão">
    <header class="report-head">
      <div class="report-brand"><img src="./public/icon-simuwatch.svg" alt="" /><span>SimuWatch · observabilidade sintética</span></div>
      <p class="eyebrow">RELATÓRIO</p>
      <h1>${escapeHtml(sourceLabel)}</h1>
      <div class="report-stamps">
        ${monitor ? statusPill(monitor.overallStatus) : ''}
        <span class="report-stamp">gerado em ${escapeHtml(dateLabel(new Date().toISOString()))}</span>
        ${monitor ? `<span class="report-stamp">resultado de ${escapeHtml(dateLabel(monitor.generatedAt))}</span>` : ''}
        ${contract ? `<span class="report-stamp">${escapeHtml(contract)}</span>` : ''}
      </div>
    </header>
    ${sourceBanner()}
    ${runBlock}
    ${summaryBlock}
    ${tableBlock}
    ${checksBlock}
    ${casesBlock}
    ${printFooter()}
    <div class="report-actions">
      <button class="button button-secondary" type="button" data-action="back-to-panel">Voltar ao painel</button>
      <button class="button button-primary" type="button" data-action="print-again">Imprimir / salvar em PDF</button>
      <span class="report-actions-note">Na janela do navegador, escolha <b>Salvar como PDF</b>.</span>
    </div>
  </article></div>`;
}

// O título da página vira o nome padrão do arquivo "Salvar como PDF";
// o backup garante que o painel volta a exibir o título original.
let previewTitleBackup: string | null = null;

function enterPrintPreview(): void {
  // A folha de impressão não faz parte do tour: encerra antes de trocar a vista.
  endTour();
  if (previewTitleBackup === null) previewTitleBackup = document.title;
  state.printPreview = true;
  document.title = `SimuWatch — ${printSourceLabel()}`;
  render();
}

function exitPrintPreview(): void {
  state.printPreview = false;
  if (previewTitleBackup !== null) {
    document.title = previewTitleBackup;
    previewTitleBackup = null;
  }
  render();
}

function render(): void {
  if (state.printPreview) {
    document.body.classList.add('print-mode');
    app.innerHTML = renderPrintView();
    return;
  }
  document.body.classList.remove('print-mode');
  navButtons.forEach((button) => {
    const active = button.dataset.view === state.view;
    button.classList.toggle('is-active', active);
    if (active) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  const body = state.view === 'overview'
    ? renderOverview()
    : state.view === 'inventory'
      ? renderInventory()
      : state.view === 'sla'
        ? renderSla()
        : state.view === 'guide'
          ? renderGuide()
          : renderRunbooks();
  app.innerHTML = `<div class="page-wrap">${pageHeading()}${body}${printFooter()}</div>`;
  writeFiltersToUrl();
  // O DOM do tour é externo a #app; uma re-renderização substitui o alvo
  // iluminado, então o recorte é remedido no fim de cada render.
  if (state.tourStep !== null) positionTour();
}

let toastTimer: ReturnType<typeof setTimeout> | null = null;
function notify(message: string, tone: 'success' | 'error' = 'success'): void {
  toast.textContent = message;
  toast.className = `toast is-visible toast-${tone}`;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.className = 'toast'; }, 4200);
}

/* ------------------------------------------------------------
   Tour guiado com spotlight (1.1.0)

   Um único percurso em duas fases percorre o painel passo a
   passo e acende, por meio de um recorte, no elemento real de
   cada etapa: primeiro as vistas, depois os fluxos de importar
   um arquivo e gerar o allowlist — abrindo o modal real do
   gerador no passo final. O tour entra pela vista Guia, troca
   de vista sozinho, prende o foco nos próprios botões e bloqueia
   a rolagem enquanto está aberto para o recorte não sair de
   sincronia. É derivação visual dos dados já renderizados: sem
   contrato novo, sem dependência e sem nenhuma requisição.
   ------------------------------------------------------------ */

interface TourStep {
  view: ViewName;
  // Seletor do elemento real iluminado; o alvo pertence à vista indicada.
  target: string;
  title: string;
  body: string;
  // Passos com open abrem o modal real do gerador e o fecham ao sair.
  open?: 'config';
}

// Respiro entre o elemento real e o recorte, e entre o recorte e o balão.
const TOUR_SPOTLIGHT_PAD = 8;
const TOUR_BUBBLE_GAP = 14;
const TOUR_EDGE_MARGIN = 16;

// Um único percurso em duas fases: as vistas do painel e, em
// seguida, os fluxos de importar arquivo e gerar a configuração.
const TOUR_STEPS: TourStep[] = [
  // ——— Fase 1: as vistas do painel ———
  {
    view: 'overview',
    target: '.main-nav',
    title: 'Navegue por quatro vistas',
    body: 'Visão geral resume a saúde do catálogo, Simuladores lista o inventário completo, Runbooks traz os procedimentos de triagem e Guia documenta origens e limites. Tudo é somente leitura.',
  },
  {
    view: 'overview',
    target: '.source-banner',
    title: 'Confira de onde vêm os dados',
    body: 'Este aviso identifica a origem exibida: execução real do monitor, cenários mock locais ou arquivo importado nesta sessão. Sem esse rótulo, nenhum estado deve ser interpretado.',
  },
  {
    view: 'overview',
    target: '.metric-grid',
    title: 'Resumo em quatro indicadores',
    body: 'Inventário público, quantos simuladores têm resultado classificável, falhas e instabilidade. O que não foi testado fica fora da contagem de aprovados.',
  },
  {
    view: 'overview',
    target: '.panel-attention',
    title: 'Triagem do que pede atenção',
    body: 'Down, degraded e falhas do dado exibido aparecem aqui, cada um com atalho para o detalhe do simulador. Sem pendências, o painel diz explicitamente que não houve falha registrada.',
  },
  {
    view: 'inventory',
    target: '.inventory-table',
    title: 'Inventário completo com filtros',
    body: 'Todos os simuladores do catálogo com categoria, criticidade, nível, último registro e estado. Um item sem monitoramento permanece não testado, nunca aprovado.',
  },
  {
    view: 'runbooks',
    target: '.runbook-nav',
    title: 'Runbooks de triagem',
    body: 'Cinco guias transformam o sinal em próxima ação: sinal de entrada, sequência de verificação, evidência útil e encaminhamento — sempre sem acesso ao código do site.',
  },
  {
    view: 'guide',
    target: '.guide-hero',
    title: 'O guia continua disponível',
    body: 'A vista Guia documenta origens dos dados, leitura de estado e limites da plataforma. Reveja este tour a qualquer momento pelo botão Fazer tour nesta vista Guia.',
  },
  // ——— Fase 2: importar um arquivo e gerar o allowlist.json ———
  {
    view: 'overview',
    target: '.import-action',
    title: 'Importe um relatório',
    body: 'O botão Importar arquivo aceita dois formatos .json: um relatório da suíte Playwright ou um resultado normalizado do SimuWatch. O arquivo é lido apenas no navegador e não é enviado a servidor nenhum.',
  },
  {
    view: 'overview',
    target: '.source-banner',
    title: 'A origem muda na hora',
    body: 'Depois de importar, este aviso passa a identificar o arquivo carregado e o painel inteiro reexibe os dados dele. Um arquivo importado vale somente nesta sessão e some ao recarregar a página.',
  },
  {
    view: 'inventory',
    target: '.inventory-table',
    title: 'Confira o resultado por simulador',
    body: 'Na aba Simuladores, cada linha traz o estado vindo do arquivo e o botão Detalhes abre rota, iframe, canvas, verificações e evidências. Quem não tem caso no arquivo continua sem caso, nunca aprovado.',
  },
  {
    view: 'overview',
    target: '.button-config',
    title: 'Gere a configuração do monitor',
    body: 'O botão Gerar configuração monta no navegador o allowlist.json que o coletor usa como entrada, seguindo o mesmo contrato de schemas/allowlist.schema.json. Nada é enviado para fora da página.',
  },
  {
    view: 'overview',
    target: '#config-form',
    open: 'config',
    title: 'Preencha os campos do alvo',
    body: 'Nome, URL HTTPS, criticidade, tecla simulada, texto do botão e verificações de canvas e iframe. Host e rota são extraídos da URL; http:// só é aceito em 127.0.0.1 e localhost.',
  },
  {
    view: 'overview',
    target: '.config-output',
    open: 'config',
    title: 'Confira a pré-visualização e baixe',
    body: 'O JSON é montado em tempo real e conferido contra o mesmo contrato do validador; qualquer erro aparece ali. Os botões Baixar allowlist.json e Copiar JSON ficam logo abaixo — o arquivo baixado substitui monitoracao/config/allowlist.json.',
  },
];

let tourOverlay: HTMLElement | null = null;
let tourPreviousFocus: HTMLElement | null = null;
let tourScrollLocked = false;

// Leva o elemento real para a viewport antes de medir. O comportamento é
// instantâneo: o posicionamento não pode depender do scroll-behavior suave
// do documento, senão o recorte cai tarde demais.
function ensureTourVisible(element: HTMLElement): void {
  const rect = element.getBoundingClientRect();
  const room = window.innerHeight - 48;
  if (rect.height > room) {
    // Mais alto que a viewport: alinha o topo, senão o começo do
    // elemento (o formulário do gerador, por exemplo) ficaria escondido.
    if (rect.top >= 24) return;
    element.scrollIntoView({ block: 'start', inline: 'nearest', behavior: 'instant' });
    return;
  }
  if (rect.top >= 24 && rect.bottom <= window.innerHeight - 24) return;
  element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
}

function positionTour(): void {
  if (state.tourStep === null || !tourOverlay) return;
  const step = TOUR_STEPS[state.tourStep];
  const spotlight = tourOverlay.querySelector<HTMLElement>('.tour-spotlight');
  const bubble = tourOverlay.querySelector<HTMLElement>('.tour-bubble');
  const target = step ? document.querySelector<HTMLElement>(step.target) : null;
  if (!spotlight || !bubble || !target) {
    // Sem alvo não há recorte: some com o overlay em vez de escurecer a tela.
    tourOverlay.hidden = true;
    return;
  }

  const rect = target.getBoundingClientRect();
  // Alvo dentro de um container oculto devolve retângulo zerado.
  if (!rect.width || !rect.height) {
    tourOverlay.hidden = true;
    return;
  }
  tourOverlay.hidden = false;
  spotlight.style.left = `${Math.round(rect.left - TOUR_SPOTLIGHT_PAD)}px`;
  spotlight.style.top = `${Math.round(rect.top - TOUR_SPOTLIGHT_PAD)}px`;
  spotlight.style.width = `${Math.round(rect.width + TOUR_SPOTLIGHT_PAD * 2)}px`;
  spotlight.style.height = `${Math.round(rect.height + TOUR_SPOTLIGHT_PAD * 2)}px`;

  // O balão é fixed: fica abaixo do recorte quando há espaço e acima
  // quando não há. Se nem acima cabe inteiro, alinha ao pé da viewport
  // em vez de cobrir o topo do elemento iluminado.
  const width = bubble.offsetWidth;
  const height = bubble.offsetHeight;
  let left = rect.left;
  if (left + width > window.innerWidth - TOUR_EDGE_MARGIN) left = window.innerWidth - width - TOUR_EDGE_MARGIN;
  if (left < TOUR_EDGE_MARGIN) left = TOUR_EDGE_MARGIN;
  let top = rect.bottom + TOUR_BUBBLE_GAP;
  if (top + height > window.innerHeight - TOUR_EDGE_MARGIN) {
    const above = rect.top - TOUR_BUBBLE_GAP - height;
    top = above >= TOUR_EDGE_MARGIN ? above : window.innerHeight - TOUR_EDGE_MARGIN - height;
  }
  if (top < TOUR_EDGE_MARGIN) top = TOUR_EDGE_MARGIN;
  bubble.style.left = `${Math.round(left)}px`;
  bubble.style.top = `${Math.round(top)}px`;
}

function renderTour(): void {
  if (state.tourStep === null) return;
  if (!tourOverlay) {
    const overlay = document.createElement('div');
    overlay.className = 'tour-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'tour-title');
    overlay.setAttribute('aria-describedby', 'tour-body');
    overlay.innerHTML = `
      <div class="tour-spotlight" aria-hidden="true"></div>
      <div class="tour-bubble">
        <p class="tour-count" id="tour-count"></p>
        <h2 class="tour-title" id="tour-title"></h2>
        <p class="tour-body" id="tour-body"></p>
        <div class="tour-actions">
          <button class="button button-secondary tour-prev" type="button" data-action="tour-prev">Anterior</button>
          <button class="button button-primary tour-next" type="button" data-action="tour-next">Próximo</button>
          <button class="icon-button tour-close" type="button" data-action="tour-close" aria-label="Fechar tour">×</button>
        </div>
      </div>`;
    document.body.append(overlay);
    tourOverlay = overlay;
  }

  const steps = TOUR_STEPS;
  const step = steps[state.tourStep];
  const total = steps.length;
  const write = (selector: string, value: string): void => {
    const element = tourOverlay?.querySelector<HTMLElement>(selector);
    if (element) element.textContent = value;
  };
  write('.tour-count', `PASSO ${String(state.tourStep + 1).padStart(2, '0')} / ${String(total).padStart(2, '0')}`);
  write('.tour-title', step.title);
  write('.tour-body', step.body);

  const previous = tourOverlay.querySelector<HTMLButtonElement>('.tour-prev');
  const next = tourOverlay.querySelector<HTMLButtonElement>('.tour-next');
  if (previous) previous.disabled = state.tourStep === 0;
  if (next) next.textContent = state.tourStep === total - 1 ? 'Concluir' : 'Próximo';
}

// O passo do gerador precisa do modal real aberto para poder iluminá-lo;
// sair desse passo (voltar, concluir ou Esc) fecha o modal de novo.
function syncTourModal(previous: TourStep | null, step: TourStep): void {
  const wanted = step.open === 'config';
  const had = previous?.open === 'config';
  if (had && !wanted) closeConfigModal();
  if (wanted && configModal.hidden) {
    openConfigModal(document.querySelector<HTMLElement>('.heading-actions [data-action="open-config"]'));
  }
}

function showTourStep(index: number): void {
  const steps = TOUR_STEPS;
  const clamped = Math.max(0, Math.min(index, steps.length - 1));
  const step = steps[clamped];
  const previous = state.tourStep !== null ? steps[state.tourStep] ?? null : null;
  state.tourStep = clamped;
  if (state.view !== step.view) {
    state.view = step.view;
    state.selectedId = null;
    state.preview = false;
    render();
  }
  syncTourModal(previous, step);
  renderTour();
  const target = document.querySelector<HTMLElement>(step.target);
  if (target) ensureTourVisible(target);
  positionTour();
  if (target) tourOverlay?.querySelector<HTMLButtonElement>('.tour-next')?.focus({ preventScroll: true });
}

function startTour(): void {
  if (state.tourStep !== null) return;
  tourPreviousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  tourScrollLocked = true;
  showTourStep(0);
}

function endTour(): void {
  if (state.tourStep === null) return;
  const step = TOUR_STEPS[state.tourStep];
  state.tourStep = null;
  tourScrollLocked = false;
  if (step?.open === 'config') closeConfigModal();
  tourOverlay?.remove();
  tourOverlay = null;
  tourPreviousFocus?.focus({ preventScroll: true });
  tourPreviousFocus = null;
}

// Com o tour aberto o documento não rola: o recorte foi medido contra a
// posição atual e qualquer rolagem externa o deslocaria do elemento real.
function blockTourScroll(event: Event): void {
  if (!tourScrollLocked) return;
  event.preventDefault();
}

document.addEventListener('wheel', blockTourScroll, { passive: false });
document.addEventListener('touchmove', blockTourScroll, { passive: false });

document.addEventListener('keydown', (event) => {
  if (state.tourStep === null) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    endTour();
    return;
  }
  if (event.key === 'Tab' && tourOverlay) {
    // Foco preso no balão, mesmo padrão do modal de configuração.
    const focusable = [...tourOverlay.querySelectorAll<HTMLElement>('button:not([disabled])')]
      .filter((element) => element.getClientRects().length > 0);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !tourOverlay.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !tourOverlay.contains(active))) {
      event.preventDefault();
      first.focus();
    }
    return;
  }
  // Teclas de rolagem também mudariam a posição do recorte.
  if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(event.key)) event.preventDefault();
});

/* ------------------------------------------------------------
   Gerador de configuração (allowlist.json)

   Monta no navegador o mesmo contrato validado por
   monitoracao/scripts/validate-config.ts e por
   schemas/allowlist.schema.json. Nada é enviado para fora da
   página: o arquivo só sai quando o usuário pede o download.
   ------------------------------------------------------------ */

const configModal = requireElement<HTMLElement>('#config-modal');
const configDialog = requireElement<HTMLElement>('#config-dialog');
const configForm = requireElement<HTMLFormElement>('#config-form');
const configName = requireElement<HTMLInputElement>('#cfg-name');
const configUrl = requireElement<HTMLInputElement>('#cfg-url');
const configUrlFeedback = requireElement<HTMLElement>('#cfg-url-feedback');
const configCriticality = requireElement<HTMLSelectElement>('#cfg-criticality');
const configKey = requireElement<HTMLSelectElement>('#cfg-key');
const configButtonText = requireElement<HTMLInputElement>('#cfg-button-text');
const configCanvas = requireElement<HTMLInputElement>('#cfg-canvas');
const configIframe = requireElement<HTMLInputElement>('#cfg-iframe');
const configJson = requireElement<HTMLElement>('#config-json');
const configErrors = requireElement<HTMLElement>('#config-errors');
const configStatus = requireElement<HTMLElement>('#config-status');
const configDownload = requireElement<HTMLButtonElement>('#config-download');
const configCopy = requireElement<HTMLButtonElement>('#config-copy');
const configCommandBash = requireElement<HTMLElement>('#config-command-bash');
const configCommandPowerShell = requireElement<HTMLElement>('#config-command-powershell');

// Os contrato e validações da allowlist vêm de onboarding.ts (mesmas regras de
// monitoracao/lib/allowlist.ts), compartilhados com o assistente guiado.
const COMMAND_PLACEHOLDER = '# preencha a URL para ver o comando com a origem';

interface ConfigDraftResult {
  draft: ConfigDraft | null;
  errors: string[];
  parsed: ConfigUrlResult;
}

function readConfigDraft(): ConfigDraftResult {
  const errors: string[] = [];
  const name = configName.value.trim();
  if (!name) errors.push('Informe o nome da aplicação / simulador.');
  else if (name.length > 300) errors.push('O nome pode ter no máximo 300 caracteres.');

  const parsed = parseConfigUrl(configUrl.value);
  if (!parsed.ok) errors.push(parsed.error);

  const startButtonText = configButtonText.value.trim();
  if (startButtonText.length > 100) errors.push('O texto do botão pode ter no máximo 100 caracteres.');

  const key = configKey.value;
  if (key && !CONFIG_KEY_RE.test(key)) errors.push('A tecla selecionada não é aceita pelo contrato.');

  const criticality = configCriticality.value;
  if (!CONFIG_CRITICALITIES.includes(criticality)) {
    errors.push('Selecione uma criticidade válida (alta, media ou baixa).');
  }

  const draft: ConfigDraft | null = errors.length === 0 && parsed.ok
    ? {
      name,
      target: parsed.target,
      criticality,
      requireCanvas: configCanvas.checked,
      requireIframe: configIframe.checked,
      startButtonText,
      key,
    }
    : null;

  return { draft, errors, parsed };
}

function renderMonitorCommands(target: ConfigTarget | null): void {
  if (!target) {
    configCommandBash.textContent = COMMAND_PLACEHOLDER;
    configCommandPowerShell.textContent = COMMAND_PLACEHOLDER;
    return;
  }
  configCommandBash.textContent = [
    'cd monitoracao',
    'npx tsx scripts/validate-config.ts --mode live',
    `${target.local ? 'SIMUWATCH_MONITOR_LOCAL_HTTP=true ' : ''}SIMUWATCH_MONITOR_BASE_URL="${target.origin}" SIMUWATCH_MONITOR_LIVE_ENABLED=true npm run monitor:live`,
    '# resultado: monitoracao/out/live-report.json',
  ].join('\n');
  configCommandPowerShell.textContent = [
    'cd monitoracao',
    'npx tsx scripts/validate-config.ts --mode live',
    ...(target.local ? ['$env:SIMUWATCH_MONITOR_LOCAL_HTTP = "true"'] : []),
    `$env:SIMUWATCH_MONITOR_BASE_URL = "${target.origin}"`,
    '$env:SIMUWATCH_MONITOR_LIVE_ENABLED = "true"',
    'npm run monitor:live',
    '# resultado: monitoracao/out/live-report.json',
  ].join('\n');
}

function setFieldInvalid(input: HTMLElement, invalid: boolean): void {
  input.closest('.config-field')?.classList.toggle('is-invalid', invalid);
}

function updateConfigPreview(): void {
  const { draft, errors, parsed } = readConfigDraft();

  setFieldInvalid(configUrl, !parsed.ok && configUrl.value.trim().length > 0);
  setFieldInvalid(configName, false);

  if (parsed.ok) {
    const { host, path, local } = parsed.target;
    configUrlFeedback.innerHTML = `Host: <code>${escapeHtml(host)}</code> · Rota: <code>${escapeHtml(path)}</code>${local ? ' · alvo local (loopback)' : ''}`;
    configUrlFeedback.classList.remove('is-invalid');
  } else {
    configUrlFeedback.textContent = parsed.error;
    configUrlFeedback.classList.add('is-invalid');
  }
  renderMonitorCommands(parsed.ok ? parsed.target : null);

  if (!draft) {
    configJson.hidden = true;
    configJson.textContent = '';
    configErrors.hidden = false;
    configErrors.innerHTML = `<strong>Complete os campos para gerar o JSON</strong><ul>${errors.map((error) => `<li>${escapeHtml(error)}</li>`).join('')}</ul>`;
    configStatus.textContent = 'AGUARDANDO PREENCHIMENTO';
    configStatus.className = 'panel-stamp config-stamp config-stamp-pending';
    configDownload.disabled = true;
    configCopy.disabled = true;
    return;
  }

  configErrors.hidden = true;
  configErrors.textContent = '';
  configJson.hidden = false;
  configJson.textContent = JSON.stringify(buildAllowlistConfig(draft), null, 2);
  configStatus.textContent = 'JSON VÁLIDO';
  configStatus.className = 'panel-stamp config-stamp config-stamp-ok';
  configDownload.disabled = false;
  configCopy.disabled = false;
}

let configTrigger: HTMLElement | null = null;

function openConfigModal(trigger: HTMLElement | null): void {
  configTrigger = trigger;
  configModal.hidden = false;
  document.body.classList.add('modal-open');
  updateConfigPreview();
  configDialog.focus();
}

function closeConfigModal(): void {
  if (configModal.hidden) return;
  configModal.hidden = true;
  document.body.classList.remove('modal-open');
  configTrigger?.focus();
  configTrigger = null;
}

const copyTimers = new WeakMap<HTMLButtonElement, ReturnType<typeof setTimeout>>();

function flashCopied(button: HTMLButtonElement, label = 'Copiado!'): void {
  const original = button.dataset.originalLabel ?? button.textContent ?? '';
  button.dataset.originalLabel = original;
  button.textContent = label;
  button.classList.add('is-copied');
  const previous = copyTimers.get(button);
  if (previous) clearTimeout(previous);
  copyTimers.set(button, setTimeout(() => {
    button.textContent = button.dataset.originalLabel ?? original;
    button.classList.remove('is-copied');
  }, 1800));
}

// Clipboard direto com fallback para contextos sem API segura (file://).
async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Continua no fallback: sem permissão o textarea ainda copia.
  }
  try {
    const helper = document.createElement('textarea');
    helper.value = text;
    helper.readOnly = true;
    helper.className = 'visually-hidden';
    document.body.appendChild(helper);
    helper.select();
    const copied = document.execCommand('copy');
    helper.remove();
    return copied;
  } catch {
    return false;
  }
}

function downloadAllowlist(json: string): void {
  const blob = new Blob([`${json}\n`], { type: 'application/json;charset=utf-8' });
  const href = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = href;
  anchor.download = 'allowlist.json';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
  notify('allowlist.json gerado. Coloque o arquivo em monitoracao/config/.');
}

/* ------------------------------------------------------------
   Assistente guiado de onboarding (fase 2)

   Fluxo em 3 passos: URL do domínio → prova pública de
   propriedade (DNS TXT ou arquivo HTTPS) → allowlist gerada.
   O createOnboardingFlow só libera a allowlist depois que a
   prova do domínio informado é confirmada (RF-9..RF-12).
   ------------------------------------------------------------ */

const onboardingModal = requireElement<HTMLElement>('#onboarding-modal');
const onboardingDialog = requireElement<HTMLElement>('#onboarding-dialog');
const onboardingForm = requireElement<HTMLFormElement>('#onboarding-form');
const onboardingName = requireElement<HTMLInputElement>('#ob-name');
const onboardingUrl = requireElement<HTMLInputElement>('#ob-url');
const onboardingCriticality = requireElement<HTMLSelectElement>('#ob-criticality');
const onboardingKey = requireElement<HTMLSelectElement>('#ob-key');
const onboardingButtonText = requireElement<HTMLInputElement>('#ob-button-text');
const onboardingCanvas = requireElement<HTMLInputElement>('#ob-canvas');
const onboardingIframe = requireElement<HTMLInputElement>('#ob-iframe');
const onboardingErrors = requireElement<HTMLElement>('#onboarding-errors');
const onboardingProofSection = requireElement<HTMLElement>('#onboarding-proof');
const onboardingProofDomain = requireElement<HTMLElement>('#ob-proof-domain');
const onboardingTxtName = requireElement<HTMLElement>('#ob-proof-txt-name');
const onboardingTxtValue = requireElement<HTMLElement>('#ob-proof-txt-value');
const onboardingFileUrl = requireElement<HTMLElement>('#ob-proof-file-url');
const onboardingFileContent = requireElement<HTMLElement>('#ob-proof-file-content');
const onboardingVerify = requireElement<HTMLButtonElement>('#onboarding-verify');
const onboardingProofStatus = requireElement<HTMLElement>('#onboarding-proof-status');
const onboardingResult = requireElement<HTMLElement>('#onboarding-allowlist');
const onboardingJson = requireElement<HTMLElement>('#onboarding-json');
const onboardingDownload = requireElement<HTMLButtonElement>('#onboarding-download');
const onboardingCopy = requireElement<HTMLButtonElement>('#onboarding-copy');
const onboardingApprovedDomain = requireElement<HTMLElement>('#onboarding-approved-domain');
const onboardingStepItems = [...onboardingModal.querySelectorAll<HTMLElement>('[data-onboarding-step]')];
const onboardingFlow = createOnboardingFlow();
let onboardingTrigger: HTMLElement | null = null;

const ONBOARDING_STEP_ORDER = ['domain', 'proof', 'allowlist'] as const;

function renderOnboarding(state = onboardingFlow.getState()): void {
  const stepIndex = ONBOARDING_STEP_ORDER.indexOf(state.step);
  onboardingStepItems.forEach((item, index) => {
    const step = item.dataset.onboardingStep;
    item.classList.toggle('is-active', step === state.step);
    item.classList.toggle('is-done', index < stepIndex);
    if (step === state.step) item.setAttribute('aria-current', 'step');
    else item.removeAttribute('aria-current');
  });

  if (state.instructions) {
    onboardingProofDomain.textContent = state.instructions.domain;
    onboardingTxtName.textContent = state.instructions.txtName;
    onboardingTxtValue.textContent = state.instructions.txtValue;
    onboardingFileUrl.textContent = state.instructions.fileUrl;
    onboardingFileContent.textContent = state.instructions.fileContent;
  }

  onboardingErrors.hidden = state.errors.length === 0;
  onboardingErrors.innerHTML = state.errors.length
    ? `<strong>Revise os passos antes de continuar</strong><ul>${state.errors.map((error) => `<li>${escapeHtml(error)}</li>`).join('')}</ul>`
    : '';

  const inDomain = state.step === 'domain';
  const inProof = state.step === 'proof';
  const inAllowlist = state.step === 'allowlist' && Boolean(state.allowlist);
  onboardingForm.hidden = !inDomain;
  onboardingProofSection.hidden = !inProof;
  onboardingResult.hidden = !inAllowlist;

  if (inProof) {
    onboardingProofStatus.textContent = state.errors.length
      ? 'Prova não confirmada. Publique a prova e tente novamente.'
      : 'Aguardando verificação pública.';
    onboardingVerify.disabled = false;
  }

  if (inAllowlist && state.allowlist) {
    onboardingJson.textContent = JSON.stringify(state.allowlist, null, 2);
    onboardingDownload.disabled = false;
    onboardingCopy.disabled = false;
    onboardingApprovedDomain.textContent = state.domain ?? '';
  } else {
    onboardingJson.textContent = '';
    onboardingDownload.disabled = true;
    onboardingCopy.disabled = true;
    onboardingApprovedDomain.textContent = '';
  }
}

function openOnboardingModal(trigger: HTMLElement | null): void {
  onboardingTrigger = trigger;
  onboardingModal.hidden = false;
  document.body.classList.add('modal-open');
  renderOnboarding();
  onboardingDialog.focus();
}

function closeOnboardingModal(): void {
  if (onboardingModal.hidden) return;
  onboardingModal.hidden = true;
  if (configModal.hidden) document.body.classList.remove('modal-open');
  onboardingTrigger?.focus();
  onboardingTrigger = null;
}

async function verifyOnboardingProof(): Promise<void> {
  const current = onboardingFlow.getState();
  if (current.step !== 'proof') return;
  onboardingVerify.disabled = true;
  onboardingProofStatus.textContent = 'Consultando DNS TXT e arquivo HTTPS do domínio...';
  try {
    const state = await onboardingFlow.verifyProof();
    renderOnboarding(state);
    if (state.step === 'allowlist') {
      notify('Prova de domínio aprovada. Allowlist gerada para revisão.');
      onboardingDialog.focus();
    } else {
      onboardingVerify.focus();
    }
  } finally {
    onboardingVerify.disabled = false;
  }
}

function restartOnboarding(): void {
  onboardingFlow.reset();
  onboardingForm.reset();
  renderOnboarding();
  onboardingName.focus();
}

/* ------------------------------------------------------------
   Exportação de PDF (1.1.0)

   O painel é estático: o "Exportar PDF" abre a vista de impressão
   dedicada (renderPrintView) e dispara a rotina de impressão do
   próprio navegador (window.print), que é quem gera o arquivo
   ("Salvar como PDF"). Nada é enviado para fora da página e
   nenhum dado novo é criado — o PDF é uma derivação visual do
   resultado já exibido, que continua sob schemaVersion 1.0.0.
   ------------------------------------------------------------ */

const IMAGE_WAIT_TIMEOUT_MS = 4000;

// Espera as evidências terminarem de carregar para que os screenshots
// não saiam em branco na impressão. Imagem que falha ou demora além do
// tempo limite não trava a exportação.
async function waitForImages(timeoutMs = IMAGE_WAIT_TIMEOUT_MS): Promise<void> {
  const pending = [...document.images].filter((image) => !image.complete);
  await Promise.all(pending.map((image) => new Promise<void>((resolve) => {
    const done = (): void => resolve();
    image.addEventListener('load', done, { once: true });
    image.addEventListener('error', done, { once: true });
    setTimeout(done, timeoutMs);
  })));
}

async function printReportPreview(): Promise<void> {
  if (typeof window.print !== 'function') {
    notify('A impressão não está disponível neste navegador.', 'error');
    return;
  }
  await waitForImages();
  window.print();
}

async function exportReportPdf(): Promise<void> {
  if (typeof window.print !== 'function') {
    notify('A impressão não está disponível neste navegador.', 'error');
    return;
  }
  enterPrintPreview();
  await waitForImages();
  notify('Na janela que abrir, escolha "Salvar como PDF".');
  window.print();
}

async function importFile(file: File | undefined): Promise<void> {
  if (!file) return;
  if (!file.name.toLowerCase().endsWith('.json') && file.type !== 'application/json') {
    notify('Selecione um relatório Playwright ou resultado normalizado .json.', 'error');
    return;
  }
  if (file.size > 10 * 1024 * 1024) {
    notify('O arquivo excede o limite local de 10 MB.', 'error');
    return;
  }
  try {
    const json: unknown = JSON.parse(await file.text());
    if (validateMonitorPayload(json).ok) {
      const adapted = adaptMonitorResult(json, CATALOG);
      adapted.metadata.fileName = file.name;
      state.imported = adapted;
      state.source = 'monitor';
      state.monitorView = 'imported';
      notify(`Resultado normalizado importado nesta sessão: ${file.name}`);
    } else {
      const parsed = parsePlaywrightReport(json, CATALOG);
      parsed.metadata.fileName = file.name;
      state.imported = parsed;
      state.source = 'imported';
      state.monitorView = 'imported';
      notify(`Relatório Playwright importado nesta sessão: ${file.name}`);
    }
    state.selectedId = null;
    state.preview = false;
    state.status = 'all';
    render();
  } catch (error) {
    notify(error instanceof SyntaxError ? 'O JSON não pôde ser lido. Confira a sintaxe do arquivo.' : errorText(error), 'error');
  } finally {
    fileInput.value = '';
  }
}

function viewFrom(target: HTMLElement | null): boolean {
  const view = target?.dataset?.view as ViewName | undefined;
  if (!view || !(view in TITLES)) return false;
  state.view = view;
  render();
  document.querySelector('#main-content')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  return true;
}

document.body.addEventListener('click', async (event) => {
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return;
  const viewTarget = target.closest<HTMLElement>('[data-view]');
  if (viewTarget && viewFrom(viewTarget)) return;

  const actionTarget = target.closest<HTMLElement>('[data-action]');
  if (!actionTarget) return;
  const { action, id } = actionTarget.dataset;

  if (action === 'open-import') {
    fileInput.click();
  } else if (action === 'open-onboarding') {
    openOnboardingModal(actionTarget);
  } else if (action === 'close-onboarding') {
    closeOnboardingModal();
  } else if (action === 'onboarding-verify') {
    await verifyOnboardingProof();
  } else if (action === 'onboarding-back') {
    const state = onboardingFlow.backToDomain();
    renderOnboarding(state);
    onboardingName.focus();
  } else if (action === 'onboarding-copy-field') {
    const instructions = onboardingFlow.getState().instructions;
    const field = actionTarget.dataset.field as keyof typeof instructions | undefined;
    const value = instructions && field && field in instructions ? String(instructions[field]) : '';
    if (value && await copyTextToClipboard(value)) {
      flashCopied(actionTarget as HTMLButtonElement);
    } else {
      notify('Não foi possível copiar. Selecione o valor exibido.', 'error');
    }
  } else if (action === 'onboarding-download') {
    const json = onboardingJson.textContent ?? '';
    if (onboardingDownload.disabled || !json) {
      notify('Conclua a prova de domínio para gerar o allowlist.json.', 'error');
    } else {
      downloadAllowlist(json);
    }
  } else if (action === 'onboarding-copy') {
    const json = onboardingJson.textContent ?? '';
    if (onboardingCopy.disabled || !json) {
      notify('Conclua a prova de domínio para gerar o allowlist.json.', 'error');
    } else if (await copyTextToClipboard(json)) {
      flashCopied(onboardingCopy);
    } else {
      notify('Não foi possível copiar. Selecione o JSON exibido na tela.', 'error');
    }
  } else if (action === 'onboarding-restart') {
    restartOnboarding();
  } else if (action === 'open-config') {
    openConfigModal(actionTarget);
  } else if (action === 'close-config') {
    closeConfigModal();
  } else if (action === 'download-config') {
    const json = configJson.textContent ?? '';
    if (configDownload.disabled || !json) {
      notify('Preencha o formulário para gerar o allowlist.json.', 'error');
    } else {
      downloadAllowlist(json);
    }
  } else if (action === 'copy-config') {
    const json = configJson.textContent ?? '';
    if (configCopy.disabled || !json) {
      notify('Preencha o formulário para gerar o allowlist.json.', 'error');
    } else if (await copyTextToClipboard(json)) {
      flashCopied(configCopy);
    } else {
      notify('Não foi possível copiar. Selecione o JSON exibido na tela.', 'error');
    }
  } else if (action === 'copy-command') {
    const command = actionTarget.dataset.command === 'powershell' ? configCommandPowerShell : configCommandBash;
    if (await copyTextToClipboard(command.textContent ?? '')) {
      flashCopied(actionTarget as HTMLButtonElement);
    } else {
      notify('Não foi possível copiar o comando automaticamente.', 'error');
    }
  } else if (action === 'export-pdf') {
    await exportReportPdf();
  } else if (action === 'print-again') {
    await printReportPreview();
  } else if (action === 'back-to-panel') {
    exitPrintPreview();
  } else if (action === 'start-tour') {
    startTour();
  } else if (action === 'tour-next') {
    if (state.tourStep === null) return;
    if (state.tourStep === TOUR_STEPS.length - 1) {
      endTour();
      notify('Tour concluído. Reveja quando quiser pelo botão Fazer tour na vista Guia.');
    } else {
      showTourStep(state.tourStep + 1);
    }
  } else if (action === 'tour-prev') {
    if (state.tourStep !== null) showTourStep(state.tourStep - 1);
  } else if (action === 'tour-close') {
    endTour();
  } else if (action === 'reload-monitor') {
    await loadMonitorData({ manual: true });
  } else if (action === 'use-live' || action === 'use-monitor') {
    if (!state.monitor) {
      notify('Nenhuma execução real válida está carregada.', 'error');
    } else {
      state.imported = state.monitor;
      state.source = 'monitor';
      state.monitorView = 'automatic';
      state.selectedId = null;
      state.preview = false;
      state.status = 'all';
      render();
      notify('Execução real mais recente exibida.');
    }
  } else if (action === 'use-mock') {
    await loadDemoScenarios();
  } else if (action === 'detail') {
    state.view = 'inventory';
    state.selectedId = id ?? null;
    state.preview = false;
    render();
    document.querySelector('#simulator-detail')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } else if (action === 'close-detail') {
    state.selectedId = null;
    state.preview = false;
    render();
  } else if (action === 'preview') {
    state.preview = !state.preview;
    render();
  } else if (action === 'close-preview') {
    state.preview = false;
    render();
  } else if (action === 'runbook') {
    state.runbookId = id ?? state.runbookId;
    render();
  } else if (action === 'copy-route') {
    const route = actionTarget.dataset.route ?? '';
    try {
      await navigator.clipboard.writeText(route);
      notify('URL copiada.');
    } catch {
      notify('Não foi possível copiar automaticamente. Selecione a URL exibida.', 'error');
    }
  }
});

fileInput.addEventListener('change', () => importFile(fileInput.files?.[0]));

/* Modal do gerador de allowlist: pré-visualização em tempo real, fechamento
   por Esc ou clique fora, e foco preso enquanto o dialog está aberto. */
configForm.addEventListener('submit', (event) => event.preventDefault());
configForm.addEventListener('input', updateConfigPreview);
configForm.addEventListener('change', updateConfigPreview);

configModal.addEventListener('click', (event) => {
  if (event.target === configModal) closeConfigModal();
});

onboardingForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const state = onboardingFlow.submitInput({
    name: onboardingName.value,
    url: onboardingUrl.value,
    criticality: onboardingCriticality.value,
    requireCanvas: onboardingCanvas.checked,
    requireIframe: onboardingIframe.checked,
    startButtonText: onboardingButtonText.value,
    key: onboardingKey.value,
  });
  renderOnboarding(state);
  if (state.step === 'proof') onboardingVerify.focus();
});

onboardingModal.addEventListener('click', (event) => {
  if (event.target === onboardingModal) closeOnboardingModal();
});

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || state.tourStep !== null) return;
  if (!onboardingModal.hidden) {
    event.preventDefault();
    closeOnboardingModal();
    return;
  }
  if (!configModal.hidden) {
    event.preventDefault();
    closeConfigModal();
  }
});

configDialog.addEventListener('keydown', (event) => {
  if (event.key !== 'Tab') return;
  const focusable = [...configDialog.querySelectorAll<HTMLElement>(
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
  )].filter((element) => element.getClientRects().length > 0);
  if (!focusable.length) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  const active = document.activeElement;
  if (event.shiftKey && (active === first || active === configDialog)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
  }
});

onboardingDialog.addEventListener('keydown', (event) => {
  if (event.key !== 'Tab') return;
  const focusable = [...onboardingDialog.querySelectorAll<HTMLElement>(
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
  )].filter((element) => element.getClientRects().length > 0);
  if (!focusable.length) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  const active = document.activeElement;
  if (event.shiftKey && (active === first || active === onboardingDialog)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
  }
});

app.addEventListener('input', (event) => {
  const target = event.target as HTMLInputElement;
  if (!target || target.id !== 'search-filter') return;
  const cursor = target.selectionStart;
  state.query = target.value;
  render();
  const replacement = document.querySelector<HTMLInputElement>('#search-filter');
  replacement?.focus();
  if (cursor !== null && replacement) replacement.setSelectionRange(cursor, cursor);
});

app.addEventListener('change', (event) => {
  const target = event.target as HTMLSelectElement | null;
  if (!target) return;
  if (target.id === 'category-filter') state.category = target.value;
  if (target.id === 'status-filter') state.status = target.value;
  if (target.id === 'coverage-filter') state.coverage = target.value;
  if (['category-filter', 'status-filter', 'coverage-filter'].includes(target.id)) render();
});

app.addEventListener('dragover', (event) => {
  const dragEvent = event as DragEvent;
  if (!dragEvent.dataTransfer?.types.includes('Files')) return;
  dragEvent.preventDefault();
  dragEvent.dataTransfer.dropEffect = 'copy';
  const target = dragEvent.target instanceof Element ? dragEvent.target : null;
  target?.closest('.source-banner')?.classList.add('is-drop-target');
});

app.addEventListener('dragleave', (event) => {
  const dragEvent = event as DragEvent;
  const target = dragEvent.target instanceof Element ? dragEvent.target : null;
  const banner = target?.closest('.source-banner');
  if (!banner) return;
  const related = dragEvent.relatedTarget as Node | null;
  if (related && banner.contains(related)) return;
  banner.classList.remove('is-drop-target');
});

app.addEventListener('drop', (event) => {
  const dragEvent = event as DragEvent;
  const files = dragEvent.dataTransfer?.files;
  if (!files?.length) return;
  dragEvent.preventDefault();
  app.querySelector('.source-banner')?.classList.remove('is-drop-target');
  importFile(files[0]);
});

// Evidência registrada na execução mas não publicada na origem (no Pages não
// existe monitoracao/out/): o navegador falharia com ícone de imagem quebrada.
// O aviso honesto substitui o elemento que falhou; o listener fica no app para
// sobreviver aos re-renders, que trocam os filhos por inteiro.
app.addEventListener('error', (event) => {
  const target = event.target;
  if (!(target instanceof HTMLImageElement)) return;
  const link = target.closest('a.execution-image-link, a.evidence-image-link');
  if (link) {
    const notice = document.createElement('div');
    notice.className = 'evidence-unavailable';
    notice.textContent = 'Captura não publicada nesta origem.';
    link.replaceWith(notice);
    return;
  }
  if (target.classList.contains('report-evidence')) {
    const notice = document.createElement('p');
    notice.className = 'report-evidence-missing';
    notice.textContent = 'Captura não publicada nesta origem.';
    target.replaceWith(notice);
  }
}, true);

async function fetchDashboardJson(relativePath: string, name: string): Promise<unknown> {
  let response: Response;
  try {
    const url = new URL(`${relativePath}?t=${Date.now()}`, document.baseURI);
    response = await fetch(url, { cache: 'no-store', headers: { 'cache-control': 'no-cache' } });
  } catch {
    throw new Error(`Falha de rede ao carregar ${name}.`);
  }
  if (!response.ok) {
    const error = new Error(`HTTP ${response.status} ao carregar ${name}.`) as Error & { status?: number };
    error.status = response.status;
    throw error;
  }
  const raw = await response.text();
  if (raw.length > MAX_MONITOR_BYTES) throw new Error(`${name} excede o limite de 5 MB.`);
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error(`JSON inválido em ${name}.`);
  }
}

function fetchMonitorJson(name: string): Promise<unknown> {
  return fetchDashboardJson(`${MONITOR_DATA_BASE}${name}`, name);
}

async function loadDemoScenarios(): Promise<void> {
  if (!state.demoScenarios) {
    try {
      const payload = await fetchDashboardJson(DEMO_SCENARIOS_PATH, 'demo-scenarios.json');
      const validation = validateMonitorPayload(payload);
      if (!validation.ok || !('target' in (payload as object)) || (payload as any).target?.kind !== 'mock') {
        throw new Error(`demo-scenarios.json inválido: ${validation.errors.slice(0, 3).join('; ') || 'o alvo não é mock local.'}`);
      }
      state.demoScenarios = adaptMonitorResult(payload, CATALOG);
      state.demoScenarios.metadata.fileName = 'demo-scenarios.json';
    } catch (error) {
      notify(`Não foi possível carregar os cenários mock: ${errorText(error)}`, 'error');
      return;
    }
  }

  state.imported = state.demoScenarios;
  state.source = 'monitor';
  state.monitorView = 'mock';
  state.selectedId = null;
  state.preview = false;
  state.status = 'all';
  render();
  notify('Cenários mock carregados. Eles não representam disponibilidade real.');
}

let monitorLoadToken = 0;
interface MonitorLoadOptions {
  manual?: boolean;
  // A recarga automatica preserva filtros, detalhe aberto e preview: ela nao
  // deve interromper o que o usuario esta inspecionando.
  auto?: boolean;
}
async function loadMonitorData({ manual = false, auto = false }: MonitorLoadOptions = {}): Promise<void> {
  const token = ++monitorLoadToken;
  state.monitorState = 'loading';
  state.monitorError = null;
  if (manual) render();

  // O dado publicado em ./monitor-data/ é a fonte viva no GitHub Pages: o
  // workflow o atualiza a cada execução e o deploy o copia para o site.
  // Ele tem prioridade sobre o relatório empacotado no build, que só entra
  // como fallback (página local e builds sem a branch). Na ordem contrária
  // o painel gruda para sempre no snapshot versionado no repositório.
  const [latestOutcome, indexOutcome, slaOutcome] = await Promise.allSettled([
    fetchMonitorJson('latest.json'),
    fetchMonitorJson('index.json'),
    fetchMonitorJson('sla.json'),
  ]);
  if (token !== monitorLoadToken) return;

  state.monitorIndex = null;
  if (indexOutcome.status === 'fulfilled') {
    const validation = validateMonitorIndex(indexOutcome.value);
    if (validation.ok) state.monitorIndex = indexOutcome.value as MonitorIndex;
  }

  if (slaOutcome.status === 'fulfilled') {
    const validation = validateSlaPayload(slaOutcome.value);
    if (validation.ok) {
      try {
        state.sla = adaptSlaPayload(slaOutcome.value);
        state.slaError = null;
      } catch (error) {
        state.sla = null;
        state.slaError = errorText(error);
      }
    } else {
      state.sla = null;
      state.slaError = `O sla.json não segue o contrato: ${validation.errors.slice(0, 3).join('; ')}`;
    }
  } else {
    const error = slaOutcome.reason as { status?: number } | undefined;
    state.sla = null;
    state.slaError = error?.status === 404
      ? 'Nenhum sla.json publicado em ./monitor-data/. Rode build:sla após gerar o histórico.'
      : errorText(slaOutcome.reason);
  }

  // Falha do dado publicado, usada só se nem o publicado nem o empacotado
  // forem aproveitáveis: missing, error ou invalid.
  let publishedFailure: { state: 'missing' | 'error' | 'invalid'; message: string; notify: string } | null = null;
  let publishedPayload: unknown = null;
  if (latestOutcome.status === 'rejected') {
    const error = latestOutcome.reason as { status?: number } | undefined;
    const missing = error?.status === 404;
    const message = missing
      ? 'Nenhum latest.json publicado. O painel permanece demonstrativo até o workflow gerar dados.'
      : errorText(latestOutcome.reason);
    publishedFailure = { state: missing ? 'missing' : 'error', message, notify: message };
  } else {
    const validation = validateMonitorPayload(latestOutcome.value);
    if (validation.ok) {
      publishedPayload = latestOutcome.value;
    } else {
      const message = `O latest.json não segue o contrato: ${validation.errors.slice(0, 3).join('; ')}`;
      publishedFailure = { state: 'invalid', message, notify: 'O arquivo de monitoramento é inválido.' };
    }
  }

  if (publishedPayload !== null) {
    try {
      const adapted = adaptMonitorResult(publishedPayload, CATALOG);
      state.monitor = adapted;
      state.monitorOrigin = 'published';
      state.monitorState = 'ready';
      state.monitorStale = isMonitorStale(adapted.generatedAt);
      state.monitorLoadedAt = new Date().toISOString();
      if (state.source === 'monitor' && state.monitorView === 'automatic') {
        state.imported = adapted;
      } else if (state.source === 'demo') {
        state.imported = adapted;
        state.source = 'monitor';
        state.monitorView = 'automatic';
        state.selectedId = null;
        state.preview = false;
        normalizeStatusFilter();
      }
      render();
      if (manual) {
        notify(state.monitorStale?.stale ? 'Monitoramento atualizado, mas o resultado está desatualizado.' : 'Monitoramento atualizado.');
      }
      return;
    } catch (error) {
      publishedFailure = { state: 'invalid', message: errorText(error), notify: 'Não foi possível adaptar o monitoramento.' };
    }
  }

  // Fallback: o relatório empacotado no build, quando existe e é live.
  const packagedOutcome = await Promise.allSettled([
    fetchDashboardJson(LIVE_REPORT_PATH, 'live-report.json'),
  ]);
  if (token !== monitorLoadToken) return;

  if (packagedOutcome[0].status === 'fulfilled') {
    const packagedPayload = packagedOutcome[0].value;
    const validation = validateMonitorPayload(packagedPayload);
    if (validation.ok && (packagedPayload as any).target?.kind === 'live') {
      try {
        const adapted = adaptMonitorResult(packagedPayload, CATALOG);
        state.monitor = adapted;
        state.monitorOrigin = 'packaged';
        state.monitorIndex = null;
        state.monitorState = 'ready';
        state.monitorError = null;
        state.monitorStale = isMonitorStale(adapted.generatedAt);
        state.monitorLoadedAt = new Date().toISOString();
        if (state.source === 'demo' || (state.source === 'monitor' && state.monitorView === 'automatic')) {
          state.imported = adapted;
          state.source = 'monitor';
          state.monitorView = 'automatic';
          if (!auto) {
            state.selectedId = null;
            state.preview = false;
          }
          normalizeStatusFilter();
        }
        render();
        if (manual) notify(state.monitorStale?.stale ? 'Execução carregada, mas está desatualizada.' : 'Execução real carregada.');
        return;
      } catch (error) {
        state.monitorError = errorText(error);
      }
    }
  }

  // Nada aproveitável: o estado e o aviso vêm do dado publicado, que é a
  // fonte declarada do painel.
  const failure = publishedFailure ?? { state: 'invalid' as const, message: 'Não foi possível carregar o monitoramento.', notify: 'Não foi possível carregar o monitoramento.' };
  state.monitorState = failure.state;
  state.monitorError = failure.message;
  render();
  if (manual) notify(failure.notify, 'error');
}

const MONITOR_REFRESH_MS = 5 * 60_000;

async function autoRefreshMonitor(): Promise<void> {
  const previous = {
    monitorState: state.monitorState,
    monitorError: state.monitorError,
    monitorIndex: state.monitorIndex,
    sla: state.sla,
    slaError: state.slaError,
  };
  await loadMonitorData({ auto: true });
  if (state.monitorState !== 'ready') {
    // Falha transitoria nao apaga o ultimo resultado bom ja exibido.
    state.monitorState = previous.monitorState;
    state.monitorError = previous.monitorError;
    state.monitorIndex = previous.monitorIndex;
    state.sla = previous.sla;
    state.slaError = previous.slaError;
    render();
  } else if (state.sla === null && previous.sla) {
    // O SLA publicado pode falhar enquanto latest.json segue valido.
    state.sla = previous.sla;
    state.slaError = previous.slaError;
    render();
  }
}

function startMonitorAutoRefresh(): void {
  window.setInterval(() => {
    if (document.hidden) return;
    if (state.monitorState !== 'ready' || state.source !== 'monitor' || state.monitorView !== 'automatic') return;
    void autoRefreshMonitor();
  }, MONITOR_REFRESH_MS);
}

function readFiltersFromUrl(): void {
  const params = new URLSearchParams(window.location.search);
  const query = params.get('q');
  if (query) state.query = query.slice(0, 200);
  const category = params.get('category');
  if (category && (category === 'all' || CATEGORIES.includes(category))) state.category = category;
  const status = params.get('status');
  if (status && (status === 'all' || Object.hasOwn(STATUS, status))) state.status = status;
  const coverage = params.get('coverage');
  if (coverage && (coverage === 'all' || COVERAGE_LEVELS.includes(coverage))) state.coverage = coverage;
}

function writeFiltersToUrl(): void {
  const params = new URLSearchParams(window.location.search);
  const sync = (key: string, value: string, fallback: string): void => {
    if (value && value !== fallback) params.set(key, value);
    else params.delete(key);
  };
  sync('q', state.query, '');
  sync('category', state.category, 'all');
  sync('status', state.status, 'all');
  sync('coverage', state.coverage, 'all');
  const search = params.toString();
  const next = `${window.location.pathname}${search ? `?${search}` : ''}${window.location.hash}`;
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (next === current) return;
  try {
    // replaceState evita empilhar uma entrada de historico por tecla digitada.
    window.history.replaceState(null, '', next);
  } catch {
    // Contextos sem historico navegavel (por exemplo file://) seguem sem URL.
  }
}

readFiltersFromUrl();
render();
void loadMonitorData();
startMonitorAutoRefresh();
