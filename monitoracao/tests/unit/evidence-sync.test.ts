import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { syncEvidencePaths } from '../../lib/evidence-sync.js';
import { validateMonitorResult } from '../../lib/schema.js';

const here = path.dirname(fileURLToPath(import.meta.url));

function fixture(name: string): any {
  return JSON.parse(fs.readFileSync(path.resolve(here, '../../fixtures', name), 'utf8'));
}

function liveResult(): any {
  const result = fixture('monitor-result.example.json');
  result.target = { ...result.target, kind: 'live' };
  for (const monitor of result.monitors) {
    monitor.evidence = { screenshotPath: `monitoracao/out/evidences/${monitor.id}-2026-01-01T00-00-00-000Z.png` };
  }
  return result;
}

test('reescreve screenshotPath local para a cópia pública quando o PNG existe', () => {
  const result = liveResult();
  const summary = syncEvidencePaths(result, {
    evidenceRoot: '/painel/public/evidences',
    fileExists: (name) => name === 'live-arena-sumo.png',
  });

  assert.deepEqual(summary.rewritten, ['arena-sumo']);
  assert.deepEqual(summary.removed, ['robo-labirinto']);
  assert.equal(
    result.monitors[0].evidence.screenshotPath,
    './public/evidences/live-arena-sumo.png',
  );
  assert.equal(result.monitors[1].evidence, undefined);
});

test('resultado reescrito continua válido pelo contrato publicado', () => {
  const result = liveResult();
  syncEvidencePaths(result, {
    evidenceRoot: '/painel/public/evidences',
    fileExists: () => true,
  });

  const validation = validateMonitorResult(result);
  assert.deepEqual(validation.errors, []);
});

test('mantém o caminho público já reescrito sem torná-lo duplicado', () => {
  const result = liveResult();
  const options = { evidenceRoot: '/painel/public/evidences', fileExists: () => true };
  syncEvidencePaths(result, options);
  const first = result.monitors[0].evidence.screenshotPath;
  const summary = syncEvidencePaths(result, options);

  assert.equal(result.monitors[0].evidence.screenshotPath, first);
  assert.deepEqual(summary.rewritten, []);
  assert.deepEqual(summary.removed, []);
});

test('remove evidence quando a cópia pública não existe no painel', () => {
  const result = liveResult();
  result.monitors[0].evidence = { screenshotPath: './public/evidences/live-arena-sumo.png' };
  const summary = syncEvidencePaths(result, {
    evidenceRoot: '/painel/public/evidences',
    fileExists: () => false,
  });

  assert.equal(result.monitors[0].evidence, undefined);
  assert.deepEqual(summary.removed, ['arena-sumo', 'robo-labirinto']);
  assert.deepEqual(validationErrors(result), []);
});

test('não altera resultados mock', () => {
  const result = fixture('monitor-result.example.json');
  const original = JSON.stringify(result.monitors);
  const summary = syncEvidencePaths(result, {
    evidenceRoot: '/painel/public/evidences',
    fileExists: () => true,
  });

  assert.equal(JSON.stringify(result.monitors), original);
  assert.deepEqual(summary, { rewritten: [], removed: [] });
});

test('ignora caminhos de screenshot fora dos padrões reconhecidos', () => {
  const result = liveResult();
  for (const monitor of result.monitors) {
    monitor.evidence = { screenshotPath: 'https://example.org/fora.png' };
  }
  const summary = syncEvidencePaths(result, {
    evidenceRoot: '/painel/public/evidences',
    fileExists: () => true,
  });

  assert.equal(result.monitors[0].evidence.screenshotPath, 'https://example.org/fora.png');
  assert.deepEqual(summary, { rewritten: [], removed: [] });
});

function validationErrors(result: any): string[] {
  return validateMonitorResult(result).errors;
}
