import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import type { AddressInfo } from 'node:net';
import { sendAlert } from '../../lib/webhooks.js';
import type { Alert } from '../../lib/alerts.js';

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

function sampleAlert(): Alert {
  return {
    route: '/simuwatch/simuladores/arena-sumo/',
    status: 'down',
    message: 'Monitor /simuwatch/simuladores/arena-sumo/ esta down | execucao 1001-1',
    dedupKey: '/simuwatch/simuladores/arena-sumo/|down',
  };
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

async function startHttpCapture(): Promise<{
  url: string;
  requests: Array<{ path: string; contentType: string | undefined; body: any }>;
  close: () => Promise<void>;
}> {
  const requests: Array<{ path: string; contentType: string | undefined; body: any }> = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      requests.push({
        path: req.url ?? '',
        contentType: req.headers['content-type'],
        body: raw ? JSON.parse(raw) : null,
      });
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

async function startSmtpCapture(): Promise<{
  port: number;
  auth: { user: string; pass: string } | null;
  mailFrom: string | null;
  rcptTo: string | null;
  data: string;
  close: () => Promise<void>;
}> {
  const capture = {
    auth: null as { user: string; pass: string } | null,
    mailFrom: null as string | null,
    rcptTo: null as string | null,
    data: '',
  };

  const sockets = new Set<net.Socket>();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.setEncoding('utf8');
    socket.write('220 localhost ESMTP SimuWatchTest\r\n');

    let buffer = '';
    let mode: 'command' | 'auth-user' | 'auth-pass' | 'data' = 'command';
    let authUser = '';
    let dataLines: string[] = [];

    const handleLine = (line: string) => {
      if (mode === 'auth-user') {
        authUser = Buffer.from(line, 'base64').toString('utf8');
        mode = 'auth-pass';
        socket.write('334 UGFzc3dvcmQ6\r\n');
        return;
      }
      if (mode === 'auth-pass') {
        const pass = Buffer.from(line, 'base64').toString('utf8');
        capture.auth = { user: authUser, pass };
        mode = 'command';
        socket.write('235 2.7.0 Authentication successful\r\n');
        return;
      }
      if (mode === 'data') {
        if (line === '.') {
          capture.data = dataLines.join('\r\n');
          mode = 'command';
          socket.write('250 2.0.0 Queued\r\n');
        } else {
          dataLines.push(line);
        }
        return;
      }

      const upper = line.toUpperCase();
      if (upper.startsWith('EHLO')) {
        socket.write('250-localhost\r\n250-AUTH LOGIN PLAIN\r\n250 8BITMIME\r\n');
      } else if (upper.startsWith('AUTH LOGIN')) {
        mode = 'auth-user';
        socket.write('334 VXNlcm5hbWU6\r\n');
      } else if (upper.startsWith('MAIL FROM:')) {
        capture.mailFrom = line.slice('MAIL FROM:'.length).trim();
        socket.write('250 2.1.0 OK\r\n');
      } else if (upper.startsWith('RCPT TO:')) {
        capture.rcptTo = line.slice('RCPT TO:'.length).trim();
        socket.write('250 2.1.5 OK\r\n');
      } else if (upper === 'DATA') {
        mode = 'data';
        dataLines = [];
        socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
      } else if (upper === 'QUIT') {
        socket.write('221 2.0.0 Bye\r\n');
        socket.end();
      } else {
        socket.write('500 5.5.1 Command unrecognized\r\n');
      }
    };

    socket.on('data', (chunk: string) => {
      buffer += chunk;
      const parts = buffer.split('\r\n');
      buffer = parts.pop() ?? '';
      for (const line of parts) handleLine(line);
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    port,
    get auth() {
      return capture.auth;
    },
    get mailFrom() {
      return capture.mailFrom;
    },
    get rcptTo() {
      return capture.rcptTo;
    },
    get data() {
      return capture.data;
    },
    close: () =>
      new Promise<void>((resolve, reject) => {
        for (const socket of sockets) socket.destroy();
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

test('sendAlert envia para Slack e Discord usando URLs de variaveis de ambiente', async (t) => {
  const capture = await startHttpCapture();
  t.after(() => capture.close());
  setEnv(t, {
    SIMUWATCH_ALERT_SLACK_URL: `${capture.url}/slack`,
    SIMUWATCH_ALERT_DISCORD_URL: `${capture.url}/discord`,
  });

  const alert = sampleAlert();
  await sendAlert(alert, [{ type: 'slack' }, { type: 'discord' }]);

  assert.equal(capture.requests.length, 2);
  const slack = capture.requests.find((request) => request.path === '/slack');
  const discord = capture.requests.find((request) => request.path === '/discord');
  assert.deepEqual(slack?.body, { text: alert.message });
  assert.deepEqual(discord?.body, { content: alert.message });
  assert.match(slack?.contentType ?? '', /application\/json/);
  assert.match(discord?.contentType ?? '', /application\/json/);
});

test('sendAlert envia email via SMTP com segredos lidos do ambiente', async (t) => {
  const smtp = await startSmtpCapture();
  t.after(() => smtp.close());
  setEnv(t, {
    SIMUWATCH_SMTP_HOST: '127.0.0.1',
    SIMUWATCH_SMTP_PORT: String(smtp.port),
    SIMUWATCH_SMTP_USER: 'bot-user',
    SIMUWATCH_SMTP_PASS: 'bot-pass',
    SIMUWATCH_ALERT_EMAIL_TO: 'ops@example.test',
    SIMUWATCH_ALERT_EMAIL_FROM: 'alerts@example.test',
  });

  const alert = sampleAlert();
  await sendAlert(alert, [{ type: 'email' }]);

  assert.deepEqual(smtp.auth, { user: 'bot-user', pass: 'bot-pass' });
  assert.equal(smtp.mailFrom, '<alerts@example.test>');
  assert.equal(smtp.rcptTo, '<ops@example.test>');
  assert.match(smtp.data, /From: alerts@example\.test/);
  assert.match(smtp.data, /To: ops@example\.test/);
  assert.match(smtp.data, /Subject: .*down/);
  assert.match(smtp.data, /execucao 1001-1/);
});

test('sendAlert nao dispara nada quando nenhum transporte esta configurado', async (t) => {
  setEnv(t, {});
  const errors: unknown[] = [];
  const originalError = console.error;
  console.error = (...args: unknown[]) => {
    errors.push(args);
  };
  t.after(() => {
    console.error = originalError;
  });

  await sendAlert(sampleAlert(), [{ type: 'slack' }, { type: 'discord' }, { type: 'email' }]);

  assert.deepEqual(errors, []);
});

test('sendAlert isola falha de um webhook sem impedir os demais', async (t) => {
  const capture = await startHttpCapture();
  t.after(() => capture.close());
  setEnv(t, {});
  const errors: unknown[] = [];
  const originalError = console.error;
  console.error = (...args: unknown[]) => {
    errors.push(args);
  };
  t.after(() => {
    console.error = originalError;
  });

  await sendAlert(sampleAlert(), [
    { type: 'slack', url: 'http://127.0.0.1:1/unreachable' },
    { type: 'discord', url: `${capture.url}/discord` },
  ]);

  assert.equal(capture.requests.length, 1);
  assert.equal(capture.requests[0].path, '/discord');
  assert.equal(errors.length, 1);
});
