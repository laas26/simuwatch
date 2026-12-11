import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildResult,
  historyPathFor,
  rebuildHistory,
  writeJson,
} from '../../lib/normalize.js';
import { validateMonitorIndex } from '../../lib/schema.js';

const here = path.dirname(fileURLToPath(import.meta.url));

function fixture(name: string): any {
  return JSON.parse(fs.readFileSync(path.resolve(here, '../../fixtures', name), 'utf8'));
}

function resultAt(iso: string, id = 'run-1', attempt = 1): any {
  const base = fixture('monitor-result.example.json');
  return buildResult({
    monitors: base.monitors.map((monitor: any) => ({
      ...monitor,
      startedAt: iso,
      finishedAt: iso,
    })),
    target: base.target,
    run: {
      ...base.run,
      id,
      attempt,
      startedAt: iso,
      finishedAt: iso,
      durationMs: 1000,
      url: `https://github.com/laas26/simuwatch/actions/runs/${id}`,
    },
  });
}

function tempHistory(t: any): { root: string; history: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'simuwatch-normalize-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return { root: dir, history: path.join(dir, 'history') };
}

test('buildResult deriva resumo e caminho imutavel', () => {
  const result = resultAt('2026-12-07T10:00:00.000Z', '12345', 2);
  assert.equal(result.overallStatus, 'degraded');
  assert.equal(result.summary.total, 2);
  assert.equal(result.summary.tested, 2);
  assert.equal(historyPathFor(result), 'history/2026/12/07/12345-2.json');
});

test('buildResult preserva evidência e interação opcionais', () => {
  const base = fixture('monitor-result.example.json');
  const monitor = {
    ...base.monitors[0],
    evidence: { screenshotPath: 'monitoracao/out/evidences/mock-2026-12-08T12-00-00-000Z.png' },
    interaction: { executed: true, responded: true, actionsCount: 2 },
  };
  const result = buildResult({ monitors: [monitor], target: base.target, run: base.run });
  assert.deepEqual(result.monitors[0].evidence, monitor.evidence);
  assert.deepEqual(result.monitors[0].interaction, monitor.interaction);
});

test('rebuildHistory remove registros fora da retencao e gera latest', (t) => {
  const { root } = tempHistory(t);
  const fresh = resultAt('2026-12-07T10:00:00.000Z', 'fresh');
  const recent = resultAt('2026-12-01T10:00:00.000Z', 'recent');
  const old = resultAt('2026-10-01T10:00:00.000Z', 'old');
  for (const result of [fresh, recent, old]) writeJson(path.join(root, historyPathFor(result)), result);

  const rebuilt = rebuildHistory(path.join(root, 'history'), {
    retentionDays: 30,
    maxRuns: 10,
    nowMs: Date.parse('2026-12-08T00:00:00.000Z'),
    generatedAt: '2026-12-08T00:00:00.000Z',
    applyPrune: true,
  });

  assert.deepEqual(rebuilt.deleted, ['history/2026/10/01/old-1.json']);
  assert.equal(rebuilt.entries.length, 2);
  assert.equal(rebuilt.index.latest?.runId, 'fresh');
  assert.equal(rebuilt.latestResult?.run.id, 'fresh');
  assert.equal(validateMonitorIndex(rebuilt.index).ok, true);
  assert.equal(fs.existsSync(path.join(root, 'history', '2026/10/01/old-1.json')), false);
});

test('rebuildHistory respeita maxRuns sem descartar o resultado atual', (t) => {
  const { root } = tempHistory(t);
  const results = [
    resultAt('2026-12-07T12:00:00.000Z', 'r3'),
    resultAt('2026-12-07T11:00:00.000Z', 'r2'),
    resultAt('2026-12-07T10:00:00.000Z', 'r1'),
  ];
  for (const result of results) writeJson(path.join(root, historyPathFor(result)), result);

  const rebuilt = rebuildHistory(path.join(root, 'history'), {
    retentionDays: 90,
    maxRuns: 2,
    nowMs: Date.parse('2026-12-08T00:00:00.000Z'),
    generatedAt: '2026-12-08T00:00:00.000Z',
    applyPrune: true,
  });

  assert.equal(rebuilt.entries.length, 2);
  assert.deepEqual(rebuilt.entries.map((entry) => entry.runId), ['r3', 'r2']);
  assert.equal(rebuilt.deleted.length, 1);
});
