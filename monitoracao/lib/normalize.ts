import fs from 'node:fs';
import path from 'node:path';
import {
  assertValidMonitorIndex,
  assertValidMonitorResult,
  validateMonitorIndex,
  validateMonitorResult,
} from './schema.js';
import { deriveOverallStatus, summarizeMonitors } from './status.js';
import { isRecord } from './guards.js';
import type {
  MonitorIndex,
  MonitorResult,
  MonitorResultEntry,
  MonitorTarget,
  RunEntry,
  RunMetadata,
} from './types.js';

export interface BuildResultInput {
  monitors: MonitorResultEntry[];
  target: MonitorTarget;
  run: RunMetadata;
}

export interface RetentionOptions {
  retentionDays?: number;
  maxRuns?: number;
  nowMs?: number;
  keepPath?: string | null;
}

export interface RebuildOptions extends RetentionOptions {
  generatedAt?: string;
  applyPrune?: boolean;
}

export interface HistoryContents {
  entries: RunEntry[];
  resultsByPath: Map<string, MonitorResult>;
}

export interface RebuildResult {
  index: MonitorIndex;
  latestResult: MonitorResult | null;
  entries: RunEntry[];
  deleted: string[];
}

export function buildResult({ monitors, target, run }: BuildResultInput): MonitorResult {
  const result: MonitorResult = {
    schemaVersion: '1.0.0',
    generatedAt: run.finishedAt,
    source: 'automatic',
    target,
    run,
    overallStatus: deriveOverallStatus(monitors),
    summary: summarizeMonitors(monitors),
    monitors,
  };
  return assertValidMonitorResult(result);
}

export function historyPathFor(result: Pick<MonitorResult, 'generatedAt' | 'run'>): string {
  const date = new Date(result.generatedAt);
  if (Number.isNaN(date.getTime())) throw new Error('generatedAt invalido para o caminho do historico.');
  const year = String(date.getUTCFullYear()).padStart(4, '0');
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `history/${year}/${month}/${day}/${result.run.id}-${result.run.attempt}.json`;
}

export function writeJson(file: string, data: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

export function readJson(file: string): unknown {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function walkJsonFiles(directory: string): string[] {
  if (!fs.existsSync(directory)) return [];
  const files: string[] = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkJsonFiles(fullPath));
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.json')) {
      files.push(fullPath);
    }
  }
  return files.sort();
}

function relativeHistoryPath(historyDir: string, file: string): string {
  const relative = path.relative(path.dirname(historyDir), file).split(path.sep).join('/');
  if (!/^history\/[0-9]{4}\/[0-9]{2}\/[0-9]{2}\/[A-Za-z0-9_-]+\.json$/.test(relative)) {
    throw new Error(`Arquivo de historico fora do padrao esperado: ${relative}`);
  }
  return relative;
}

export function loadHistoryEntries(historyDir: string): HistoryContents {
  const files = walkJsonFiles(historyDir);
  const entries: RunEntry[] = [];
  const resultsByPath = new Map<string, MonitorResult>();

  for (const file of files) {
    const result = assertValidMonitorResult(readJson(file));
    const relative = relativeHistoryPath(historyDir, file);
    const entry: RunEntry = {
      runId: result.run.id,
      attempt: result.run.attempt,
      generatedAt: result.generatedAt,
      startedAt: result.run.startedAt,
      finishedAt: result.run.finishedAt,
      overallStatus: result.overallStatus,
      source: result.source,
      target: result.target,
      summary: result.summary,
      path: relative,
      commit: result.run.commit,
      branch: result.run.branch,
    };
    entries.push(entry);
    resultsByPath.set(relative, result);
  }

  entries.sort((a, b) => {
    const byDate = new Date(b.generatedAt).getTime() - new Date(a.generatedAt).getTime();
    if (byDate !== 0) return byDate;
    const byRun = String(b.runId).localeCompare(String(a.runId));
    if (byRun !== 0) return byRun;
    return b.attempt - a.attempt;
  });

  return { entries, resultsByPath };
}

function absoluteFromHistoryEntry(historyDir: string, entryPath: string): string {
  return path.join(path.dirname(historyDir), entryPath);
}

export function applyRetention(
  historyDir: string,
  {
    retentionDays = 90,
    maxRuns = 500,
    nowMs = Date.now(),
    keepPath = null,
  }: RetentionOptions = {},
): { deleted: string[]; kept: string[] } {
  const { entries } = loadHistoryEntries(historyDir);
  const cutoff = nowMs - retentionDays * 86_400_000;
  let kept = entries.filter((entry) => {
    const timestamp = new Date(entry.generatedAt).getTime();
    return timestamp >= cutoff || entry.path === keepPath;
  });

  if (kept.length > maxRuns) {
    const sorted = [...kept].sort(
      (a, b) => new Date(b.generatedAt).getTime() - new Date(a.generatedAt).getTime(),
    );
    kept = sorted.slice(0, maxRuns);
    if (keepPath && !kept.some((entry) => entry.path === keepPath)) {
      const current = entries.find((entry) => entry.path === keepPath);
      if (current) {
        kept[kept.length - 1] = current;
      }
    }
  }

  const keptPaths = new Set(kept.map((entry) => entry.path));
  const deleted: string[] = [];
  for (const entry of entries) {
    if (keptPaths.has(entry.path)) continue;
    const file = absoluteFromHistoryEntry(historyDir, entry.path);
    if (fs.existsSync(file)) {
      fs.unlinkSync(file);
      deleted.push(entry.path);
    }
  }

  return { deleted, kept: [...keptPaths] };
}

export function rebuildHistory(
  historyDir: string,
  {
    retentionDays = 90,
    maxRuns = 500,
    nowMs = Date.now(),
    generatedAt = new Date().toISOString(),
    applyPrune = true,
    keepPath = null,
  }: RebuildOptions = {},
): RebuildResult {
  const deleted = applyPrune
    ? applyRetention(historyDir, { retentionDays, maxRuns, nowMs, keepPath }).deleted
    : [];

  const { entries, resultsByPath } = loadHistoryEntries(historyDir);
  const latest = entries[0] ?? null;
  const latestResult = latest ? resultsByPath.get(latest.path) ?? null : null;
  const index: MonitorIndex = {
    schemaVersion: '1.0.0',
    generatedAt,
    latest,
    runs: entries,
    retention: {
      days: retentionDays,
      maxRuns,
    },
  };

  assertValidMonitorIndex(index);

  return { index, latestResult, entries, deleted };
}

export function isRunMetadata(value: unknown): value is RunMetadata {
  return isRecord(value) && typeof value.id === 'string';
}
