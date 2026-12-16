import net from 'node:net';
import tls from 'node:tls';
import type { Alert } from './alerts.js';

export interface AlertWebhookConfig {
  type: 'slack' | 'discord' | 'email';
  url?: string;
  to?: string;
  from?: string;
  smtp?: { host: string; port: number; user: string; pass: string };
}

const ENV = {
  slackUrl: 'SIMUWATCH_ALERT_SLACK_URL',
  discordUrl: 'SIMUWATCH_ALERT_DISCORD_URL',
  emailTo: 'SIMUWATCH_ALERT_EMAIL_TO',
  emailFrom: 'SIMUWATCH_ALERT_EMAIL_FROM',
  smtpHost: 'SIMUWATCH_SMTP_HOST',
  smtpPort: 'SIMUWATCH_SMTP_PORT',
  smtpUser: 'SIMUWATCH_SMTP_USER',
  smtpPass: 'SIMUWATCH_SMTP_PASS',
} as const;

function envValue(name: string): string | undefined {
  const raw = process.env[name];
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  return trimmed === '' ? undefined : trimmed;
}

function isLoopbackHost(hostname: string): boolean {
  return hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '[::1]' || hostname === '::1';
}

function resolveWebhookUrl(configUrl: string | undefined, envName: string): string | null {
  const raw = configUrl?.trim() || envValue(envName);
  if (!raw) return null;

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`URL de webhook invalida (${envName}).`);
  }

  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLoopbackHost(parsed.hostname))) {
    throw new Error(`URL de webhook exige HTTPS fora de loopback (${envName}).`);
  }
  return parsed.toString();
}

async function postJson(url: string, payload: unknown): Promise<void> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    throw new Error(`Webhook respondeu HTTP ${response.status}.`);
  }
}

async function sendSlack(alert: Alert, config: AlertWebhookConfig): Promise<void> {
  const url = resolveWebhookUrl(config.url, ENV.slackUrl);
  if (!url) return;
  await postJson(url, { text: alert.message });
}

async function sendDiscord(alert: Alert, config: AlertWebhookConfig): Promise<void> {
  const url = resolveWebhookUrl(config.url, ENV.discordUrl);
  if (!url) return;
  await postJson(url, { content: alert.message });
}

interface SmtpResponse {
  code: number;
  lines: string[];
}

class SmtpReader {
  private buffer = '';
  private current: string[] = [];
  private responses: SmtpResponse[] = [];
  private waiters: Array<{ resolve: (value: SmtpResponse) => void; reject: (error: Error) => void }> = [];
  private failure: Error | null = null;

  constructor(socket: net.Socket | tls.TLSSocket) {
    socket.on('data', (chunk: Buffer | string) => {
      this.buffer += chunk.toString();
      this.parse();
    });
    socket.on('error', (error) => this.fail(error instanceof Error ? error : new Error(String(error))));
    socket.on('close', () => this.fail(new Error('Conexao SMTP encerrada antes da resposta.')));
  }

  private parse(): void {
    let index = this.buffer.indexOf('\n');
    while (index !== -1) {
      let line = this.buffer.slice(0, index);
      this.buffer = this.buffer.slice(index + 1);
      if (line.endsWith('\r')) line = line.slice(0, -1);
      this.current.push(line);
      if (/^\d{3} /.test(line)) {
        const response: SmtpResponse = { code: Number(line.slice(0, 3)), lines: this.current };
        this.current = [];
        this.push(response);
      }
      index = this.buffer.indexOf('\n');
    }
  }

  private push(response: SmtpResponse): void {
    const waiter = this.waiters.shift();
    if (waiter) waiter.resolve(response);
    else this.responses.push(response);
  }

  private fail(error: Error): void {
    if (!this.failure) this.failure = error;
    for (const waiter of this.waiters.splice(0)) waiter.reject(this.failure);
  }

  next(): Promise<SmtpResponse> {
    const queued = this.responses.shift();
    if (queued) return Promise.resolve(queued);
    if (this.failure) return Promise.reject(this.failure);
    return new Promise<SmtpResponse>((resolve, reject) => {
      this.waiters.push({ resolve, reject });
    });
  }
}

interface SmtpSettings {
  host: string;
  port: number;
  user: string;
  pass: string;
  secure: boolean;
}

function buildEmailMessage(alert: Alert, from: string, to: string): string {
  const subject = `[SimuWatch] ${alert.status} ${alert.route}`.replace(/[\r\n]+/g, ' ');
  return [
    `From: ${from}`,
    `To: ${to}`,
    `Subject: ${subject}`,
    `Date: ${new Date().toUTCString()}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    '',
    alert.message,
  ].join('\r\n');
}

async function sendSmtpMail(settings: SmtpSettings, from: string, to: string, message: string): Promise<void> {
  let socket: net.Socket | tls.TLSSocket = settings.secure
    ? tls.connect({ host: settings.host, port: settings.port, servername: settings.host })
    : net.connect({ host: settings.host, port: settings.port });
  socket.setTimeout(10_000, () => {
    socket.destroy(new Error('Timeout na conexao SMTP.'));
  });
  let reader = new SmtpReader(socket);

  const expect = async (codes: number[]): Promise<SmtpResponse> => {
    const response = await reader.next();
    if (!codes.includes(response.code)) {
      throw new Error(`SMTP respondeu ${response.code}: ${response.lines.join(' ')}`);
    }
    return response;
  };
  const write = (line: string): void => {
    socket.write(`${line}\r\n`);
  };

  try {
    await expect([220]);
    write('EHLO simuwatch.local');
    let ehlo = await expect([250]);

    if (!settings.secure) {
      const supportsStartTls = ehlo.lines.some((line) => /STARTTLS/i.test(line));
      if (supportsStartTls) {
        write('STARTTLS');
        await expect([220]);
        const plainSocket = socket;
        plainSocket.removeAllListeners('data');
        plainSocket.removeAllListeners('error');
        plainSocket.removeAllListeners('close');
        socket = tls.connect({ socket: plainSocket, servername: settings.host });
        socket.setTimeout(10_000, () => {
          socket.destroy(new Error('Timeout na conexao SMTP.'));
        });
        reader = new SmtpReader(socket);
        write('EHLO simuwatch.local');
        ehlo = await expect([250]);
      }
    }

    if (settings.user) {
      const authLine = ehlo.lines.find((line) => /AUTH/i.test(line)) ?? '';
      if (/LOGIN/i.test(authLine)) {
        write('AUTH LOGIN');
        await expect([334]);
        write(Buffer.from(settings.user, 'utf8').toString('base64'));
        await expect([334]);
        write(Buffer.from(settings.pass, 'utf8').toString('base64'));
        await expect([235]);
      } else if (/PLAIN/i.test(authLine)) {
        const token = Buffer.from(`\0${settings.user}\0${settings.pass}`, 'utf8').toString('base64');
        write(`AUTH PLAIN ${token}`);
        await expect([235]);
      } else {
        throw new Error('Servidor SMTP nao anunciou AUTH LOGIN ou PLAIN.');
      }
    }

    write(`MAIL FROM:<${from}>`);
    await expect([250]);
    write(`RCPT TO:<${to}>`);
    await expect([250, 251]);
    write('DATA');
    await expect([354]);

    const normalized = message.replace(/\r?\n/g, '\r\n');
    const stuffed = normalized
      .split('\r\n')
      .map((line) => (line.startsWith('.') ? `.${line}` : line))
      .join('\r\n');
    socket.write(`${stuffed}\r\n.\r\n`);
    await expect([250]);
    write('QUIT');
    try {
      await expect([221]);
    } catch {
      // O envio ja foi confirmado pelo servidor; falha no QUIT nao invalida o alerta.
    }
  } finally {
    socket.destroy();
  }
}

async function sendEmail(alert: Alert, config: AlertWebhookConfig): Promise<void> {
  const host = config.smtp?.host?.trim() || envValue(ENV.smtpHost);
  const portRaw = config.smtp?.port !== undefined ? String(config.smtp.port) : envValue(ENV.smtpPort);
  const to = config.to?.trim() || envValue(ENV.emailTo);
  if (!host || !to) return;

  const port = Number(portRaw);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error('Porta SMTP invalida.');
  }
  const user = config.smtp?.user?.trim() || envValue(ENV.smtpUser) || '';
  const pass = config.smtp?.pass || envValue(ENV.smtpPass) || '';
  const from = config.from?.trim() || envValue(ENV.emailFrom) || user || 'simuwatch@localhost';

  for (const [label, value] of [['to', to], ['from', from]] as const) {
    if (/[\r\n]/.test(value)) throw new Error(`Cabecalho de email invalido: ${label}.`);
  }

  const message = buildEmailMessage(alert, from, to);
  await sendSmtpMail({ host, port, user, pass, secure: port === 465 }, from, to, message);
}

export async function sendAlert(alert: Alert, config: AlertWebhookConfig[]): Promise<void> {
  for (const entry of config) {
    try {
      if (entry.type === 'slack') {
        await sendSlack(alert, entry);
      } else if (entry.type === 'discord') {
        await sendDiscord(alert, entry);
      } else if (entry.type === 'email') {
        await sendEmail(alert, entry);
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      console.error(`Falha ao enviar alerta (${entry.type}): ${detail}`);
    }
  }
}
