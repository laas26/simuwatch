import type { CatalogGame } from './data.js';
import type { CanvasInfo, IframeInfo } from './monitor-adapter.js';

const FAILURE_STATES = new Set(['failed', 'timedOut', 'interrupted']);

interface Counter {
  value: number;
}

interface PlaywrightReport {
  suites?: unknown;
  stats?: Record<string, any> | undefined;
}

interface ReportParts {
  report: PlaywrightReport;
  metadata: Record<string, any>;
  artifacts: any[];
}

export interface ReportAttachment {
  name: string;
  contentType: string;
  path: string;
  url: string;
  href: string;
}

export interface ReportCase {
  title: string;
  file: string;
  project: string;
  status: string;
  duration: number;
  error: string | null;
  coverage: string;
  route: string;
  iframeTitle: string;
  simulatorId: string | null;
  attachments: ReportAttachment[];
}

export interface ReportSimulator {
  status: string;
  coverage: string;
  cases: ReportCase[];
  evidence: ReportAttachment[];
  route: string | null;
  frameTitle: string | null;
  duration: number;
  lastRun: string;
  error: string | null;
  // Campos presentes apenas no resultado do monitor automatico. O relatorio
  // importado do Playwright nao os declara.
  httpStatus?: number | null;
  iframe?: IframeInfo | null;
  canvas?: CanvasInfo | null;
  interaction?: { executed: boolean; responded: boolean | null; actionsCount?: number } | null;
  tested?: boolean;
  criticality?: string | null;
}

export interface ReportMetadata {
  fileName: string;
  startedAt: string;
  runName: string;
  branch: string;
  commit: string;
  runUrl: string;
}

export interface GlobalArtifact {
  name: string;
  url: string;
  path: string;
}

export interface ParsedReport {
  cases: ReportCase[];
  bySimulator: Map<string, ReportSimulator>;
  unassigned: ReportCase[];
  metadata: ReportMetadata;
  artifacts: GlobalArtifact[];
  stats: Record<string, any>;
}

function isObject(value: unknown): value is Record<string, any> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function validateSuites(suites: unknown, depth = 0, counter: Counter = { value: 0 }): void {
  if (!Array.isArray(suites)) throw new Error('Estrutura incompatível: “suites” precisa ser uma lista.');
  if (depth > 40) throw new Error('O relatório excede a profundidade máxima de suites permitida.');
  for (const suite of suites) {
    if (!isObject(suite)) throw new Error('Estrutura incompatível: cada suite precisa ser um objeto.');
    counter.value += 1;
    if (counter.value > 5000) throw new Error('O relatório excede o limite local de 5.000 suites.');
    if (suite.specs !== undefined) {
      if (!Array.isArray(suite.specs)) throw new Error('Estrutura incompatível: “specs” precisa ser uma lista.');
      for (const spec of suite.specs) {
        if (!isObject(spec)) throw new Error('Estrutura incompatível: cada spec precisa ser um objeto.');
        if (spec.tests !== undefined) {
          if (!Array.isArray(spec.tests)) throw new Error('Estrutura incompatível: “tests” precisa ser uma lista.');
          for (const test of spec.tests) {
            if (!isObject(test)) throw new Error('Estrutura incompatível: cada teste precisa ser um objeto.');
            if (test.results !== undefined) {
              if (!Array.isArray(test.results)) throw new Error('Estrutura incompatível: “results” precisa ser uma lista.');
              if (test.results.some((result: unknown) => !isObject(result))) {
                throw new Error('Estrutura incompatível: cada resultado precisa ser um objeto.');
              }
            }
          }
        }
      }
    }
    if (suite.suites !== undefined) validateSuites(suite.suites, depth + 1, counter);
  }
}

export function normalizeText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('pt-BR')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function reportParts(json: unknown): ReportParts {
  if (!isObject(json)) {
    throw new Error('O arquivo precisa conter um objeto JSON do Playwright.');
  }

  const report: PlaywrightReport = isObject(json.report) ? json.report : json;
  if (!Array.isArray(report.suites)) {
    throw new Error('Formato não reconhecido: era esperado um relatório Playwright com a lista “suites”.');
  }
  validateSuites(report.suites);

  return {
    report,
    metadata: isObject(json.metadata) ? json.metadata : {},
    artifacts: Array.isArray(json.artifacts) ? json.artifacts : [],
  };
}

function annotationValue(test: Record<string, any>, acceptedTypes: string[]): string {
  const annotations: any[] = Array.isArray(test?.annotations) ? test.annotations : [];
  const annotation = annotations.find((item) => acceptedTypes.includes(String(item?.type ?? '').toLowerCase()));
  return typeof annotation?.description === 'string'
    ? annotation.description
    : typeof annotation?.value === 'string'
      ? annotation.value
      : '';
}

function latestStatus(results: any[]): string {
  const last = results.at(-1);
  if (!last || last.status === 'skipped') return 'skipped';
  if (FAILURE_STATES.has(last.status)) return 'failed';
  if (last.status === 'passed' && results.slice(0, -1).some((result) => FAILURE_STATES.has(result.status))) {
    return 'unstable';
  }
  return last.status === 'passed' ? 'passed' : 'skipped';
}

function locateGame(
  spec: Record<string, any>,
  suiteTitles: string[],
  catalog: CatalogGame[],
): CatalogGame | null {
  const haystack = normalizeText([spec?.title, spec?.file, ...suiteTitles].filter(Boolean).join(' '));
  const candidates = catalog.flatMap((game) => [game.name, ...(game.aliases ?? [])]
    .map((value) => ({ game, needle: normalizeText(value) }))
    .filter((candidate) => candidate.needle.length >= 4));
  candidates.sort((a, b) => b.needle.length - a.needle.length);
  return candidates.find(({ needle }) => haystack.includes(needle))?.game ?? null;
}

function cleanAttachments(results: any[]): ReportAttachment[] {
  const seen = new Set<string>();
  return results.flatMap((result) => Array.isArray(result.attachments) ? result.attachments : [])
    .filter((attachment: unknown) => isObject(attachment))
    .map((attachment: Record<string, any>) => ({
      name: String(attachment.name ?? 'Evidência'),
      contentType: String(attachment.contentType ?? ''),
      path: typeof attachment.path === 'string' ? attachment.path : '',
      url: typeof attachment.url === 'string' ? attachment.url : '',
      href: typeof attachment.href === 'string' ? attachment.href : '',
    }))
    .filter((attachment) => {
      const key = `${attachment.name}|${attachment.path}|${attachment.url}|${attachment.href}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

function statusForGame(cases: ReportCase[]): string {
  const statuses = cases.map((item) => item.status);
  if (statuses.includes('failed')) return 'failed';
  if (statuses.includes('unstable')) return 'unstable';
  if (statuses.includes('passed')) return 'passed';
  return 'skipped';
}

export function parsePlaywrightReport(json: unknown, catalog: CatalogGame[]): ParsedReport {
  const { report, metadata, artifacts } = reportParts(json);
  const cases: ReportCase[] = [];
  let visitedSuites = 0;

  function walk(suites: unknown, parentTitles: string[] = [], depth = 0): void {
    if (!Array.isArray(suites)) return;
    if (depth > 40) throw new Error('O relatório excede a profundidade máxima de suites permitida.');
    for (const suite of suites) {
      visitedSuites += 1;
      if (visitedSuites > 5000) throw new Error('O relatório excede o limite local de 5.000 suites.');
      if (!isObject(suite)) continue;
      const suiteTitles = [...parentTitles, suite.title].filter(Boolean) as string[];
      for (const spec of Array.isArray(suite.specs) ? suite.specs : []) {
        if (!isObject(spec)) continue;
        const testEntries = Array.isArray(spec?.tests) ? spec.tests : [];
        for (const test of testEntries) {
          if (!isObject(test)) continue;
          if (cases.length >= 5000) throw new Error('O relatório excede o limite local de 5.000 casos.');
          const results: any[] = Array.isArray(test.results)
            ? test.results.filter((result: unknown) => isObject(result))
            : [];
          const status = latestStatus(results);
          const firstError = results.flatMap((result) => [
            ...(result.error ? [result.error] : []),
            ...(Array.isArray(result.errors) ? result.errors : []),
          ])[0] ?? null;
          const game = locateGame(spec, suiteTitles, catalog);
          const duration = results.reduce((total, result) => total + (Number(result.duration) || 0), 0);
          const rawCoverage = annotationValue(test, ['coverage', 'nivel-cobertura', 'nivel_cobertura']);
          const allowedCoverage = ['Catálogo', 'Iframe', 'Renderização', 'Interação visual', 'Regra do jogo'];
          const coverage = allowedCoverage.find((value) => normalizeText(value) === normalizeText(rawCoverage)) ?? 'Não declarada';
          const route = annotationValue(test, ['route', 'simulator-url', 'simulator_url']);
          const iframeTitle = annotationValue(test, ['iframe-title', 'iframe_title']);

          cases.push({
            title: String(spec.title ?? 'Caso Playwright sem título'),
            file: String(spec.file ?? suite.file ?? ''),
            project: String(test.projectName ?? ''),
            status,
            duration,
            error: firstError,
            coverage,
            route,
            iframeTitle,
            simulatorId: game?.id ?? null,
            attachments: cleanAttachments(results),
          });
        }
      }
      walk(suite.suites, suiteTitles, depth + 1);
    }
  }

  walk(report.suites);

  const bySimulator = new Map<string, ReportSimulator>();
  for (const game of catalog) {
    const gameCases = cases.filter((item) => item.simulatorId === game.id);
    if (!gameCases.length) continue;
    const routeCase = gameCases.find((item) => item.route);
    const iframeCase = gameCases.find((item) => item.iframeTitle);
    bySimulator.set(game.id, {
      status: statusForGame(gameCases),
      coverage: gameCases.find((item) => item.coverage !== 'Não declarada')?.coverage ?? 'Não declarada',
      cases: gameCases,
      evidence: gameCases.flatMap((item) => item.attachments),
      route: routeCase?.route ?? game.route ?? null,
      frameTitle: iframeCase?.iframeTitle ?? game.frameTitle ?? null,
      duration: gameCases.reduce((total, item) => total + item.duration, 0),
      lastRun: metadata.startedAt ?? report.stats?.startTime ?? 'Importado nesta sessão',
      error: gameCases.find((item) => item.error)?.error ?? null,
    });
  }

  const globalArtifacts: GlobalArtifact[] = artifacts.map((item) => ({
    name: String(item?.name ?? 'Artifact'),
    url: typeof item?.url === 'string' && item.url ? item.url : typeof item?.href === 'string' ? item.href : '',
    path: typeof item?.path === 'string' ? item.path : '',
  }));

  return {
    cases,
    bySimulator,
    unassigned: cases.filter((item) => !item.simulatorId),
    metadata: {
      fileName: String(metadata.fileName ?? metadata.filename ?? ''),
      startedAt: String(metadata.startedAt ?? report.stats?.startTime ?? ''),
      runName: String(metadata.runName ?? metadata.workflow ?? ''),
      branch: String(metadata.branch ?? ''),
      commit: String(metadata.commit ?? ''),
      runUrl: String(metadata.runUrl ?? metadata.reportUrl ?? ''),
    },
    artifacts: globalArtifacts,
    stats: isObject(report.stats) ? report.stats : {},
  };
}
