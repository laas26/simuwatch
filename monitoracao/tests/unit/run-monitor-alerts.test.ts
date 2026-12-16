import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { buildResult } from '../../lib/normalize.js';
import { dispatchLiveAlerts } from '../../scripts/run-monitor.js';

const here = path.dirname(fileURLToPath(import.meta.url));

const WEBHOOK_ENV = [
  'SIMUWATCH_ALERT_SLACK_URL',
  'SIMUWATCH_ALERT_DISCORD_URL',
  'SIMUWATCH_ALERT_EMAIL_TO',
  'SIMUWATCH_ALERT_EMAIL_FROM',
  'SIMUWATCH_SMTP_HOST',
  'SIMUWATCH_SMTP_PORT',
  'SIMUWATCH_SMTP_USER',
  'SIMUWATCH_SMTP_PASS',
];

function fixture(name: string): any {
  return JSON.parse(fs.readFileSync(path.resolve(here, '../../fixtures', name), 'utf8'));
}

function setEnv(t: any, values: Record<string, string | undefined>): void {
  const previous: Record<string, string | undefined> = {};
  for (const key of WEBHOOK_ENV) {
    previous[key] = process.env[key];
    delete process.env[key];
  }
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  t.after(() => {
    for (const key of WEBHOOK_ENV) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  });
}

function resultFor(kind: 'mock' | 'live', statuses: string[]): any {
  const base = fixture('monitor-result.example.json');
  const monitors = base.monitors.map((monitor: any, index: number) => {
    const status = statuses[index] ?? monitor.status;
    return {
      ...monitor,
      status,
      tested: status !== 'unknown',
      error: status === 'down' ? 'Falha simulada na rota.' : null,
    };
  });
  const target = kind === 'live'
    ? { kind: 'live', baseUrl: 'https://laas26.github.io/' }
    : base.target;
  return buildResult({ monitors, target, run: base.run });
}

async function startHttpCapture(): Promise<{
  url: string;
  requests: Array<{ path: string; body: any }>;
  close: () => Promise<void>;
}> {
  const requests: Array<{ path: string; body: any }> = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      requests.push({ path: req.url ?? '', body: raw ? JSON.parse(raw) : null });
      res.writeHead(204).end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    close: () => new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve()))),
  };
}

test('dispatchLiveAlerts nao envia nada para resultado mock', async (t) => {
  const capture = await startHttpCapture();
  t.after(() => capture.close());
  setEnv(t, { SIMUWATCH_ALERT_SLACK_URL: `${capture.url}/slack` });

  const alerts = await dispatchLiveAlerts(resultFor('mock', ['down', 'degraded']), {
    seen: new Set(),
  });

  assert.deepEqual(alerts, []);
  assert.equal(capture.requests.length, 0);
});

test('dispatchLiveAlerts envia alertas de down e degraded em execucao live', async (t) => {
  const capture = await startHttpCapture();
  t.after(() => capture.close());
  setEnv(t, {
    SIMUWATCH_ALERT_SLACK_URL: `${capture.url}/slack`,
    SIMUWATCH_ALERT_DISCORD_URL: `${capture.url}/discord`,
  });

  const alerts = await dispatchLiveAlerts(resultFor('live', ['down', 'degraded']), {
    seen: new Set(),
  });

  assert.deepEqual(alerts.map((alert) => alert.status), ['down', 'degraded']);
  const slack = capture.requests.filter((request) => request.path === '/slack');
  const discord = capture.requests.filter((request) => request.path === '/discord');
  assert.equal(slack.length, 2);
  assert.equal(discord.length, 2);
  assert.match(slack[0].body.text, /down/);
  assert.match(slack[1].body.text, /degraded/);
  assert.match(discord[0].body.content, /down/);
  assert.match(discord[1].body.content, /degraded/);
});

test('dispatchLiveAlerts nao envia quando todos os monitores estao up', async (t) => {
  const capture = await startHttpCapture();
  t.after(() => capture.close());
  setEnv(t, { SIMUWATCH_ALERT_SLACK_URL: `${capture.url}/slack` });

  const alerts = await dispatchLiveAlerts(resultFor('live', ['up', 'up']), {
    seen: new Set(),
  });

  assert.deepEqual(alerts, []);
  assert.equal(capture.requests.length, 0);
});

test('dispatchLiveAlerts deduplica execucoes consecutivas ate nova mudanca de status', async (t) => {
  const capture = await startHttpCapture();
  t.after(() => capture.close());
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'simuwatch-alert-state-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const stateFile = path.join(dir, 'alert-state.json');
  setEnv(t, { SIMUWATCH_ALERT_SLACK_URL: `${capture.url}/slack` });

  const first = await dispatchLiveAlerts(resultFor('live', ['down', 'up']), { stateFile });
  assert.equal(first.length, 1);
  assert.equal(capture.requests.length, 1);
  assert.equal(fs.existsSync(stateFile), true);

  const repeated = await dispatchLiveAlerts(resultFor('live', ['down', 'up']), { stateFile });
  assert.equal(repeated.length, 0);
  assert.equal(capture.requests.length, 1);

  const degraded = await dispatchLiveAlerts(resultFor('live', ['degraded', 'up']), { stateFile });
  assert.equal(degraded.length, 1);
  assert.equal(capture.requests.length, 2);

  const recovered = await dispatchLiveAlerts(resultFor('live', ['up', 'up']), { stateFile });
  assert.equal(recovered.length, 0);

  const newIncident = await dispatchLiveAlerts(resultFor('live', ['down', 'up']), { stateFile });
  assert.equal(newIncident.length, 1);
  assert.equal(capture.requests.length, 3);
});
