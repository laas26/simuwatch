import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  adaptMonitorResult,
  isMonitorStale,
  validateMonitorIndex,
  validateMonitorPayload,
} from '../../../dashboard/src/monitor-adapter.js';
import { CATALOG } from '../../../dashboard/src/data.js';

const here = path.dirname(fileURLToPath(import.meta.url));

function fixture(name: string): any {
  return JSON.parse(fs.readFileSync(path.resolve(here, '../../fixtures', name), 'utf8'));
}

function clone(value: any): any {
  return JSON.parse(JSON.stringify(value));
}

test('fixtures normalizadas passam na validacao do adaptador', () => {
  assert.deepEqual(validateMonitorPayload(fixture('monitor-result.example.json')), { ok: true, errors: [] });
  assert.deepEqual(validateMonitorIndex(fixture('monitor-index.example.json')), { ok: true, errors: [] });
});

test('rejeita contrato incompativel e estado fora do enum', () => {
  const missing = clone(fixture('monitor-result.example.json'));
  delete missing.monitors;
  assert.equal(validateMonitorPayload(missing).ok, false);

  const badStatus = clone(fixture('monitor-result.example.json'));
  badStatus.monitors[0].status = 'passed';
  assert.equal(validateMonitorPayload(badStatus).ok, false);

  const badVersion = clone(fixture('monitor-result.example.json'));
  badVersion.schemaVersion = '2.0.0';
  assert.equal(validateMonitorPayload(badVersion).ok, false);
});

test('alvo remoto exige HTTPS; loopback local e aceito em mock e live', () => {
  const liveHttp = clone(fixture('monitor-result.example.json'));
  liveHttp.target = { kind: 'live', baseUrl: 'http://127.0.0.1:4180/' };
  assert.equal(validateMonitorPayload(liveHttp).ok, true);

  const mockHttp = clone(fixture('monitor-result.example.json'));
  mockHttp.target = { kind: 'mock', baseUrl: 'http://127.0.0.1:4173/' };
  assert.equal(validateMonitorPayload(mockHttp).ok, true);

  const remoteHttp = clone(fixture('monitor-result.example.json'));
  remoteHttp.target = { kind: 'live', baseUrl: 'http://example.com/' };
  assert.equal(validateMonitorPayload(remoteHttp).ok, false);

  const remoteHttps = clone(fixture('monitor-result.example.json'));
  remoteHttps.target = { kind: 'live', baseUrl: 'https://laas26.github.io/' };
  assert.equal(validateMonitorPayload(remoteHttps).ok, true);
});

test('indice rejeita caminho de historico fora do padrao', () => {
  const badIndex = clone(fixture('monitor-index.example.json'));
  badIndex.runs[0].path = 'history/2026/12/07/../../segredo.json';
  const validation = validateMonitorIndex(badIndex);
  assert.equal(validation.ok, false);
});

test('isMonitorStale diferencia resultado recente, antigo e data invalida', () => {
  const now = Date.parse('2026-12-07T18:00:00.000Z');
  assert.equal(isMonitorStale('2026-12-07T17:00:00.000Z', now, 12).stale, false);
  assert.equal(isMonitorStale('2026-12-06T05:00:00.000Z', now, 12).stale, true);
  assert.equal(isMonitorStale('nao-e-data', now, 12).stale, true);
});

test('adaptador mapeia monitores, verificacoes e metadados', () => {
  const adapted = adaptMonitorResult(fixture('monitor-result.example.json'), CATALOG);
  assert.equal(adapted.kind, 'monitor');
  assert.equal(adapted.bySimulator.size, 2);
  assert.equal(adapted.unassigned.length, 0);
  assert.equal(adapted.metadata.mode, 'mock');
  assert.equal(adapted.metadata.runId, '1001');
  assert.equal(adapted.metadata.generatedAt, '2026-12-07T18:17:30.000Z');

  const up = adapted.bySimulator.get('arena-sumo');
  assert.equal(up?.status, 'up');
  assert.equal(up?.tested, true);
  assert.equal(up?.coverage, 'Interação visual');
  assert.equal(up?.route, '/simuwatch/simuladores/arena-sumo/');
  assert.equal(up?.frameTitle, null);
  assert.equal(up?.evidence.length, 0);
  assert.equal(up?.cases.length, 9);
  assert.equal(up?.cases[0].status, 'passed');
  assert.equal(up?.interaction?.responded, true);

  const degraded = adapted.bySimulator.get('robo-labirinto');
  assert.equal(degraded?.status, 'degraded');
  assert.equal(degraded?.criticality, null);
  assert.ok(degraded?.cases.some((item) => item.status === 'failed'));
  assert.ok(degraded?.cases.some((item) => item.status === 'skipped'));
  assert.equal(degraded?.interaction?.responded, false);

  const mappedCounts = adapted.cases.reduce((counts: Record<string, number>, item) => {
    counts[item.status] = (counts[item.status] ?? 0) + 1;
    return counts;
  }, {});
  assert.ok(mappedCounts.passed > 0);
  assert.ok(mappedCounts.failed > 0);
  assert.ok(mappedCounts.skipped > 0);
});

test('adaptador expõe monitores fora do catalogo sem descartar o resultado', () => {
  const payload = clone(fixture('monitor-result.example.json'));
  payload.monitors.push({
    ...clone(payload.monitors[0]),
    id: 'simulador-nao-catalogado',
    name: 'Simulador fora do catálogo',
  });
  const adapted = adaptMonitorResult(payload, CATALOG);
  assert.equal(adapted.unassigned.length, 1);
  assert.equal(adapted.unassigned[0].id, 'simulador-nao-catalogado');
  assert.equal(adapted.bySimulator.has('simulador-nao-catalogado'), true);
});

test('adaptador associa monitor pelo nome e aceita screenshot relativo do Pages', () => {
  const payload = clone(fixture('monitor-result.example.json'));
  payload.monitors = [{
    ...clone(payload.monitors[0]),
    id: 'labirinto-publicado-em-outro-repo',
    name: 'Navegação em Labirinto — Simulação 2D',
    evidence: { screenshotPath: './public/evidences/live-robo-labirinto.png' },
  }];
  payload.summary = { ...payload.summary, total: 1, tested: 1, up: 1, degraded: 0, down: 0, unknown: 0 };

  assert.equal(validateMonitorPayload(payload).ok, true);
  const adapted = adaptMonitorResult(payload, CATALOG);
  assert.equal(adapted.unassigned.length, 0);
  assert.equal(adapted.bySimulator.get('robo-labirinto')?.evidence[0]?.path,
    './public/evidences/live-robo-labirinto.png');
});

test('adaptador recusa payload invalido em vez de renderizar parcialmente', () => {
  const payload = clone(fixture('monitor-result.example.json'));
  payload.overallStatus = 'ok';
  assert.throws(() => adaptMonitorResult(payload, CATALOG), /inválido/);
});

test('adaptador propaga criticality e recusa valor fora do enum', () => {
  const payload = clone(fixture('monitor-result.example.json'));
  assert.equal(adaptMonitorResult(payload, CATALOG).bySimulator.get('robo-labirinto')?.criticality, null);

  payload.monitors[1].criticality = 'baixa';
  const adapted = adaptMonitorResult(payload, CATALOG);
  assert.equal(adapted.bySimulator.get('arena-sumo')?.criticality, 'alta');
  assert.equal(adapted.bySimulator.get('robo-labirinto')?.criticality, 'baixa');

  payload.monitors[0].criticality = 'urgente';
  const validation = validateMonitorPayload(payload);
  assert.equal(validation.ok, false);
  assert.match(validation.errors.join(' '), /criticality/);
});
