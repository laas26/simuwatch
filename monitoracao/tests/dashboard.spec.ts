import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { createDashboardServer } from './dashboard-server.js';
import type { MonitorMode } from './dashboard-server.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const reportFixture = path.resolve(here, '../fixtures/playwright-report.example.json');

// Cada teste sobe o proprio servidor do painel no modo de fixture desejado.
// O painel servido e a compilacao de dashboard/dist gerada no globalSetup.
// O servidor e encerrado quando a pagina do teste e fechada pelo Playwright.
async function openDashboard(page: Page, monitorMode: MonitorMode): Promise<void> {
  const server = await createDashboardServer({ port: 0, monitorMode });
  page.once('close', () => { void server.close(); });
  await page.goto(`${server.url}dashboard/`);
}

test('modo ready exibe dados automaticos, run e historico publicado', async ({ page }) => {
  await openDashboard(page, 'ready');

  const banner = page.locator('.source-banner.source-monitor');
  await expect(banner).toBeVisible();
  await expect(banner).toContainText('DADOS AUTOMÁTICOS');
  await expect(banner).toContainText('run 1001');
  await expect(banner).toContainText('MOCK LOCAL');
  await expect(banner).toContainText('1 no ar');

  const history = page.locator('.monitor-history-panel');
  await expect(history).toBeVisible();
  await expect(history.locator('.history-row')).toHaveCount(2);
  await expect(history.locator('.history-link').first()).toHaveAttribute(
    'href',
    './monitor-data/history/2026/12/07/1001-1.json',
  );
});

test('cenarios mock carregam a partir do modo ready publicado', async ({ page }) => {
  await openDashboard(page, 'ready');
  await expect(page.locator('.source-banner')).toContainText('DADOS AUTOMÁTICOS');

  await page.locator('[data-action="use-mock"]').click();
  await expect(page.locator('#toast')).toContainText('Cenários mock carregados');
  await expect(page.locator('.source-banner')).toContainText('CENÁRIOS MOCK');
  await expect(page.locator('.source-banner')).toContainText('Capturas sintéticas dos cenários de teste');
  await expect(page.locator('.execution-gallery')).toContainText('Cenários mock');
});

test('modo pages entrega o build real sem fixtures', async ({ page }) => {
  await openDashboard(page, 'pages');

  const banner = page.locator('.source-banner');
  await expect(banner).toContainText('EXECUÇÃO REAL');
  await expect(page.locator('.execution-card')).toHaveCount(2);
  await expect(page.locator('.criticality-chip')).toHaveCount(2);
  await expect.poll(() => page.locator('.execution-image-link img').first().evaluate(
    (image) => (image as { naturalWidth: number }).naturalWidth,
  )).toBeGreaterThan(1);

  await page.locator('[data-action="use-mock"]').click();
  await expect(page.locator('.source-banner')).toContainText('CENÁRIOS MOCK');
  await expect(page.locator('.source-banner')).toContainText('Capturas sintéticas dos cenários de teste');
  await expect(page.locator('.execution-card')).toHaveCount(5);
});

test('execução real empacotada abre por padrão, exibe screenshots e alterna para cenários mock', async ({ page }) => {
  await openDashboard(page, 'packaged-live');

  const banner = page.locator('.source-banner.source-monitor');
  await expect(banner).toContainText('EXECUÇÃO REAL MAIS RECENTE');
  await expect(banner).toContainText('LIVE');
  await expect(page.locator('.execution-card')).toHaveCount(2);
  await expect(page.locator('.execution-image-link img')).toHaveCount(2);
  await expect.poll(() => page.locator('.execution-image-link img').first().evaluate(
    (image) => (image as { naturalWidth: number }).naturalWidth,
  )).toBeGreaterThan(1);
  await expect(page.locator('.metric-card').nth(1)).toContainText('2 / 2');

  await page.locator('[data-action="use-mock"]').click();
  await expect(page.locator('.source-banner.source-monitor')).toContainText('CENÁRIOS MOCK');
  await expect(page.locator('.execution-gallery')).toContainText('Cenários mock');
  await expect(page.locator('.execution-card')).toHaveCount(2);
  await expect(page.locator('.attention-count')).toContainText('01');

  await page.locator('.heading-actions [data-action="use-live"]').click();
  await expect(page.locator('.source-banner.source-monitor')).toContainText('EXECUÇÃO REAL MAIS RECENTE');
  await expect(page.locator('.execution-card')).toHaveCount(2);
});

test('modo missing mantem painel demonstrativo com aviso', async ({ page }) => {
  await openDashboard(page, 'missing');

  await expect(page.locator('.source-banner.source-demo')).toBeVisible();
  const note = page.locator('.monitor-inline-note');
  await expect(note).toBeVisible();
  await expect(note).toContainText('Sem dados automáticos publicados.');
});

test('modo invalido nao renderiza payload quebrado', async ({ page }) => {
  await openDashboard(page, 'invalid');

  await expect(page.locator('.source-banner.source-demo')).toBeVisible();
  const note = page.locator('.monitor-inline-note.monitor-inline-warn');
  await expect(note).toBeVisible();
  await expect(note).toContainText('Dados automáticos indisponíveis.');
  await expect(note).toContainText('JSON inválido em latest.json');
});

test('modo stale sinaliza resultado fora da janela de 12 horas', async ({ page }) => {
  await openDashboard(page, 'stale');

  const banner = page.locator('.source-banner.source-stale');
  await expect(banner).toBeVisible();
  await expect(banner).toContainText('DADOS AUTOMÁTICOS DESATUALIZADOS');
  await expect(banner).toContainText('VERIFICAR WORKFLOW');
  await expect(page.locator('.monitor-alert').first()).toBeVisible();
});

test('modo index-missing mostra resultado atual sem historico', async ({ page }) => {
  await openDashboard(page, 'index-missing');

  await expect(page.locator('.source-banner.source-monitor')).toBeVisible();
  const history = page.locator('.monitor-history-panel');
  await expect(history).toBeVisible();
  await expect(history).toContainText('Índice histórico não publicado');
});

test('modo error avisa indisponibilidade sem quebrar a interface', async ({ page }) => {
  await openDashboard(page, 'error');

  await expect(page.locator('.source-banner.source-demo')).toBeVisible();
  const note = page.locator('.monitor-inline-note.monitor-inline-warn');
  await expect(note).toBeVisible();
  await expect(note).toContainText('Dados automáticos indisponíveis.');
  // A interface continua utilizavel em modo demonstrativo.
  await expect(page.locator('.nav-link[data-view="inventory"]')).toBeVisible();
});

test('inventario lista os 2 simuladores proprios e runbooks abrem normalmente', async ({ page }) => {
  await openDashboard(page, 'missing');

  await page.locator('.nav-link[data-view="inventory"]').click();
  await expect(page.locator('.inventory-table tbody tr')).toHaveCount(2);

  await page.locator('.nav-link[data-view="runbooks"]').click();
  await expect(page.locator('.runbook-tab')).toHaveCount(5);
  await expect(page.locator('.runbook-content')).toContainText('SINAL DE ENTRADA');
});

test('importacao tem uma unica entrada e explica os formatos aceitos', async ({ page }) => {
  await openDashboard(page, 'missing');

  await expect(page.locator('[data-action="open-import"]')).toHaveCount(1);
  await expect(page.locator('.import-hint')).toContainText('Relatório Playwright');
  await expect(page.locator('.import-hint')).toContainText('resultado do monitor');
  await expect(page.locator('.hero-actions [data-action="open-import"]')).toHaveCount(0);
});

test('guia explica finalidade, origens e limites do painel', async ({ page }) => {
  await openDashboard(page, 'ready');

  await page.locator('.nav-link[data-view="guide"]').click();
  await expect(page.locator('.nav-link[data-view="guide"]')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.page-heading h1')).toHaveText('Como usar o SimuWatch');
  await expect(page.locator('.guide-source-grid')).toContainText('Relatório Playwright');
  await expect(page.locator('.guide-source-grid')).toContainText('Resultado do monitor');
  await expect(page.locator('.guide-status-grid')).toContainText('Não testado');
  await expect(page.locator('.guide-limits')).toContainText('Não aprova simulador sem teste');
  await expect(page.locator('.source-banner')).toHaveCount(0);
  await expect(page.locator('[data-action="open-import"]')).toHaveCount(0);
});

test('importacao local do relatorio Playwright troca a origem dos dados', async ({ page }) => {
  await openDashboard(page, 'missing');

  await page.setInputFiles('#report-file', reportFixture);
  const banner = page.locator('.source-banner.source-imported');
  await expect(banner).toBeVisible();
  await expect(banner).toContainText('RELATÓRIO IMPORTADO LOCALMENTE');
  await expect(banner).toContainText('playwright-report.example.json');
});

test('importacao do resultado normalizado mostra interação e screenshot no detalhe', async ({ page }) => {
  await openDashboard(page, 'missing');
  const result = JSON.parse(fs.readFileSync(path.resolve(here, '../fixtures/monitor-result.example.json'), 'utf8'));
  result.monitors[0].evidence = { screenshotPath: 'monitoracao/out/evidences/mock-2026-12-08T12-00-00-000Z.png' };
  result.monitors[0].interaction = { executed: true, responded: true, actionsCount: 2 };

  await page.setInputFiles('#report-file', {
    name: 'live-report.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(result)),
  });
  await expect(page.locator('.source-banner.source-monitor')).toBeVisible();
  await page.locator('.nav-link[data-view="inventory"]').click();
  await page.locator('.row-action[data-id="arena-sumo"]').click();
  await expect(page.locator('.monitor-facts')).toContainText('resposta visual detectada');
  await expect(page.locator('.evidence-image-link img')).toHaveAttribute(
    'src',
    '../monitoracao/out/evidences/mock-2026-12-08T12-00-00-000Z.png',
  );
});

test('inventario exibe criticidade declarada sem inventar valor ausente', async ({ page }) => {
  await openDashboard(page, 'ready');
  await page.locator('.nav-link[data-view="inventory"]').click();

  const alta = page.locator('.inventory-table tbody tr', { hasText: 'Arena de Robôs' });
  await expect(alta.locator('.criticality-chip')).toContainText('CRITICIDADE ALTA');

  const semValor = page.locator('.inventory-table tbody tr', { hasText: 'Navegação em Labirinto' });
  await expect(semValor.locator('.criticality-chip')).toHaveCount(0);
});

test('execucao real empacotada exibe criticidade em cada card', async ({ page }) => {
  await openDashboard(page, 'packaged-live');

  const cards = page.locator('.execution-card');
  await expect(cards.nth(0).locator('.criticality-chip')).toContainText('CRITICIDADE ALTA');
  await expect(cards.nth(1).locator('.criticality-chip')).toContainText('CRITICIDADE MÉDIA');
});

test('atualizacao automatica busca o resultado de novo apos cinco minutos', async ({ page }) => {
  let latestRequests = 0;
  page.on('request', (request) => {
    if (request.url().includes('monitor-data/latest.json')) latestRequests += 1;
  });

  await page.clock.install();
  await openDashboard(page, 'ready');

  const banner = page.locator('.source-banner.source-monitor');
  await expect(banner).toBeVisible();
  await expect(banner.locator('.monitor-refresh-note')).toContainText('Dados carregados agora');
  await expect(banner.locator('.monitor-refresh-note')).toContainText('verificação automática a cada 5 min');
  const initialRequests = latestRequests;

  await page.clock.fastForward(5 * 60_000 + 1000);
  await expect.poll(() => latestRequests).toBeGreaterThan(initialRequests);
});

test('modo demonstrativo usa a criticidade ilustrativa do catálogo', async ({ page }) => {
  await openDashboard(page, 'missing');
  await expect(page.locator('.source-banner.source-demo')).toContainText('Criticidade ilustrativa');
  await page.locator('.nav-link[data-view="inventory"]').click();

  const labirinto = page.locator('.inventory-table tbody tr', { hasText: 'Navegação em Labirinto' });
  await expect(labirinto.locator('.criticality-chip')).toContainText('CRITICIDADE MÉDIA');
});

test('filtros vivem na URL e voltam ao recarregar', async ({ page }) => {
  await openDashboard(page, 'ready');
  await page.locator('.nav-link[data-view="inventory"]').click();

  await page.locator('#search-filter').fill('labirinto');
  await expect(page).toHaveURL(/[?&]q=labirinto/);
  await page.locator('#status-filter').selectOption('degraded');
  await expect(page).toHaveURL(/[?&]status=degraded/);
  await expect(page.locator('.inventory-table tbody tr')).toHaveCount(1);

  await page.reload();
  await page.locator('.nav-link[data-view="inventory"]').click();
  await expect(page.locator('#search-filter')).toHaveValue('labirinto');
  await expect(page.locator('#status-filter')).toHaveValue('degraded');
  await expect(page.locator('.inventory-table tbody tr')).toHaveCount(1);
});
