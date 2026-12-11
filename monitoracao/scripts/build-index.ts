import path from 'node:path';
import { rebuildHistory, writeJson } from '../lib/normalize.js';

interface Args {
  history: string;
  out: string;
  retentionDays: number;
  maxRuns: number;
}

function parseArgs(argv: string[]): Args {
  const args: Args = {
    history: 'out/history',
    out: 'out',
    retentionDays: Number(process.env.SIMUWATCH_MONITOR_HISTORY_RETENTION_DAYS) || 90,
    maxRuns: Number(process.env.SIMUWATCH_MONITOR_HISTORY_MAX_RUNS) || 500,
  };
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === '--history') args.history = argv[index + 1] ?? args.history;
    if (argv[index] === '--out') args.out = argv[index + 1] ?? args.out;
    if (argv[index] === '--retention-days') args.retentionDays = Number(argv[index + 1]) || args.retentionDays;
    if (argv[index] === '--max-runs') args.maxRuns = Number(argv[index + 1]) || args.maxRuns;
  }
  args.retentionDays = Math.max(1, Math.floor(args.retentionDays));
  args.maxRuns = Math.max(1, Math.floor(args.maxRuns));
  return args;
}

const args = parseArgs(process.argv.slice(2));
const historyDir = path.resolve(process.cwd(), args.history);
const outDir = path.resolve(process.cwd(), args.out);

try {
  const { index, latestResult, deleted } = rebuildHistory(historyDir, {
    retentionDays: args.retentionDays,
    maxRuns: args.maxRuns,
    generatedAt: new Date().toISOString(),
    applyPrune: true,
  });

  if (latestResult) writeJson(path.join(outDir, 'latest.json'), latestResult);
  writeJson(path.join(outDir, 'index.json'), index);

  console.log(JSON.stringify({
    historyDir,
    outDir,
    runs: index.runs.length,
    latest: index.latest?.runId ?? null,
    deleted,
  }, null, 2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
