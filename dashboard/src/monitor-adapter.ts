// Adaptador entre o contrato normalizado do SimuWatch (monitor-data)
// e o modelo de linhas usado pela interface já existente.
// Este módulo não faz rede: recebe JSON já lido e devolve dados validados.

import type { CatalogGame } from './data.js';
import type { ReportAttachment, ReportCase } from './parser.js';

export const MONITOR_SCHEMA_VERSION = '1.0.0';
export const STALE_AFTER_HOURS = 12;

const SOURCES = new Set(['automatic', 'imported', 'demo']);
const TARGET_KINDS = new Set(['live', 'mock']);
const STATUSES = new Set(['up', 'degraded', 'down', 'unknown']);
const TRIGGERS = new Set(['schedule', 'workflow_dispatch', 'local']);
const COVERAGE = new Set([
  'Catálogo',
  'Iframe',
  'Renderização',
  'Interação visual',
  'Regra do jogo',
  'Não declarada',
]);
const CHECK_STATUSES = new Set(['pass', 'fail', 'unknown']);
const CANVAS_SOURCES = new Set(['page', 'iframe', 'none']);
const CRITICALITIES = new Set(['alta', 'media', 'baixa']);

const RUN_ID_RE = /^[A-Za-z0-9_-]+$/;
const REPOSITORY_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const COMMIT_RE = /^[0-9a-f]{7,40}$/;
const MONITOR_ID_RE = /^[a-z0-9-]+$/;
const HISTORY_PATH_RE = /^history\/[0-9]{4}\/[0-9]{2}\/[0-9]{2}\/[A-Za-z0-9_-]+\.json$/;

export interface IframeInfo {
  present: boolean;
  visible: boolean;
  src?: string | null;
  title?: string | null;
}

export interface CanvasInfo {
  present: boolean;
  visible: boolean;
  inspectable: boolean;
  plausible: boolean;
  source: string;
  width: number | null;
  height: number | null;
  x?: number | null;
  y?: number | null;
}

export interface MonitorCheck {
  id: string;
  label: string;
  status: string;
  detail: string;
  durationMs: number;
}

export interface MonitorEntry {
  id: string;
  name: string;
  route: string;
  url?: string;
  status: string;
  tested: boolean;
  coverage: string;
  criticality?: string;
  httpStatus: number | null;
  durationMs: number;
  startedAt: string;
  finishedAt: string;
  error?: string | null;
  iframe: IframeInfo;
  canvas: CanvasInfo;
  checks: MonitorCheck[];
  evidence?: { screenshotPath?: string };
  interaction?: { executed: boolean; responded: boolean | null; actionsCount?: number };
}

export interface MonitorSummary {
  total: number;
  tested: number;
  up: number;
  degraded: number;
  down: number;
  unknown: number;
  checks: { pass: number; fail: number; unknown: number };
}

export interface MonitorTarget {
  kind: string;
  baseUrl: string;
}

export interface MonitorRun {
  id: string;
  attempt: number;
  trigger: string;
  repository: string;
  commit: string;
  branch: string;
  workflow: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  url?: string;
}

export interface MonitorResult {
  schemaVersion: string;
  generatedAt: string;
  source: string;
  target: MonitorTarget;
  run: MonitorRun;
  overallStatus: string;
  summary: MonitorSummary;
  monitors: MonitorEntry[];
}

export interface RunEntry {
  runId: string;
  attempt: number;
  generatedAt: string;
  startedAt: string;
  finishedAt: string;
  overallStatus: string;
  source: string;
  target: MonitorTarget;
  summary: MonitorSummary;
  path: string;
  commit: string;
  branch: string;
}

export interface MonitorIndex {
  schemaVersion: string;
  generatedAt: string;
  latest: RunEntry | null;
  runs: RunEntry[];
  retention: { days: number; maxRuns: number };
}

export interface ValidationResult {
  ok: boolean;
  errors: string[];
}

export interface StaleInfo {
  stale: boolean;
  ageHours: number;
  thresholdHours: number;
  reason: string;
}

export interface MonitorSimulator {
  status: string;
  tested: boolean;
  coverage: string;
  criticality: string | null;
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
  checks: MonitorCheck[];
  interaction: MonitorEntry['interaction'] | null;
  monitor: MonitorEntry;
}

export interface AdaptedMonitor {
  kind: 'monitor';
  bySimulator: Map<string, MonitorSimulator>;
  cases: ReportCase[];
  unassigned: MonitorEntry[];
  artifacts: never[];
  monitors: MonitorEntry[];
  target: MonitorTarget;
  run: MonitorRun;
  summary: MonitorSummary;
  overallStatus: string;
  generatedAt: string;
  metadata: {
    fileName: string;
    startedAt: string;
    runName: string;
    branch: string;
    commit: string;
    runUrl: string;
    mode: string;
    runId: string;
    attempt: number;
    generatedAt: string;
    overallStatus: string;
  };
}

function isObject(value: unknown): value is Record<string, any> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isIsoDate(value: unknown): boolean {
  if (typeof value !== 'string' || !value) return false;
  const date = new Date(value);
  return !Number.isNaN(date.getTime());
}

function isHttpUrl(value: unknown, { httpsOnly = false }: { httpsOnly?: boolean } = {}): boolean {
  if (typeof value !== 'string' || !value) return false;
  try {
    const url = new URL(value);
    if (url.username || url.password) return false;
    if (httpsOnly) return url.protocol === 'https:';
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

function isNonNegativeInteger(value: unknown): boolean {
  return Number.isInteger(value) && (value as number) >= 0;
}

function isPositiveInteger(value: unknown): boolean {
  return Number.isInteger(value) && (value as number) >= 1;
}

function push(errors: string[], path: string, message: string): void {
  if (errors.length < 40) errors.push(`${path} ${message}`);
}

function isAllowedBaseUrl(value: unknown): boolean {
  if (!isHttpUrl(value)) return false;
  try {
    const url = new URL(value as string);
    if (url.protocol === 'https:') return true;
    // Loopback HTTP e aceito para o alvo local (execucao de live contra as
    // aplicacoes servidas na propria maquina). Alvos remotos exigem HTTPS.
    return url.protocol === 'http:' && (url.hostname === '127.0.0.1' || url.hostname === 'localhost');
  } catch {
    return false;
  }
}

function validateTarget(target: unknown, errors: string[], path = 'target'): void {
  if (!isObject(target)) {
    push(errors, path, 'precisa ser um objeto.');
    return;
  }
  if (!TARGET_KINDS.has(target.kind)) push(errors, `${path}.kind`, 'invalido.');
  if (!isAllowedBaseUrl(target.baseUrl)) {
    push(errors, `${path}.baseUrl`, 'invalido (alvos remotos exigem HTTPS; loopback 127.0.0.1/localhost e aceito).');
  }
}

function validateSummary(summary: unknown, errors: string[], path = 'summary'): void {
  if (!isObject(summary)) {
    push(errors, path, 'precisa ser um objeto.');
    return;
  }
  for (const field of ['total', 'tested', 'up', 'degraded', 'down', 'unknown']) {
    if (!isNonNegativeInteger(summary[field])) push(errors, `${path}.${field}`, 'precisa ser inteiro >= 0.');
  }
  if (!isObject(summary.checks)) {
    push(errors, `${path}.checks`, 'precisa ser um objeto.');
  } else {
    for (const field of ['pass', 'fail', 'unknown']) {
      if (!isNonNegativeInteger(summary.checks[field])) push(errors, `${path}.checks.${field}`, 'precisa ser inteiro >= 0.');
    }
  }
}

function validateRun(run: unknown, errors: string[], path = 'run'): void {
  if (!isObject(run)) {
    push(errors, path, 'precisa ser um objeto.');
    return;
  }
  if (typeof run.id !== 'string' || !RUN_ID_RE.test(run.id)) push(errors, `${path}.id`, 'invalido.');
  if (!isPositiveInteger(run.attempt)) push(errors, `${path}.attempt`, 'precisa ser inteiro >= 1.');
  if (!TRIGGERS.has(run.trigger)) push(errors, `${path}.trigger`, 'invalido.');
  if (typeof run.repository !== 'string' || !REPOSITORY_RE.test(run.repository)) push(errors, `${path}.repository`, 'invalido.');
  if (typeof run.commit !== 'string' || !COMMIT_RE.test(run.commit)) push(errors, `${path}.commit`, 'invalido.');
  if (typeof run.branch !== 'string' || !run.branch) push(errors, `${path}.branch`, 'ausente.');
  if (typeof run.workflow !== 'string' || !run.workflow) push(errors, `${path}.workflow`, 'ausente.');
  if (!isIsoDate(run.startedAt)) push(errors, `${path}.startedAt`, 'invalido.');
  if (!isIsoDate(run.finishedAt)) push(errors, `${path}.finishedAt`, 'invalido.');
  if (!isNonNegativeInteger(run.durationMs)) push(errors, `${path}.durationMs`, 'precisa ser inteiro >= 0.');
  if (run.url !== undefined && !isHttpUrl(run.url, { httpsOnly: true })) push(errors, `${path}.url`, 'precisa ser HTTPS valido.');
}

function validateIframe(iframe: unknown, errors: string[], path: string): void {
  if (!isObject(iframe)) {
    push(errors, path, 'precisa ser um objeto.');
    return;
  }
  if (typeof iframe.present !== 'boolean') push(errors, `${path}.present`, 'precisa ser booleano.');
  if (typeof iframe.visible !== 'boolean') push(errors, `${path}.visible`, 'precisa ser booleano.');
  if (iframe.src !== undefined && iframe.src !== null && typeof iframe.src !== 'string') push(errors, `${path}.src`, 'precisa ser texto ou nulo.');
  if (iframe.title !== undefined && iframe.title !== null && typeof iframe.title !== 'string') push(errors, `${path}.title`, 'precisa ser texto ou nulo.');
}

function validateCanvas(canvas: unknown, errors: string[], path: string): void {
  if (!isObject(canvas)) {
    push(errors, path, 'precisa ser um objeto.');
    return;
  }
  for (const field of ['present', 'visible', 'inspectable', 'plausible']) {
    if (typeof canvas[field] !== 'boolean') push(errors, `${path}.${field}`, 'precisa ser booleano.');
  }
  if (!CANVAS_SOURCES.has(canvas.source)) push(errors, `${path}.source`, 'invalido.');
  for (const field of ['width', 'height', 'x', 'y']) {
    const value = canvas[field];
    if (value !== undefined && value !== null && (typeof value !== 'number' || !Number.isFinite(value))) {
      push(errors, `${path}.${field}`, 'precisa ser numero ou nulo.');
    }
  }
}

function validateChecks(checks: unknown, errors: string[], path: string): void {
  if (!Array.isArray(checks)) {
    push(errors, path, 'precisa ser uma lista.');
    return;
  }
  if (checks.length > 100) push(errors, path, 'excede o limite de 100 verificacoes.');
  checks.forEach((check, index) => {
    const base = `${path}[${index}]`;
    if (!isObject(check)) {
      push(errors, base, 'precisa ser um objeto.');
      return;
    }
    if (typeof check.id !== 'string' || !MONITOR_ID_RE.test(check.id)) push(errors, `${base}.id`, 'invalido.');
    if (typeof check.label !== 'string' || !check.label) push(errors, `${base}.label`, 'ausente.');
    if (!CHECK_STATUSES.has(check.status)) push(errors, `${base}.status`, 'invalido.');
    if (typeof check.detail !== 'string') push(errors, `${base}.detail`, 'precisa ser texto.');
    if (!isNonNegativeInteger(check.durationMs)) push(errors, `${base}.durationMs`, 'precisa ser inteiro >= 0.');
  });
}

function validateMonitor(monitor: unknown, errors: string[], path: string): void {
  if (!isObject(monitor)) {
    push(errors, path, 'precisa ser um objeto.');
    return;
  }
  if (typeof monitor.id !== 'string' || !MONITOR_ID_RE.test(monitor.id)) push(errors, `${path}.id`, 'invalido.');
  if (typeof monitor.name !== 'string' || !monitor.name) push(errors, `${path}.name`, 'ausente.');
  if (typeof monitor.route !== 'string' || !monitor.route.startsWith('/')) push(errors, `${path}.route`, 'precisa comecar com /.');
  if (monitor.url !== undefined && !isHttpUrl(monitor.url, { httpsOnly: true })) push(errors, `${path}.url`, 'precisa ser HTTPS valido.');
  if (!STATUSES.has(monitor.status)) push(errors, `${path}.status`, 'invalido.');
  if (typeof monitor.tested !== 'boolean') push(errors, `${path}.tested`, 'precisa ser booleano.');
  if (!COVERAGE.has(monitor.coverage)) push(errors, `${path}.coverage`, 'invalido.');
  if (monitor.criticality !== undefined && !CRITICALITIES.has(monitor.criticality)) {
    push(errors, `${path}.criticality`, 'invalido.');
  }
  if (monitor.httpStatus !== null && !(Number.isInteger(monitor.httpStatus) && monitor.httpStatus >= 100 && monitor.httpStatus <= 599)) {
    push(errors, `${path}.httpStatus`, 'precisa ser inteiro 100-599 ou nulo.');
  }
  if (!isNonNegativeInteger(monitor.durationMs)) push(errors, `${path}.durationMs`, 'precisa ser inteiro >= 0.');
  if (!isIsoDate(monitor.startedAt)) push(errors, `${path}.startedAt`, 'invalido.');
  if (!isIsoDate(monitor.finishedAt)) push(errors, `${path}.finishedAt`, 'invalido.');
  if (monitor.error !== undefined && monitor.error !== null && typeof monitor.error !== 'string') push(errors, `${path}.error`, 'precisa ser texto ou nulo.');
  validateIframe(monitor.iframe, errors, `${path}.iframe`);
  validateCanvas(monitor.canvas, errors, `${path}.canvas`);
  validateChecks(monitor.checks, errors, `${path}.checks`);
  if (monitor.evidence !== undefined) {
    if (!isObject(monitor.evidence)) {
      push(errors, `${path}.evidence`, 'precisa ser um objeto.');
    } else if (monitor.evidence.screenshotPath !== undefined
      && (typeof monitor.evidence.screenshotPath !== 'string'
        || !/^(?:monitoracao\/out\/evidences\/|\.\/public\/evidences\/)[A-Za-z0-9._-]+\.png$/.test(monitor.evidence.screenshotPath))) {
      push(errors, `${path}.evidence.screenshotPath`, 'caminho de screenshot invalido.');
    }
  }
  if (monitor.interaction !== undefined) {
    if (!isObject(monitor.interaction)) {
      push(errors, `${path}.interaction`, 'precisa ser um objeto.');
    } else {
      if (typeof monitor.interaction.executed !== 'boolean') push(errors, `${path}.interaction.executed`, 'precisa ser booleano.');
      if (monitor.interaction.responded !== null && typeof monitor.interaction.responded !== 'boolean') {
        push(errors, `${path}.interaction.responded`, 'precisa ser booleano ou nulo.');
      }
      if (monitor.interaction.actionsCount !== undefined && !isNonNegativeInteger(monitor.interaction.actionsCount)) {
        push(errors, `${path}.interaction.actionsCount`, 'precisa ser inteiro >= 0.');
      }
    }
  }
}

export function validateMonitorPayload(data: unknown): ValidationResult {
  const errors: string[] = [];
  if (!isObject(data)) return { ok: false, errors: ['O arquivo precisa conter um objeto JSON.'] };

  if (data.schemaVersion !== MONITOR_SCHEMA_VERSION) {
    errors.push(`schemaVersion precisa ser "${MONITOR_SCHEMA_VERSION}".`);
  }
  if (!isIsoDate(data.generatedAt)) errors.push('generatedAt invalido.');
  if (!SOURCES.has(data.source)) errors.push('source invalido.');
  validateTarget(data.target, errors);
  validateRun(data.run, errors);
  if (!STATUSES.has(data.overallStatus)) errors.push('overallStatus invalido.');
  validateSummary(data.summary, errors);

  if (!Array.isArray(data.monitors)) {
    errors.push('monitors precisa ser uma lista.');
  } else {
    if (data.monitors.length > 500) errors.push('monitors excede o limite de 500 itens.');
    data.monitors.forEach((monitor, index) => validateMonitor(monitor, errors, `monitors[${index}]`));
  }

  return { ok: errors.length === 0, errors };
}

function validateRunEntry(entry: unknown, errors: string[], path: string): void {
  if (!isObject(entry)) {
    push(errors, path, 'precisa ser um objeto.');
    return;
  }
  if (typeof entry.runId !== 'string' || !RUN_ID_RE.test(entry.runId)) push(errors, `${path}.runId`, 'invalido.');
  if (!isPositiveInteger(entry.attempt)) push(errors, `${path}.attempt`, 'precisa ser inteiro >= 1.');
  if (!isIsoDate(entry.generatedAt)) push(errors, `${path}.generatedAt`, 'invalido.');
  if (!isIsoDate(entry.startedAt)) push(errors, `${path}.startedAt`, 'invalido.');
  if (!isIsoDate(entry.finishedAt)) push(errors, `${path}.finishedAt`, 'invalido.');
  if (!STATUSES.has(entry.overallStatus)) push(errors, `${path}.overallStatus`, 'invalido.');
  if (!SOURCES.has(entry.source)) push(errors, `${path}.source`, 'invalido.');
  validateTarget(entry.target, errors, `${path}.target`);
  validateSummary(entry.summary, errors, `${path}.summary`);
  if (typeof entry.path !== 'string' || !HISTORY_PATH_RE.test(entry.path)) push(errors, `${path}.path`, 'invalido.');
  if (typeof entry.commit !== 'string' || !COMMIT_RE.test(entry.commit)) push(errors, `${path}.commit`, 'invalido.');
  if (typeof entry.branch !== 'string' || !entry.branch) push(errors, `${path}.branch`, 'ausente.');
}

export function validateMonitorIndex(data: unknown): ValidationResult {
  const errors: string[] = [];
  if (!isObject(data)) return { ok: false, errors: ['O indice precisa conter um objeto JSON.'] };

  if (data.schemaVersion !== MONITOR_SCHEMA_VERSION) {
    errors.push(`schemaVersion precisa ser "${MONITOR_SCHEMA_VERSION}".`);
  }
  if (!isIsoDate(data.generatedAt)) errors.push('generatedAt invalido.');

  if (data.latest !== null && data.latest !== undefined) validateRunEntry(data.latest, errors, 'latest');

  if (!Array.isArray(data.runs)) {
    errors.push('runs precisa ser uma lista.');
  } else {
    if (data.runs.length > 5000) errors.push('runs excede o limite de 5000 itens.');
    data.runs.forEach((entry, index) => validateRunEntry(entry, errors, `runs[${index}]`));
  }

  if (!isObject(data.retention)) {
    errors.push('retention precisa ser um objeto.');
  } else {
    if (!isPositiveInteger(data.retention.days)) push(errors, 'retention.days', 'precisa ser inteiro >= 1.');
    if (!isPositiveInteger(data.retention.maxRuns)) push(errors, 'retention.maxRuns', 'precisa ser inteiro >= 1.');
  }

  return { ok: errors.length === 0, errors };
}

export function isMonitorStale(
  generatedAt: unknown,
  nowMs: number = Date.now(),
  thresholdHours: number = STALE_AFTER_HOURS,
): StaleInfo {
  const date = new Date(String(generatedAt));
  if (Number.isNaN(date.getTime())) {
    return { stale: true, ageHours: Infinity, thresholdHours, reason: 'invalid-date' };
  }
  const ageHours = Math.max(0, (nowMs - date.getTime()) / 3_600_000);
  return {
    stale: ageHours > thresholdHours,
    ageHours,
    thresholdHours,
    reason: ageHours > thresholdHours ? 'older-than-threshold' : 'fresh',
  };
}

function checkCase(monitor: MonitorEntry, check: MonitorCheck): ReportCase {
  const status = check.status === 'pass' ? 'passed' : check.status === 'fail' ? 'failed' : 'skipped';
  return {
    title: check.label,
    file: 'Monitoramento sintético',
    project: `SimuWatch · ${monitor.id}`,
    status,
    duration: check.durationMs,
    error: check.status === 'fail' ? check.detail : null,
    coverage: monitor.coverage,
    route: monitor.url ?? monitor.route,
    iframeTitle: monitor.iframe?.title ?? '',
    simulatorId: monitor.id,
    attachments: [],
  };
}

export function adaptMonitorResult(result: unknown, catalog: CatalogGame[]): AdaptedMonitor {
  const validation = validateMonitorPayload(result);
  if (!validation.ok) {
    throw new Error(`Resultado de monitoramento inválido: ${validation.errors.join('; ')}`);
  }

  const payload = result as MonitorResult;
  const gamesById = new Map(catalog.map((game) => [game.id, game]));
  const bySimulator = new Map<string, MonitorSimulator>();
  const cases: ReportCase[] = [];
  const unassigned: MonitorEntry[] = [];

  for (const monitor of payload.monitors) {
    const normalizedName = normalizeCatalogName(monitor.name);
    const game = gamesById.get(monitor.id) ?? catalog.find((candidate) =>
      normalizeCatalogName(candidate.name) === normalizedName
      || candidate.aliases.some((alias) => normalizeCatalogName(alias) === normalizedName));
    if (!game) unassigned.push(monitor);

    const monitorCases = (monitor.checks ?? []).map((check) => checkCase(monitor, check));
    cases.push(...monitorCases);

    bySimulator.set(game?.id ?? monitor.id, {
      status: monitor.status,
      tested: monitor.tested,
      coverage: monitor.coverage,
      criticality: monitor.criticality ?? null,
      cases: monitorCases,
      evidence: monitor.evidence?.screenshotPath
        ? [{
          name: 'Screenshot da execução',
          contentType: 'image/png',
          path: monitor.evidence.screenshotPath,
          url: '',
          href: '',
        }]
        : [],
      route: monitor.url ?? monitor.route,
      frameTitle: monitor.iframe?.title ?? game?.frameTitle ?? null,
      duration: monitor.durationMs,
      lastRun: monitor.finishedAt,
      error: monitor.error ?? null,
      httpStatus: monitor.httpStatus,
      iframe: monitor.iframe,
      canvas: monitor.canvas,
      checks: monitor.checks,
      interaction: monitor.interaction ?? null,
      monitor,
    });
  }

  return {
    kind: 'monitor',
    bySimulator,
    cases,
    unassigned,
    artifacts: [],
    monitors: payload.monitors,
    target: payload.target,
    run: payload.run,
    summary: payload.summary,
    overallStatus: payload.overallStatus,
    generatedAt: payload.generatedAt,
    metadata: {
      fileName: 'monitoramento automático',
      startedAt: payload.run.startedAt,
      runName: payload.run.workflow,
      branch: payload.run.branch,
      commit: payload.run.commit,
      runUrl: payload.run.url ?? '',
      mode: payload.target.kind,
      runId: payload.run.id,
      attempt: payload.run.attempt,
      generatedAt: payload.generatedAt,
      overallStatus: payload.overallStatus,
    },
  };
}

function normalizeCatalogName(value: string): string {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
