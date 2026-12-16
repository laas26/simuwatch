import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import type { Browser, BrowserContext } from '@playwright/test';
import { collectAlerts, dedupeAlerts } from '../lib/alerts.js';
import type { Alert } from '../lib/alerts.js';
import { loadAllowlist, localHttpEnabled, validateAllowlist, validateLiveTargetProof } from '../lib/allowlist.js';
import { checkRoute } from '../lib/checks.js';
import { buildResult, writeJson } from '../lib/normalize.js';
import { syncDashboardReport } from '../lib/dashboard-assets.js';
import { durationSince, nowIso, sanitizeError } from '../lib/time.js';
import type { AllowlistRoute, MonitorResult, MonitorResultEntry, MonitorTarget, Trigger } from '../lib/types.js';
import { sendAlert } from '../lib/webhooks.js';
import type { AlertWebhookConfig } from '../lib/webhooks.js';
import { createMockServer } from '../tests/mock-server.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const monitorDir = path.resolve(here, '..');

interface Args {
  mode: string;
  out: string;
}

interface RunMetadataInput {
  id: string;
  attempt: number;
  trigger: Trigger;
  repository: string;
  commit: string;
  branch: string;
  workflow: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  url?: string;
}

function parseArgs(argv: string[]): Args {
  const args: Args = { mode: process.env.SIMUWATCH_MONITOR_MODE || '', out: 'out/result.json' };
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === '--mode') args.mode = argv[index + 1] ?? '';
    if (argv[index] === '--out') args.out = argv[index + 1] ?? args.out;
  }
  return args;
}

function runMetadata(startedAt: string, finishedAt: string, startedMs: number): RunMetadataInput {
  const runId = process.env.GITHUB_RUN_ID || `local-${startedMs}`;
  const attempt = Math.max(1, Number.parseInt(process.env.GITHUB_RUN_ATTEMPT || '1', 10) || 1);
  const eventName = process.env.GITHUB_EVENT_NAME || '';
  const trigger = eventName === 'schedule'
    ? 'schedule'
    : eventName === 'workflow_dispatch'
      ? 'workflow_dispatch'
      : 'local';
  const repository = process.env.GITHUB_REPOSITORY || 'local/simuwatch';
  const commit = process.env.GITHUB_SHA || '0000000';
  const branch = process.env.GITHUB_REF_NAME || 'local';
  const workflow = process.env.GITHUB_WORKFLOW || 'local-mock';
  const serverUrl = process.env.GITHUB_SERVER_URL || 'https://github.com';
  const hasNumericRunId = /^[0-9]+$/.test(runId);

  return {
    id: runId,
    attempt,
    trigger,
    repository,
    commit,
    branch,
    workflow,
    startedAt,
    finishedAt,
    durationMs: durationSince(startedMs),
    ...(hasNumericRunId ? { url: `${serverUrl}/${repository}/actions/runs/${runId}` } : {}),
  };
}

function unknownMonitor(
  entry: AllowlistRoute,
  error: unknown,
  startedMs: number,
  startedAt: string,
): MonitorResultEntry {
  const detail = sanitizeError(error);
  return {
    id: entry.id,
    name: entry.name,
    route: entry.path,
    ...(entry.criticality ? { criticality: entry.criticality } : {}),
    status: 'unknown',
    tested: false,
    coverage: 'Não declarada',
    httpStatus: null,
    durationMs: durationSince(startedMs),
    startedAt,
    finishedAt: nowIso(),
    error: detail,
    iframe: { present: false, visible: false, src: null, title: null },
    canvas: {
      present: false,
      visible: false,
      inspectable: false,
      plausible: false,
      source: 'none',
      width: null,
      height: null,
      x: null,
      y: null,
    },
    checks: [
      {
        id: 'monitor-run',
        label: 'Execucao do teste',
        status: 'fail',
        detail,
        durationMs: 0,
      },
    ],
  };
}

const DEFAULT_ALERT_WEBHOOKS: AlertWebhookConfig[] = [
  { type: 'slack' },
  { type: 'discord' },
  { type: 'email' },
];

const DEFAULT_ALERT_STATE_FILE = path.join(monitorDir, 'out', 'alert-state.json');

export interface DispatchLiveAlertsOptions {
  config?: AlertWebhookConfig[];
  seen?: Set<string>;
  stateFile?: string;
}

function readAlertState(file: string): Set<string> {
  try {
    if (!fs.existsSync(file)) return new Set();
    const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || !Array.isArray((parsed as { seen?: unknown }).seen)) {
      return new Set();
    }
    const keys = (parsed as { seen: unknown[] }).seen.filter(
      (item): item is string => typeof item === 'string',
    );
    return new Set(keys);
  } catch {
    return new Set();
  }
}

function writeAlertState(file: string, seen: Set<string>): void {
  writeJson(file, { seen: [...seen].sort() });
}

export async function dispatchLiveAlerts(
  result: MonitorResult,
  options: DispatchLiveAlertsOptions = {},
): Promise<Alert[]> {
  if (result.target.kind !== 'live') return [];

  const currentAlerts = collectAlerts(result);
  const activeKeys = new Set(currentAlerts.map((alert) => alert.dedupKey));
  const managesOwnState = options.seen === undefined;
  const stateFile = options.stateFile ?? DEFAULT_ALERT_STATE_FILE;
  const seen = options.seen ?? readAlertState(stateFile);

  // Um incidente resolvido ou com status alterado deixa de suprimir alertas futuros.
  for (const key of [...seen]) {
    if (!activeKeys.has(key)) seen.delete(key);
  }

  const fresh = dedupeAlerts(currentAlerts, seen);
  for (const alert of fresh) {
    await sendAlert(alert, options.config ?? DEFAULT_ALERT_WEBHOOKS);
  }

  if (managesOwnState) writeAlertState(stateFile, seen);
  return fresh;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.mode !== 'mock' && args.mode !== 'live') {
    throw new Error('Use --mode mock ou --mode live.');
  }

  let mockServer: Awaited<ReturnType<typeof createMockServer>> | null = null;
  let target: MonitorTarget;
  let entries: AllowlistRoute[];

  if (args.mode === 'mock') {
    const allowlist = loadAllowlist(path.join(monitorDir, 'config', 'mock-allowlist.json'));
    const validation = validateAllowlist(allowlist, { requireRoutes: true });
    if (!validation.ok) throw new Error(validation.errors.join(' '));
    mockServer = await createMockServer({ port: 0 });
    target = { kind: 'mock', baseUrl: mockServer.url };
    entries = allowlist.routes;
  } else {
    if (process.env.SIMUWATCH_MONITOR_LIVE_ENABLED !== 'true') {
      throw new Error('Modo live bloqueado. Defina SIMUWATCH_MONITOR_LIVE_ENABLED=true somente apos autorizacao escrita.');
    }
    const baseUrl = process.env.SIMUWATCH_MONITOR_BASE_URL || '';
    const allowlist = loadAllowlist(path.join(monitorDir, 'config', 'allowlist.json'));
    const validation = await validateLiveTargetProof(baseUrl, allowlist, { allowLocalHttp: localHttpEnabled() });
    if (!validation.ok) throw new Error(`Configuracao live invalida: ${validation.errors.join(' ')}`);
    target = { kind: 'live', baseUrl: validation.baseUrl };
    entries = validation.routes;
  }

  const timeoutMs = Math.min(45_000, Math.max(5_000, Number(process.env.SIMUWATCH_MONITOR_TIMEOUT_MS) || 20_000));
  const startedMs = Date.now();
  const startedAt = nowIso();
  const monitors: MonitorResultEntry[] = [];
  let browser: Browser | null = null;

  try {
    browser = await chromium.launch({ headless: true });
    const context: BrowserContext = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      ignoreHTTPSErrors: false,
    });

    for (const entry of entries) {
      const page = await context.newPage();
      const routeStartedMs = Date.now();
      const routeStartedAt = nowIso();
      try {
        const routeBaseUrl = args.mode === 'live' && entry.host
          ? `https://${entry.host}/`
          : target.baseUrl;
        const result = await checkRoute(page, routeBaseUrl, entry, {
          timeoutMs,
          evidenceDir: path.join(monitorDir, 'out', 'evidences'),
        });
        monitors.push(result);
      } catch (error) {
        monitors.push(unknownMonitor(entry, error, routeStartedMs, routeStartedAt));
      } finally {
        await page.close().catch(() => {});
      }
    }

    await context.close();
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (mockServer) await mockServer.close().catch(() => {});
  }

  const finishedAt = nowIso();
  const result: MonitorResult = buildResult({
    monitors,
    target,
    run: runMetadata(startedAt, finishedAt, startedMs),
  });

  const outFile = path.resolve(process.cwd(), args.out);
  writeJson(outFile, result);
  const dashboardAssets = args.mode === 'live'
    ? syncDashboardReport(monitorDir, result, 'live')
    : null;
  const alertsSent = await dispatchLiveAlerts(result);

  const failed = result.monitors.some((monitor) => monitor.status !== 'up');
  console.log(JSON.stringify({
    mode: args.mode,
    overallStatus: result.overallStatus,
    summary: result.summary,
    outFile,
    dashboardAssets,
    alertsSent: alertsSent.length,
    failed,
  }, null, 2));

  process.exitCode = failed ? 1 : 0;
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  main().catch((error) => {
    console.error(`Falha no monitoramento: ${sanitizeError(error)}`);
    process.exitCode = 1;
  });
}
