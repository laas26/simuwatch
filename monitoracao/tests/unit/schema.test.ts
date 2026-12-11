import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { validateMonitorIndex, validateMonitorResult } from '../../lib/schema.js';

const here = path.dirname(fileURLToPath(import.meta.url));

function fixture(name: string): any {
  return JSON.parse(fs.readFileSync(path.resolve(here, '../../fixtures', name), 'utf8'));
}

function clone(value: any): any {
  return JSON.parse(JSON.stringify(value));
}

const allowlistSchema = JSON.parse(fs.readFileSync(
  path.resolve(here, '../../../schemas/allowlist.schema.json'),
  'utf8',
));
const validateAllowlistConfigSchema = new Ajv2020({ strict: true }).compile(allowlistSchema);

test('schema da allowlist aceita requireIframe opcional e booleano', () => {
  const config = JSON.parse(fs.readFileSync(path.resolve(here, '../../config/allowlist.json'), 'utf8'));
  assert.equal(validateAllowlistConfigSchema(config), true);

  const legacy = clone(config);
  for (const route of legacy.routes) delete route.requireIframe;
  assert.equal(validateAllowlistConfigSchema(legacy), true);

  const invalid = clone(config);
  invalid.routes[0].requireIframe = 'false';
  assert.equal(validateAllowlistConfigSchema(invalid), false);
});

test('schema aceita os fixtures normalizados', () => {
  assert.equal(validateMonitorResult(fixture('monitor-result.example.json')).ok, true);
  assert.equal(validateMonitorIndex(fixture('monitor-index.example.json')).ok, true);
});

test('schema mantém compatibilidade e aceita evidência e interação opcionais', () => {
  const legacy = clone(fixture('monitor-result.example.json'));
  assert.equal(validateMonitorResult(legacy).ok, true);

  legacy.monitors[0].evidence = { screenshotPath: 'monitoracao/out/evidences/simulador-2026-12-08T12-00-00-000Z.png' };
  legacy.monitors[0].interaction = { executed: true, responded: true, actionsCount: 2 };
  assert.equal(validateMonitorResult(legacy).ok, true);

  legacy.monitors[0].evidence = { screenshotPath: './public/evidences/live-arena-sumo.png' };
  assert.equal(validateMonitorResult(legacy).ok, true);
  legacy.monitors[0].evidence.screenshotPath = './public/evidences/../outside.png';
  assert.equal(validateMonitorResult(legacy).ok, false);

  legacy.monitors[0].interaction.responded = 'unknown';
  assert.equal(validateMonitorResult(legacy).ok, false);
});

test('schema rejeita propriedade adicional no topo', () => {
  const payload = clone(fixture('monitor-result.example.json'));
  payload.extra = true;
  const validation = validateMonitorResult(payload);
  assert.equal(validation.ok, false);
  assert.match(validation.errors.join(' '), /additional properties|must NOT have additional properties/i);
});

test('schema rejeita status desconhecido e httpStatus invalido', () => {
  const badStatus = clone(fixture('monitor-result.example.json'));
  badStatus.monitors[0].status = 'maybe';
  assert.equal(validateMonitorResult(badStatus).ok, false);

  const badHttp = clone(fixture('monitor-result.example.json'));
  badHttp.monitors[0].httpStatus = 999;
  assert.equal(validateMonitorResult(badHttp).ok, false);
});

test('schema rejeita base URL fora do padrao permitido', () => {
  const payload = clone(fixture('monitor-result.example.json'));
  payload.target.baseUrl = 'http://example.com/';
  assert.equal(validateMonitorResult(payload).ok, false);
});

test('schema aceita criticality opcional e rejeita valor fora do enum', () => {
  const base = fixture('monitor-result.example.json');
  assert.equal(validateMonitorResult(base).ok, true);

  const withCriticality = clone(base);
  withCriticality.monitors[0].criticality = 'media';
  assert.equal(validateMonitorResult(withCriticality).ok, true);

  const invalid = clone(base);
  invalid.monitors[0].criticality = 'urgente';
  assert.equal(validateMonitorResult(invalid).ok, false);
  assert.match(validateMonitorResult(invalid).errors.join(' '), /criticality|allowed values|enum/i);
});

test('schema do indice rejeita retencao invalida e latest incompleto', () => {
  const badRetention = clone(fixture('monitor-index.example.json'));
  badRetention.retention.days = 0;
  assert.equal(validateMonitorIndex(badRetention).ok, false);

  const badLatest = clone(fixture('monitor-index.example.json'));
  badLatest.latest = { runId: '1001' };
  assert.equal(validateMonitorIndex(badLatest).ok, false);

  const badPath = clone(fixture('monitor-index.example.json'));
  badPath.runs[0].path = '/etc/passwd';
  assert.equal(validateMonitorIndex(badPath).ok, false);
});
