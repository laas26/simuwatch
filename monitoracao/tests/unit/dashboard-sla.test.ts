import test from 'node:test';
import assert from 'node:assert/strict';
import {
  adaptSlaPayload,
  SLA_SCHEMA_VERSION,
  validateSlaPayload,
} from '../../../dashboard/src/sla.js';
import {
  renderAvailabilityChart,
  renderResponseTimeChart,
  renderSlaSection,
} from '../../../dashboard/src/charts.js';

const ARENA = '/simuwatch/simuladores/arena-sumo/';
const LABIRINTO = '/simuwatch/simuladores/robo-labirinto/';

function payload(): any {
  return {
    schemaVersion: '1.0.0',
    generatedAt: '2026-01-20T00:00:00.000Z',
    availability: [
      { route: ARENA, week: '2026-W02', availability: 100 },
      { route: ARENA, week: '2026-W03', availability: 50 },
      { route: LABIRINTO, week: '2026-W02', availability: 0 },
    ],
    responseTime: [
      { route: ARENA, week: '2026-W02', averageDurationMs: 1000 },
      { route: ARENA, week: '2026-W03', averageDurationMs: 500 },
      { route: LABIRINTO, week: '2026-W02', averageDurationMs: 3000 },
    ],
  };
}

function clone(value: any): any {
  return JSON.parse(JSON.stringify(value));
}

test('adaptador de SLA valida payload versionado', () => {
  assert.deepEqual(validateSlaPayload(payload()), { ok: true, errors: [] });

  const report = adaptSlaPayload(payload());
  assert.equal(report.schemaVersion, SLA_SCHEMA_VERSION);
  assert.equal(report.generatedAt, '2026-01-20T00:00:00.000Z');
  assert.deepEqual(report.routes, [ARENA, LABIRINTO]);
  assert.deepEqual(report.availability, payload().availability);
  assert.deepEqual(report.responseTime, payload().responseTime);
});

test('adaptador de SLA rejeita contrato incompativel e valores invalidos', () => {
  const badVersion = clone(payload());
  badVersion.schemaVersion = '2.0.0';
  assert.equal(validateSlaPayload(badVersion).ok, false);
  assert.throws(() => adaptSlaPayload(badVersion), /inválido/);

  const badWeek = clone(payload());
  badWeek.responseTime[0].week = 'semana-2';
  assert.equal(validateSlaPayload(badWeek).ok, false);

  const badAvailability = clone(payload());
  badAvailability.availability[0].availability = 120;
  assert.equal(validateSlaPayload(badAvailability).ok, false);

  const badDuration = clone(payload());
  badDuration.responseTime[0].averageDurationMs = -1;
  assert.equal(validateSlaPayload(badDuration).ok, false);

  assert.equal(validateSlaPayload(null).ok, false);
  assert.equal(validateSlaPayload({}).ok, false);
  assert.equal(validateSlaPayload({ ...payload(), availability: 'x' }).ok, false);
});

test('graficos SVG sao deterministicos e renderizam disponibilidade e tempo de resposta', () => {
  const report = adaptSlaPayload(payload());
  const availability = renderAvailabilityChart(report, ARENA);
  const responseTime = renderResponseTimeChart(report, ARENA);

  assert.match(availability, /<svg /);
  assert.match(availability, /aria-label="[^"]*disponibilidade/i);
  assert.match(availability, /2026-W02/);
  assert.match(availability, /100%/);
  assert.match(availability, /50%/);

  assert.match(responseTime, /<svg /);
  assert.match(responseTime, /aria-label="[^"]*tempo de resposta/i);
  assert.match(responseTime, /2026-W03/);
  assert.match(responseTime, /1,0 s/);
  assert.match(responseTime, /500 ms/);

  assert.equal(availability, renderAvailabilityChart(adaptSlaPayload(payload()), ARENA));
  assert.equal(responseTime, renderResponseTimeChart(adaptSlaPayload(payload()), ARENA));
});

test('renderer produz secao SLA com HTML e SVG para todas as rotas', () => {
  const html = renderSlaSection(adaptSlaPayload(payload()));

  assert.match(html, /<section[^>]*\bsla-panel\b/);
  assert.match(html, /<h[23][^>]*>\s*SLA\s*</i);
  assert.match(html, /Disponibilidade semanal/);
  assert.match(html, /Tempo de resposta/);
  assert.match(html, /simuladores\/arena-sumo\//);
  assert.match(html, /simuladores\/robo-labirinto\//);
  assert.equal((html.match(/<svg /g) ?? []).length, 4);
  assert.equal(html, renderSlaSection(adaptSlaPayload(payload())));
});

test('renderer de SLA mostra estado vazio sem esconder execucoes unknown', () => {
  const empty = renderSlaSection(adaptSlaPayload({
    schemaVersion: '1.0.0',
    generatedAt: '2026-01-20T00:00:00.000Z',
    availability: [],
    responseTime: [],
  }));
  assert.match(empty, /<section[^>]*\bsla-panel\b/);
  assert.match(empty, /Nenhum dado de SLA/);
  assert.equal(empty.includes('<svg '), false);

  const missing = renderSlaSection(null, { error: 'arquivo ausente' });
  assert.match(missing, /<section[^>]*\bsla-panel\b/);
  assert.match(missing, /arquivo ausente/);
  assert.equal(missing.includes('<svg '), false);
});

test('renderer de SLA escapa rotas e nao injeta HTML', () => {
  const report = adaptSlaPayload({
    schemaVersion: '1.0.0',
    generatedAt: '2026-01-20T00:00:00.000Z',
    availability: [
      { route: '/x/<img src=x onerror=alert(1)>/', week: '2026-W02', availability: 100 },
    ],
    responseTime: [],
  });
  const html = renderSlaSection(report);
  assert.equal(html.includes('<img'), false);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
});
