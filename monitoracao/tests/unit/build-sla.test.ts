import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildResult, historyPathFor, writeJson } from '../../lib/normalize.js';
import { buildSlaReport } from '../../scripts/build-sla.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const script = path.resolve(here, '../../scripts/build-sla.ts');
const packageJson = path.resolve(here, '../../package.json');

function fixture(name: string): any {
  return JSON.parse(fs.readFileSync(path.resolve(here, '../../fixtures', name), 'utf8'));
}

function resultAt(iso: string, id: string, specs: Array<{ status: string; durationMs: number }>): any {
  const base = fixture('monitor-result.example.json');
  const monitors = base.monitors.map((monitor: any, index: number) => {
    const spec = specs[index] ?? { status: monitor.status, durationMs: monitor.durationMs };
    return {
      ...monitor,
      status: spec.status,
      tested: spec.status !== 'unknown',
      durationMs: spec.durationMs,
      startedAt: iso,
      finishedAt: iso,
      error: spec.status === 'down' ? 'Falha simulada na rota.' : null,
    };
  });
  return buildResult({
    monitors,
    target: base.target,
    run: {
      ...base.run,
      id,
      attempt: 1,
      startedAt: iso,
      finishedAt: iso,
      durationMs: 1000,
      url: `https://github.com/laas26/simuwatch/actions/runs/${id}`,
    },
  });
}

const WEEK_02 = '2026-01-05T10:00:00.000Z';
const WEEK_03 = '2026-01-12T10:00:00.000Z';
const ARENA = '/simuwatch/simuladores/arena-sumo/';
const LABIRINTO = '/simuwatch/simuladores/robo-labirinto/';

function historyResults(): any[] {
  return [
    resultAt(WEEK_02, 'r1', [
      { status: 'up', durationMs: 1000 },
      { status: 'degraded', durationMs: 3000 },
    ]),
    resultAt(WEEK_03, 'r2', [
      { status: 'down', durationMs: 500 },
      { status: 'unknown', durationMs: 10 },
    ]),
  ];
}

test('buildSlaReport monta payload versionado e reproduzivel', () => {
  const results = historyResults();
  const report = buildSlaReport(results, { generatedAt: '2026-01-20T00:00:00.000Z' });

  assert.equal(report.schemaVersion, '1.0.0');
  assert.equal(report.generatedAt, '2026-01-20T00:00:00.000Z');
  assert.deepEqual(report.availability, [
    { route: ARENA, week: '2026-W02', availability: 100 },
    { route: ARENA, week: '2026-W03', availability: 0 },
    { route: LABIRINTO, week: '2026-W02', availability: 0 },
  ]);
  assert.deepEqual(report.responseTime, [
    { route: ARENA, week: '2026-W02', averageDurationMs: 1000 },
    { route: ARENA, week: '2026-W03', averageDurationMs: 500 },
    { route: LABIRINTO, week: '2026-W02', averageDurationMs: 3000 },
  ]);

  const reversed = buildSlaReport([...results].reverse(), { generatedAt: '2026-01-20T00:00:00.000Z' });
  assert.deepEqual(reversed, report);
});

test('buildSlaReport lida com historico vazio', () => {
  const report = buildSlaReport([], { generatedAt: '2026-01-20T00:00:00.000Z' });
  assert.deepEqual(report, {
    schemaVersion: '1.0.0',
    generatedAt: '2026-01-20T00:00:00.000Z',
    availability: [],
    responseTime: [],
  });
});

test('script build-sla le o historico e escreve out/sla.json', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'simuwatch-sla-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const historyDir = path.join(root, 'out', 'history');
  const outDir = path.join(root, 'out');
  for (const result of historyResults()) {
    writeJson(path.join(outDir, historyPathFor(result)), result);
  }

  execFileSync(process.execPath, [
    '--import', 'tsx',
    script,
    '--history', historyDir,
    '--out', outDir,
  ], {
    cwd: path.dirname(script),
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const outputFile = path.join(outDir, 'sla.json');
  assert.equal(fs.existsSync(outputFile), true);
  const sla = JSON.parse(fs.readFileSync(outputFile, 'utf8'));
  assert.equal(sla.schemaVersion, '1.0.0');
  assert.deepEqual(sla.availability, [
    { route: ARENA, week: '2026-W02', availability: 100 },
    { route: ARENA, week: '2026-W03', availability: 0 },
    { route: LABIRINTO, week: '2026-W02', availability: 0 },
  ]);
  assert.deepEqual(sla.responseTime, [
    { route: ARENA, week: '2026-W02', averageDurationMs: 1000 },
    { route: ARENA, week: '2026-W03', averageDurationMs: 500 },
    { route: LABIRINTO, week: '2026-W02', averageDurationMs: 3000 },
  ]);
});

test('package.json registra o script build:sla', () => {
  const pkg = JSON.parse(fs.readFileSync(packageJson, 'utf8'));
  assert.equal(pkg.scripts['build:sla'], 'tsx scripts/build-sla.ts --history out/history --out out');
});
