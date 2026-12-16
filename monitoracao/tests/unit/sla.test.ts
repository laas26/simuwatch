import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildResult } from '../../lib/normalize.js';
import { computeResponseTimeSeries, computeWeeklyAvailability } from '../../lib/sla.js';

const here = path.dirname(fileURLToPath(import.meta.url));

function fixture(name: string): any {
  return JSON.parse(fs.readFileSync(path.resolve(here, '../../fixtures', name), 'utf8'));
}

interface MonitorSpec {
  status: string;
  durationMs: number;
}

function resultAt(iso: string, id: string, specs: MonitorSpec[]): any {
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

// 2026-01-05 e 2026-01-12 sao segundas-feiras (semanas ISO 2026-W02 e 2026-W03).
const WEEK_02 = '2026-01-05T10:00:00.000Z';
const WEEK_03 = '2026-01-12T10:00:00.000Z';
const WEEK_04 = '2026-01-19T10:00:00.000Z';

function weeklyFixtures(): any[] {
  return [
    resultAt(WEEK_02, 'r1', [
      { status: 'up', durationMs: 1000 },
      { status: 'degraded', durationMs: 3000 },
    ]),
    resultAt(WEEK_02, 'r2', [
      { status: 'up', durationMs: 2000 },
      { status: 'unknown', durationMs: 50 },
    ]),
    resultAt(WEEK_03, 'r3', [
      { status: 'down', durationMs: 500 },
      { status: 'up', durationMs: 1000 },
    ]),
    // Semana apenas com unknown nao entra no calculo do SLA (RF-8).
    resultAt(WEEK_04, 'r4', [
      { status: 'unknown', durationMs: 10 },
      { status: 'unknown', durationMs: 10 },
    ]),
  ];
}

const ARENA = '/simuwatch/simuladores/arena-sumo/';
const LABIRINTO = '/simuwatch/simuladores/robo-labirinto/';

test('computeWeeklyAvailability agrega disponibilidade semanal por rota sem contar unknown', () => {
  const availability = computeWeeklyAvailability(weeklyFixtures());

  assert.deepEqual(availability, [
    { route: ARENA, week: '2026-W02', availability: 100 },
    { route: ARENA, week: '2026-W03', availability: 0 },
    { route: LABIRINTO, week: '2026-W02', availability: 0 },
    { route: LABIRINTO, week: '2026-W03', availability: 100 },
  ]);
});

test('computeWeeklyAvailability e reproduzivel independente da ordem dos resultados', () => {
  const results = weeklyFixtures();
  const forward = computeWeeklyAvailability(results);
  const reversed = computeWeeklyAvailability([...results].reverse());

  assert.deepEqual(reversed, forward);
});

test('computeWeeklyAvailability arredonda percentuais e omite semana sem dados', () => {
  const results = [
    resultAt(WEEK_02, 'a', [
      { status: 'up', durationMs: 100 },
      { status: 'down', durationMs: 100 },
    ]),
    resultAt(WEEK_02, 'b', [
      { status: 'up', durationMs: 100 },
      { status: 'up', durationMs: 100 },
    ]),
    resultAt(WEEK_02, 'c', [
      { status: 'down', durationMs: 100 },
      { status: 'up', durationMs: 100 },
    ]),
  ];

  const availability = computeWeeklyAvailability(results);
  const arenaWeek02 = availability.find((item) => item.route === ARENA && item.week === '2026-W02');
  assert.equal(arenaWeek02?.availability, 66.67);
  assert.equal(
    availability.some((item) => item.route === ARENA && item.week === '2026-W04'),
    false,
  );
  assert.deepEqual(computeWeeklyAvailability([]), []);
});

test('computeResponseTimeSeries calcula media semanal de duracao por rota', () => {
  const series = computeResponseTimeSeries(weeklyFixtures());

  assert.deepEqual(series, {
    [ARENA]: [1500, 500],
    [LABIRINTO]: [3000, 1000],
  });
});

test('computeResponseTimeSeries ignora unknown e e reproduzivel', () => {
  const onlyUnknown = [resultAt(WEEK_04, 'u', [
    { status: 'unknown', durationMs: 10 },
    { status: 'unknown', durationMs: 20 },
  ])];
  assert.deepEqual(computeResponseTimeSeries(onlyUnknown), {});
  assert.deepEqual(computeResponseTimeSeries([]), {});

  const results = weeklyFixtures();
  assert.deepEqual(
    computeResponseTimeSeries([...results].reverse()),
    computeResponseTimeSeries(results),
  );
});
