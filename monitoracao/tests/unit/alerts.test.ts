import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildResult } from '../../lib/normalize.js';
import { collectAlerts, dedupeAlerts } from '../../lib/alerts.js';
import type { Alert } from '../../lib/alerts.js';

const here = path.dirname(fileURLToPath(import.meta.url));

function fixture(name: string): any {
  return JSON.parse(fs.readFileSync(path.resolve(here, '../../fixtures', name), 'utf8'));
}

function resultWith(mutate: (monitors: any[]) => any[]): any {
  const base = fixture('monitor-result.example.json');
  const monitors = mutate(base.monitors.map((monitor: any) => ({ ...monitor })));
  return buildResult({ monitors, target: base.target, run: base.run });
}

function alert(route: string, status: Alert['status']): Alert {
  return {
    route,
    status,
    message: `${route} ${status}`,
    dedupKey: `${route}|${status}`,
  };
}

test('collectAlerts transforma monitores down e degraded em alertas', () => {
  const result = resultWith((monitors) => {
    monitors[0].status = 'down';
    monitors[0].error = 'Falha de navegacao';
    monitors[0].evidence = {
      screenshotPath: 'monitoracao/out/evidences/live-arena-sumo.png',
    };
    monitors[1].status = 'degraded';
    return monitors;
  });

  const alerts = collectAlerts(result);

  assert.equal(alerts.length, 2);
  assert.deepEqual(
    alerts.map((item) => item.status),
    ['down', 'degraded'],
  );
  assert.equal(alerts[0].route, result.monitors[0].route);
  assert.equal(alerts[0].dedupKey, `${result.monitors[0].route}|down`);
  assert.match(alerts[0].message, /down/);
  assert.match(alerts[0].message, new RegExp(result.monitors[0].route));
  assert.match(alerts[0].message, /1001-1/);
  assert.match(alerts[0].message, /live-arena-sumo\.png/);
  assert.match(alerts[1].message, /degraded/);
});

test('collectAlerts ignora monitores up, unknown e nao testados', () => {
  const result = resultWith((monitors) => {
    monitors[0].status = 'up';
    monitors[0].error = null;
    monitors[1].status = 'unknown';
    monitors[1].tested = false;
    return monitors;
  });

  assert.deepEqual(collectAlerts(result), []);
});

test('dedupeAlerts descarta repeticoes do mesmo dedupKey', () => {
  const seen = new Set<string>();
  const first = dedupeAlerts([alert('/a/', 'down'), alert('/a/', 'down')], seen);

  assert.equal(first.length, 1);
  assert.equal(seen.has('/a/|down'), true);

  const second = dedupeAlerts([alert('/a/', 'down')], seen);
  assert.deepEqual(second, []);
});

test('dedupeAlerts mantem alerta quando o status muda', () => {
  const seen = new Set(['/a/|degraded']);
  const alerts = dedupeAlerts(
    [alert('/a/', 'degraded'), alert('/a/', 'down'), alert('/b/', 'degraded')],
    seen,
  );

  assert.deepEqual(
    alerts.map((item) => item.dedupKey),
    ['/a/|down', '/b/|degraded'],
  );
  assert.equal(seen.has('/a/|down'), true);
  assert.equal(seen.has('/b/|degraded'), true);
});
