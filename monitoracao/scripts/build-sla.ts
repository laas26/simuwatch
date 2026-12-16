import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadHistoryEntries, writeJson } from '../lib/normalize.js';
import { computeWeeklyAvailability, computeWeeklyResponseTime } from '../lib/sla.js';
import type { WeeklyAvailability, WeeklyResponseTime } from '../lib/sla.js';
import type { MonitorResult } from '../lib/types.js';

export interface SlaReport {
  schemaVersion: '1.0.0';
  generatedAt: string;
  availability: WeeklyAvailability[];
  responseTime: WeeklyResponseTime[];
}

export interface BuildSlaOptions {
  generatedAt?: string;
}

interface Args {
  history: string;
  out: string;
}

function parseArgs(argv: string[]): Args {
  const args: Args = { history: 'out/history', out: 'out' };
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === '--history') args.history = argv[index + 1] ?? args.history;
    if (argv[index] === '--out') args.out = argv[index + 1] ?? args.out;
  }
  return args;
}

export function buildSlaReport(results: MonitorResult[], options: BuildSlaOptions = {}): SlaReport {
  return {
    schemaVersion: '1.0.0',
    generatedAt: options.generatedAt ?? new Date().toISOString(),
    availability: computeWeeklyAvailability(results),
    responseTime: computeWeeklyResponseTime(results),
  };
}

export function buildSlaFromHistory(historyDir: string, options: BuildSlaOptions = {}): SlaReport {
  const { entries, resultsByPath } = loadHistoryEntries(historyDir);
  const results: MonitorResult[] = [];
  for (const entry of entries) {
    const result = resultsByPath.get(entry.path);
    if (result) results.push(result);
  }
  return buildSlaReport(results, options);
}

function main(): void {
  const args = parseArgs(process.argv.slice(2));
  const historyDir = path.resolve(process.cwd(), args.history);
  const outDir = path.resolve(process.cwd(), args.out);

  const report = buildSlaFromHistory(historyDir);
  const outputFile = path.join(outDir, 'sla.json');
  writeJson(outputFile, report);

  console.log(JSON.stringify({
    historyDir,
    outDir,
    file: outputFile,
    availability: report.availability.length,
    responseTime: report.responseTime.length,
  }, null, 2));
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
