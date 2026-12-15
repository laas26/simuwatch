import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';

const here = path.dirname(fileURLToPath(import.meta.url));
const dashboardRoot = path.resolve(here, '../../dashboard/dist');
const fixturesDir = path.resolve(here, '../fixtures');

const contentTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

const MONITOR_MODES = ['ready', 'missing', 'invalid', 'stale', 'index-missing', 'error', 'packaged-live', 'pages', 'evidence-missing'] as const;

export type MonitorMode = (typeof MONITOR_MODES)[number];

export interface DashboardServerInstance {
  server: Server;
  url: string;
  close: () => Promise<void>;
}

function isMonitorMode(value: string): value is MonitorMode {
  return (MONITOR_MODES as readonly string[]).includes(value);
}

function send(res: ServerResponse, status: number, body: string, contentType = 'text/plain; charset=utf-8'): void {
  res.writeHead(status, {
    'content-type': contentType,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(body);
}

function readFixture(name: string): any {
  return JSON.parse(fs.readFileSync(path.join(fixturesDir, name), 'utf8'));
}

// Servir os fixtures com timestamps relativos ao relogio atual evita que os
// testes dependam da data fixa gravada nos arquivos de exemplo. Sem isso, o
// painel classifica o resultado como stale (janela de 12 h) a partir de
// 2026-12-08T06:17Z e os selectores source-monitor deixam de casar. O modo
// stale usa 72 h; os demais usam 0 h para permanecerem dentro da janela.
function payloadsAged(ageHours: number): { latest: any; index: any } {
  const latest = readFixture('monitor-result.example.json');
  const index = readFixture('monitor-index.example.json');
  const stamp = new Date(Date.now() - ageHours * 3_600_000).toISOString();
  latest.generatedAt = stamp;
  latest.run.finishedAt = stamp;
  for (const monitor of latest.monitors) monitor.finishedAt = stamp;
  index.generatedAt = new Date().toISOString();
  if (index.latest) index.latest.generatedAt = stamp;
  if (Array.isArray(index.runs) && index.runs[0]) index.runs[0].generatedAt = stamp;
  return { latest, index };
}

function packagedLiveReport(): any {
  const { latest } = payloadsAged(0);
  const first = latest.monitors[0];
  latest.target = { kind: 'live', baseUrl: 'https://laas26.github.io/' };
  latest.monitors = [
    {
      ...JSON.parse(JSON.stringify(first)),
      id: 'arena-sumo',
      name: 'Arena de Robôs — Simulação 2D',
      route: '/simuwatch/simuladores/arena-sumo/',
      url: 'https://laas26.github.io/simuwatch/simuladores/arena-sumo/',
      criticality: 'alta',
      evidence: { screenshotPath: './public/evidences/live-arena-sumo.png' },
    },
    {
      ...JSON.parse(JSON.stringify(first)),
      id: 'robo-labirinto',
      name: 'Navegação em Labirinto — Simulação 2D',
      route: '/simuwatch/simuladores/robo-labirinto/',
      url: 'https://laas26.github.io/simuwatch/simuladores/robo-labirinto/',
      criticality: 'media',
      evidence: { screenshotPath: './public/evidences/live-robo-labirinto.png' },
    },
  ];
  latest.summary = { ...latest.summary, total: 2, tested: 2, up: 2, degraded: 0, down: 0, unknown: 0 };
  latest.overallStatus = 'up';
  return latest;
}

function sendMonitorFile(res: ServerResponse, file: 'latest' | 'index', monitorMode: MonitorMode): void {
  // packaged-live simula um build que so tem o relatorio live empacotado:
  // sem ./monitor-data/ publicado, o painel precisa cair no fallback.
  if (monitorMode === 'missing' || monitorMode === 'packaged-live') {
    send(res, 404, 'Monitor data not published.', 'text/plain; charset=utf-8');
    return;
  }
  if (monitorMode === 'error') {
    send(res, 500, 'Monitor data unavailable.', 'text/plain; charset=utf-8');
    return;
  }
  if (monitorMode === 'invalid' && file === 'latest') {
    send(res, 200, '{ "schemaVersion": "1.0.0", "monitors": [', contentTypes['.json']);
    return;
  }
  if (monitorMode === 'index-missing' && file === 'index') {
    send(res, 404, 'Monitor index not published.', 'text/plain; charset=utf-8');
    return;
  }
  const payloads = monitorMode === 'stale'
    ? payloadsAged(72)
    : payloadsAged(0);
  const payload = file === 'latest' ? payloads.latest : payloads.index;
  // evidence-missing simula o GitHub Pages: a execução registra a captura em
  // monitoracao/out/, mas o arquivo não é publicado na origem e o PNG 404.
  if (monitorMode === 'evidence-missing' && file === 'latest') {
    for (const monitor of payload.monitors ?? []) {
      monitor.evidence = { screenshotPath: 'monitoracao/out/evidences/captura-nao-publicada.png' };
    }
  }
  send(res, 200, JSON.stringify(payload), contentTypes['.json']);
}

function safeDashboardFile(urlPath: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath.split('?')[0]);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;
  const suffix = decoded.slice('/dashboard/'.length);
  const normalized = suffix.endsWith('/') || suffix === '' ? `${suffix}index.html` : suffix;
  const fullPath = path.resolve(dashboardRoot, normalized);
  if (fullPath !== dashboardRoot && !fullPath.startsWith(`${dashboardRoot}${path.sep}`)) return null;
  return fullPath;
}

// O modo pages nao simula nada: entrega exatamente o que esta em
// dashboard/dist, igual ao artifact publicado no GitHub Pages.
function serveDashboardFile(res: ServerResponse, urlPath: string): void {
  if (!urlPath.startsWith('/dashboard/')) {
    send(res, 404, 'Nao encontrado.', 'text/plain; charset=utf-8');
    return;
  }

  const file = safeDashboardFile(urlPath);
  if (!file) {
    send(res, 400, 'Caminho invalido.', 'text/plain; charset=utf-8');
    return;
  }

  fs.readFile(file, (error, data) => {
    if (error) {
      send(res, 404, 'Arquivo do painel nao encontrado.', 'text/plain; charset=utf-8');
      return;
    }
    res.writeHead(200, {
      'content-type': contentTypes[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    });
    res.end(data);
  });
}

export function createDashboardServer(
  { port = 0, monitorMode = 'ready' }: { port?: number; monitorMode?: MonitorMode } = {},
): Promise<DashboardServerInstance> {
  if (!isMonitorMode(monitorMode)) throw new Error(`monitorMode invalido: ${monitorMode}`);

  const server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
    const urlPath = (req.url || '/').split('?')[0];

    if (urlPath === '/health') {
      send(res, 200, 'ok', 'text/plain; charset=utf-8');
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      send(res, 405, 'Metodo nao permitido.', 'text/plain; charset=utf-8');
      return;
    }

    if (urlPath === '/' || urlPath === '') {
      res.writeHead(302, { location: '/dashboard/' });
      res.end();
      return;
    }

    if (monitorMode === 'pages') {
      serveDashboardFile(res, urlPath);
      return;
    }

    if (urlPath === '/dashboard/monitor-data/latest.json') {
      sendMonitorFile(res, 'latest', monitorMode);
      return;
    }

    if (urlPath === '/dashboard/monitor-data/index.json') {
      sendMonitorFile(res, 'index', monitorMode);
      return;
    }

    if (urlPath === '/dashboard/public/data/live-report.json') {
      // packaged-live: o build so tem o relatorio live empacotado (sem
      // ./monitor-data/). ready: os dois existem, como no GitHub Pages
      // real — publicado fresco e snapshot antigo no bundle. Nesse caso o
      // publicado tem que vencer, senao o painel gruda no snapshot do build.
      if (monitorMode === 'packaged-live' || monitorMode === 'ready') {
        send(res, 200, JSON.stringify(packagedLiveReport()), contentTypes['.json']);
      } else {
        send(res, 404, 'No packaged live report.', 'text/plain; charset=utf-8');
      }
      return;
    }

    // O relatorio de cenarios mock e um arquivo empacotado do painel, nao um
    // dado do monitor. Exceto no modo packaged-live (que usa um fixture
    // deterministico), ele deve ser servido como qualquer asset do build.
    if (urlPath === '/dashboard/public/data/demo-scenarios.json' && monitorMode === 'packaged-live') {
      send(res, 200, JSON.stringify(payloadsAged(0).latest), contentTypes['.json']);
      return;
    }

    if (urlPath.startsWith('/dashboard/public/evidences/')) {
      let fileName: string;
      try {
        fileName = decodeURIComponent(urlPath.slice('/dashboard/public/evidences/'.length));
      } catch {
        send(res, 400, 'Caminho invalido.');
        return;
      }
      if (!/^[A-Za-z0-9._-]+\.png$/.test(fileName)) {
        send(res, 400, 'Caminho invalido.');
        return;
      }
      const evidenceRoot = path.resolve(dashboardRoot, 'public', 'evidences');
      const file = path.resolve(evidenceRoot, fileName);
      if (!file.startsWith(`${evidenceRoot}${path.sep}`)) {
        send(res, 400, 'Caminho invalido.');
        return;
      }
      fs.readFile(file, (error, data) => {
        if (error) {
          send(res, 404, 'Screenshot nao encontrado.');
          return;
        }
        res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
        res.end(data);
      });
      return;
    }

    if (urlPath.startsWith('/monitoracao/out/evidences/')) {
      let fileName: string;
      try {
        fileName = decodeURIComponent(urlPath.slice('/monitoracao/out/evidences/'.length));
      } catch {
        send(res, 400, 'Caminho invalido.');
        return;
      }
      if (!/^[A-Za-z0-9._-]+\.png$/.test(fileName)) {
        send(res, 400, 'Caminho invalido.');
        return;
      }
      const evidenceRoot = path.resolve(here, '../out/evidences');
      const file = path.resolve(evidenceRoot, fileName);
      if (!file.startsWith(`${evidenceRoot}${path.sep}`)) {
        send(res, 400, 'Caminho invalido.');
        return;
      }
      fs.readFile(file, (error, data) => {
        if (error) {
          send(res, 404, 'Screenshot local nao encontrado.');
          return;
        }
        res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
        res.end(data);
      });
      return;
    }

    serveDashboardFile(res, urlPath);
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      const address = server.address();
      const actualPort = typeof address === 'object' && address ? address.port : port;
      resolve({
        server,
        url: `http://127.0.0.1:${actualPort}/`,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  const portIndex = process.argv.indexOf('--port');
  const modeIndex = process.argv.indexOf('--mode');
  const port = portIndex >= 0 ? Number(process.argv[portIndex + 1]) : 4174;
  const modeArg = modeIndex >= 0 ? process.argv[modeIndex + 1] : 'ready';
  const monitorMode: MonitorMode = isMonitorMode(modeArg) ? modeArg : 'ready';
  const instance = await createDashboardServer({ port, monitorMode });
  console.log(instance.url);
  const shutdown = async (): Promise<void> => {
    await instance.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
