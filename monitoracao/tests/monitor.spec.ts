import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkRoute } from '../lib/checks.js';
import type { AllowlistRoute, MonitorCheck, MonitorResultEntry } from '../lib/types.js';

// O servidor mock do Playwright (tests/mock-server.ts) sobe em 127.0.0.1:4173
// via webServer do playwright.config.ts. Nenhum domínio de produção é consultado.
const BASE_URL = 'http://127.0.0.1:4173/';

function route(id: string, path: string, name = id): AllowlistRoute {
  return { id, name, path };
}

async function runCheck(page: Page, entry: AllowlistRoute): Promise<MonitorResultEntry> {
  return checkRoute(page, BASE_URL, entry, { timeoutMs: 10_000 });
}

function checkById(checks: MonitorCheck[], id: string): MonitorCheck {
  const found = checks.find((item) => item.id === id);
  if (!found) throw new Error(`Verificacao "${id}" nao encontrada.`);
  return found;
}

test('rota saudavel com iframe e canvas plausivel resulta em up', async ({ page }) => {
  const result = await runCheck(page, route('arena-sumo-mock', '/games/2d/arena-sumo/'));

  expect(result.status).toBe('up');
  expect(result.tested).toBe(true);
  expect(result.httpStatus).toBe(200);
  expect(result.coverage).toBe('Renderização');
  expect(result.iframe.present).toBe(true);
  expect(result.iframe.visible).toBe(true);
  expect(result.canvas.present).toBe(true);
  expect(result.canvas.visible).toBe(true);
  expect(result.canvas.plausible).toBe(true);
  expect(result.checks.every((item) => item.status === 'pass')).toBe(true);
  // No modo mock a origem é loopback HTTP; o contrato só publica url HTTPS.
  expect(Object.prototype.hasOwnProperty.call(result, 'url')).toBe(false);
});

test('interage com canvas permitido, detecta mudança visual e salva screenshot', async ({ page }) => {
  const evidenceDir = fs.mkdtempSync(path.join(os.tmpdir(), 'simuwatch-evidence-'));
  try {
    const result = await checkRoute(page, BASE_URL, {
      ...route('canvas-interativo', '/games/2d/arena-sumo/'),
      startButtonText: 'Jogar',
      requireCanvas: true,
      actions: [{ type: 'key', value: 'ArrowRight' }],
    }, { timeoutMs: 10_000, evidenceDir });

    expect(result.status).toBe('up');
    expect(result.interaction).toEqual({ executed: true, responded: true, actionsCount: 1 });
    expect(result.evidence?.screenshotPath).toMatch(/^monitoracao\/out\/evidences\//);
    expect(fs.readdirSync(evidenceDir).some((file) => file.endsWith('.png'))).toBe(true);
  } finally {
    fs.rmSync(evidenceDir, { recursive: true, force: true });
  }
});

test('canvas exigido mas ausente resulta em degraded', async ({ page }) => {
  const result = await runCheck(page, { ...route('canvas-ausente-obrigatorio', '/games/2d/canvas-missing/'), requireCanvas: true });
  expect(result.status).toBe('degraded');
  expect(checkById(result.checks, 'canvas-present').status).toBe('fail');
});

test('erro JavaScript no console resulta em degraded', async ({ page }) => {
  const result = await runCheck(page, route('console-error', '/games/2d/console-error/'));
  expect(result.status).toBe('degraded');
  expect(checkById(result.checks, 'javascript-console').status).toBe('fail');
});

test('rota com HTTP 500 resulta em down', async ({ page }) => {
  const result = await runCheck(page, route('broken', '/games/2d/broken/'));

  expect(result.status).toBe('down');
  expect(result.httpStatus).toBe(500);
  expect(result.coverage).toBe('Não declarada');
  expect(checkById(result.checks, 'http-status').status).toBe('fail');
  expect(result.error).toContain('500');
});

test('iframe oculto resulta em degraded sem reprovar o carregamento', async ({ page }) => {
  const result = await runCheck(page, route('iframe-hidden', '/games/2d/iframe-hidden/'));

  expect(result.status).toBe('degraded');
  expect(result.httpStatus).toBe(200);
  expect(result.iframe.present).toBe(true);
  expect(result.iframe.visible).toBe(false);
  expect(checkById(result.checks, 'iframe-present').status).toBe('pass');
  expect(checkById(result.checks, 'iframe-visible').status).toBe('fail');
});

test('pagina sem iframe resulta em degraded com cobertura Catalogo', async ({ page }) => {
  const result = await runCheck(page, route('sem-iframe', '/'));

  expect(result.status).toBe('degraded');
  expect(result.httpStatus).toBe(200);
  expect(result.coverage).toBe('Catálogo');
  expect(result.iframe.present).toBe(false);
  expect(checkById(result.checks, 'iframe-present').status).toBe('fail');
  expect(checkById(result.checks, 'iframe-visible').status).toBe('unknown');
});

test('canvas direto sem iframe opcional resulta em up', async ({ page }) => {
  const result = await runCheck(page, {
    ...route('canvas-direto', '/mock-game.html'),
    requireCanvas: true,
    requireIframe: false,
  });

  expect(result.status).toBe('up');
  expect(result.httpStatus).toBe(200);
  expect(result.iframe.present).toBe(false);
  expect(result.canvas.present).toBe(true);
  expect(result.canvas.visible).toBe(true);
  expect(checkById(result.checks, 'iframe-present').status).toBe('unknown');
  expect(checkById(result.checks, 'iframe-visible').status).toBe('unknown');
});

test('iframe sem canvas mantem up com cobertura Iframe', async ({ page }) => {
  const result = await runCheck(page, route('canvas-missing', '/games/2d/canvas-missing/'));

  expect(result.status).toBe('up');
  expect(result.coverage).toBe('Iframe');
  expect(result.iframe.present).toBe(true);
  expect(result.canvas.present).toBe(false);
  // Ausencia de canvas nao reprova sozinha: o jogo pode nao usar canvas.
  expect(checkById(result.checks, 'canvas-present').status).toBe('unknown');
  expect(checkById(result.checks, 'canvas-dimensions').status).toBe('unknown');
});

test('canvas com dimensao implausivel resulta em degraded', async ({ page }) => {
  const result = await runCheck(page, route('canvas-small', '/games/2d/canvas-small/'));

  expect(result.status).toBe('degraded');
  expect(result.canvas.present).toBe(true);
  expect(result.canvas.visible).toBe(true);
  expect(result.canvas.plausible).toBe(false);
  expect(checkById(result.checks, 'canvas-dimensions').status).toBe('fail');
});

test('canvas oculto resulta em degraded', async ({ page }) => {
  const result = await runCheck(page, route('canvas-hidden', '/games/2d/canvas-hidden/'));

  expect(result.status).toBe('degraded');
  expect(result.canvas.present).toBe(true);
  expect(result.canvas.visible).toBe(false);
  expect(checkById(result.checks, 'canvas-present').status).toBe('pass');
  expect(checkById(result.checks, 'canvas-visible').status).toBe('fail');
});
