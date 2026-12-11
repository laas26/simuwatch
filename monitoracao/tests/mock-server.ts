import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, 'mock-site');

const brokenRoutes = new Set(['/games/2d/broken/']);

export interface MockServerInstance {
  server: Server;
  url: string;
  close: () => Promise<void>;
}

function safeFileForPath(urlPath: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath.split('?')[0]);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;
  const normalized = decoded.endsWith('/') ? `${decoded}index.html` : decoded;
  const fullPath = path.resolve(root, `.${normalized}`);
  if (fullPath !== root && !fullPath.startsWith(`${root}${path.sep}`)) return null;
  return fullPath;
}

function send(res: ServerResponse, status: number, body: string | Buffer, contentType = 'text/html; charset=utf-8'): void {
  res.writeHead(status, {
    'content-type': contentType,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(body);
}

export function createMockServer({ port = 0 }: { port?: number } = {}): Promise<MockServerInstance> {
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

    const status = brokenRoutes.has(urlPath) ? 500 : 200;
    const file = safeFileForPath(urlPath);
    if (!file) {
      send(res, 400, 'Caminho invalido.', 'text/plain; charset=utf-8');
      return;
    }

    fs.readFile(file, (error, data) => {
      if (error) {
        send(res, 404, 'Pagina mock nao encontrada.', 'text/plain; charset=utf-8');
        return;
      }
      const contentType = file.endsWith('.html') ? 'text/html; charset=utf-8' : 'text/plain; charset=utf-8';
      send(res, status, data, contentType);
    });
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      const address = server.address();
      const actualPort = typeof address === 'object' && address ? address.port : port;
      resolve({
        server,
        url: `http://127.0.0.1:${actualPort}/`,
        close: () => new Promise((done) => {
          server.close(() => done());
          server.closeAllConnections();
        }),
      });
    });
  });
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  const portIndex = process.argv.indexOf('--port');
  const port = portIndex >= 0 ? Number(process.argv[portIndex + 1]) : 4173;
  const instance = await createMockServer({ port });
  console.log(instance.url);
  const shutdown = async (): Promise<void> => {
    await instance.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
