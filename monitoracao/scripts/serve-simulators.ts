import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { IncomingMessage, ServerResponse } from 'node:http';

// Serve dashboard/dist localmente para o modo live de desenvolvimento.
// O artefato e montado tambem em /simuwatch/, reproduzindo a origem do
// GitHub Pages (https://laas26.github.io/simuwatch/), de modo que as rotas
// da allowlist valem igual no local e em producao.

const here = path.dirname(fileURLToPath(import.meta.url));
const monitorDir = path.resolve(here, '..');
const distRoot = path.resolve(monitorDir, '..', 'dashboard', 'dist');
const PREFIX = '/simuwatch/';

const contentTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function resolveFile(urlPath: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath.split('?')[0]);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;

  const withoutPrefix = decoded.startsWith(PREFIX) ? decoded.slice(PREFIX.length - 1) : decoded;
  const normalized = withoutPrefix.endsWith('/') ? `${withoutPrefix}index.html` : withoutPrefix;
  const fullPath = path.resolve(distRoot, `.${normalized}`);
  if (fullPath !== distRoot && !fullPath.startsWith(`${distRoot}${path.sep}`)) return null;
  return fullPath;
}

function send(res: ServerResponse, status: number, body: string, contentType = 'text/plain; charset=utf-8'): void {
  res.writeHead(status, {
    'content-type': contentType,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(body);
}

export function serveSimulators({ port = 4180 }: { port?: number } = {}): Promise<{
  url: string;
  close: () => Promise<void>;
}> {
  if (!fs.existsSync(distRoot)) {
    return Promise.reject(new Error('dashboard/dist nao existe. Rode `npm run build` em dashboard/ antes de servir.'));
  }

  const server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
    const urlPath = req.url || '/';

    if (urlPath === '/health') {
      send(res, 200, 'ok');
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      send(res, 405, 'Metodo nao permitido.');
      return;
    }

    const file = resolveFile(urlPath);
    if (!file) {
      send(res, 400, 'Caminho invalido.');
      return;
    }

    fs.readFile(file, (error, data) => {
      if (error) {
        send(res, 404, 'Arquivo nao encontrado.');
        return;
      }
      res.writeHead(200, {
        'content-type': contentTypes[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      });
      res.end(data);
    });
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      const address = server.address();
      const actualPort = typeof address === 'object' && address ? address.port : port;
      resolve({
        url: `http://127.0.0.1:${actualPort}/`,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  const portIndex = process.argv.indexOf('--port');
  const port = portIndex >= 0 ? Number(process.argv[portIndex + 1]) : 4180;
  const instance = await serveSimulators({ port });
  console.log(instance.url);
  console.log(`Rotas locais: ${instance.url}simuwatch/simuladores/arena-sumo/`);
  const shutdown = async (): Promise<void> => {
    await instance.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
