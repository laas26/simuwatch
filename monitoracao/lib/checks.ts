import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { ConsoleMessage, Frame, Locator, Page, Response } from '@playwright/test';
import { deriveMonitorStatus } from './status.js';
import { durationSince, nowIso, sanitizeError, sanitizeText, sanitizeUrl } from './time.js';
import type {
  AllowlistRoute,
  CanvasInfo,
  CanvasSource,
  CheckStatus,
  Coverage,
  IframeInfo,
  MonitorCheck,
  MonitorInteraction,
  MonitorResultEntry,
} from './types.js';

export interface CheckRouteOptions {
  timeoutMs?: number;
  evidenceDir?: string;
}

interface InspectedCanvas {
  info: CanvasInfo;
  locator: Locator | null;
  scope: Page | Frame | null;
}

function emptyCanvas(source: CanvasSource = 'none', inspectable = true): CanvasInfo {
  return {
    present: false,
    visible: false,
    inspectable,
    plausible: false,
    source,
    width: null,
    height: null,
    x: null,
    y: null,
  };
}

function check(
  id: string,
  label: string,
  status: CheckStatus,
  detail: unknown,
  durationMs = 0,
): MonitorCheck {
  return {
    id,
    label,
    status,
    detail: sanitizeText(detail, 2000),
    durationMs,
  };
}

async function inspectCanvas(page: Page, iframeElement: Locator | null, baseUrl: string): Promise<InspectedCanvas> {
  const pageCanvas = page.locator('canvas');
  const pageCanvasCount = await pageCanvas.count().catch(() => 0);
  if (pageCanvasCount > 0) {
    const canvas = pageCanvas.first();
    const visible = await canvas.isVisible().catch(() => false);
    const box = await canvas.boundingBox().catch(() => null);
    return {
      info: {
        present: true,
        visible,
        inspectable: true,
        plausible: Boolean(box && box.width >= 200 && box.height >= 120),
        source: 'page',
        width: box?.width ?? null,
        height: box?.height ?? null,
        x: box?.x ?? null,
        y: box?.y ?? null,
      },
      locator: canvas,
      scope: page,
    };
  }

  if (!iframeElement) return { info: emptyCanvas('none', true), locator: null, scope: null };

  try {
    const frameHandle = await iframeElement.elementHandle();
    const frame = await frameHandle?.contentFrame();
    if (!frame) return { info: emptyCanvas('iframe', false), locator: null, scope: null };

    // Playwright can automate cross-origin frames, but this monitor deliberately
    // observes only same-origin simulator DOM. Keep the cross-origin result unknown.
    const frameUrl = frame.url();
    if (frameUrl && frameUrl !== 'about:blank'
      && new URL(frameUrl).origin !== new URL(baseUrl).origin) {
      return { info: emptyCanvas('iframe', false), locator: null, scope: null };
    }

    const frameCanvas = frame.locator('canvas');
    const count = await frameCanvas.count().catch(() => 0);
    if (count === 0) return { info: emptyCanvas('iframe', true), locator: null, scope: frame };

    const canvas = frameCanvas.first();
    const visible = await canvas.isVisible().catch(() => false);
    const box = await canvas.boundingBox().catch(() => null);
    return {
      info: {
        present: true,
        visible,
        inspectable: true,
        plausible: Boolean(box && box.width >= 200 && box.height >= 120),
        source: 'iframe',
        width: box?.width ?? null,
        height: box?.height ?? null,
        x: box?.x ?? null,
        y: box?.y ?? null,
      },
      locator: canvas,
      scope: frame,
    };
  } catch {
    return { info: emptyCanvas('iframe', false), locator: null, scope: null };
  }
}

function screenshotHash(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex');
}

async function executeInteraction(
  page: Page,
  inspected: InspectedCanvas,
  entry: AllowlistRoute,
): Promise<MonitorInteraction | undefined> {
  const configured = Boolean(entry.startButtonSelector || entry.startButtonText || entry.actions?.length);
  if (!configured) return undefined;
  const { locator: canvas, scope } = inspected;
  if (!canvas || !scope || !inspected.info.visible) {
    return { executed: false, responded: null, actionsCount: 0 };
  }

  let started = false;
  if (entry.startButtonSelector || entry.startButtonText) {
    const scopes: Array<Page | Frame> = scope === page ? [page] : [scope, page];
    for (const buttonScope of scopes) {
      try {
        const button = entry.startButtonSelector
          ? buttonScope.locator(entry.startButtonSelector).first()
          : buttonScope.getByText(entry.startButtonText as string, { exact: true }).first();
        if (await button.isVisible() && !await button.evaluate((element) => Boolean(element.closest('form')))) {
          await button.click({ timeout: 2_000 });
          started = true;
          await page.waitForTimeout(250);
          break;
        }
      } catch {
        // A missing optional start control does not prevent the remaining checks.
      }
    }
  }

  try {
    const box = await canvas.boundingBox();
    if (!box || box.width <= 0 || box.height <= 0) {
      return { executed: started, responded: null, actionsCount: 0 };
    }
    await canvas.click({ position: { x: box.width / 2, y: box.height / 2 }, timeout: 2_000 });
    const beforeBuffer = await canvas.screenshot({ animations: 'disabled', timeout: 3_000 });
    let actionsCount = 0;

    for (const action of entry.actions ?? []) {
      try {
        if (action.type === 'key') {
          await page.keyboard.press(action.value);
        } else {
          const currentBox = await canvas.boundingBox();
          if (!currentBox) break;
          const x = Math.min(action.x ?? currentBox.width / 2, Math.max(0, currentBox.width - 1));
          const y = Math.min(action.y ?? currentBox.height / 2, Math.max(0, currentBox.height - 1));
          await canvas.click({ position: { x, y }, timeout: 2_000 });
        }
        actionsCount += 1;
        await page.waitForTimeout(200);
      } catch {
        break;
      }
    }

    const afterBuffer = await canvas.screenshot({ animations: 'disabled', timeout: 3_000 }).catch(() => null);
    const responded = afterBuffer ? screenshotHash(beforeBuffer) !== screenshotHash(afterBuffer) : null;
    return {
      executed: started || actionsCount > 0,
      responded,
      actionsCount,
    };
  } catch {
    return { executed: started, responded: null, actionsCount: 0 };
  }
}

async function saveEvidence(page: Page, entry: AllowlistRoute, evidenceDir?: string): Promise<string | undefined> {
  if (!evidenceDir) return undefined;
  try {
    fs.mkdirSync(evidenceDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const fileName = `${entry.id}-${stamp}.png`;
    const absolutePath = path.join(evidenceDir, fileName);
    await page.screenshot({ path: absolutePath, animations: 'disabled', timeout: 5_000 });
    return `monitoracao/out/evidences/${fileName}`;
  } catch {
    return undefined;
  }
}

function checksFor({
  navigationError,
  httpStatus,
  iframe,
  requireIframe,
  canvas,
  requireCanvas,
  consoleErrors,
}: {
  navigationError: string | null;
  httpStatus: number | null;
  iframe: IframeInfo;
  requireIframe: boolean;
  canvas: CanvasInfo;
  requireCanvas: boolean;
  consoleErrors: string[];
}): MonitorCheck[] {
  const httpCheck = navigationError
    ? check('http-status', 'Resposta HTTP', 'fail', navigationError)
    : !Number.isInteger(httpStatus)
      ? check('http-status', 'Resposta HTTP', 'unknown', 'Nenhuma resposta HTTP observada.')
      : check(
        'http-status',
        'Resposta HTTP',
        (httpStatus as number) >= 200 && (httpStatus as number) < 400 ? 'pass' : 'fail',
        String(httpStatus),
      );

  const iframePresent = check(
    'iframe-present',
    'Iframe presente',
    iframe.present ? 'pass' : requireIframe ? 'fail' : 'unknown',
    iframe.present
      ? 'Elemento iframe localizado.'
      : requireIframe
        ? 'Nenhum iframe localizado na pagina.'
        : 'Iframe nao exigido para esta rota; verificacao nao aplicavel.',
  );

  const iframeVisible = check(
    'iframe-visible',
    'Iframe visivel',
    !iframe.present ? 'unknown' : iframe.visible ? 'pass' : 'fail',
    !iframe.present
      ? 'Nao avaliado porque o iframe nao existe.'
      : iframe.visible
        ? 'Iframe visivel.'
        : 'Iframe existe, mas nao esta visivel.',
  );

  let canvasPresent: MonitorCheck;
  if (!canvas.inspectable) {
    canvasPresent = check(
      'canvas-present',
      'Canvas presente',
      'unknown',
      'Iframe nao inspecionavel (origem restrita ou frame indisponivel).',
    );
  } else if (canvas.present) {
    canvasPresent = check('canvas-present', 'Canvas presente', 'pass', `Canvas localizado em ${canvas.source}.`);
  } else {
    canvasPresent = check(
      'canvas-present',
      'Canvas presente',
      requireCanvas ? 'fail' : 'unknown',
      requireCanvas
        ? 'O catálogo exige canvas, mas nenhum foi localizado.'
        : 'Nenhum canvas localizado; a pagina pode nao usar canvas. Isso nao reprova sozinho.',
    );
  }

  const canvasVisible = check(
    'canvas-visible',
    'Canvas visivel',
    !canvas.inspectable || !canvas.present ? 'unknown' : canvas.visible ? 'pass' : 'fail',
    !canvas.inspectable
      ? 'Nao avaliado porque o conteudo do iframe nao pode ser inspecionado.'
      : !canvas.present
        ? 'Nao avaliado porque nao ha canvas.'
        : canvas.visible
          ? 'Canvas visivel.'
          : 'Canvas existe, mas nao esta visivel.',
  );

  const canvasDimensions = check(
    'canvas-dimensions',
    'Dimensoes plausiveis do canvas',
    !canvas.inspectable || !canvas.present ? 'unknown' : canvas.plausible ? 'pass' : 'fail',
    !canvas.inspectable
      ? 'Nao avaliado porque o conteudo do iframe nao pode ser inspecionado.'
      : !canvas.present
        ? 'Nao avaliado porque nao ha canvas.'
        : `${Math.round(canvas.width ?? 0)}x${Math.round(canvas.height ?? 0)} CSS px (minimo esperado: 200x120).`,
  );

  const consoleCheck = check(
    'javascript-console',
    'Erros JavaScript no console',
    consoleErrors.length ? 'fail' : 'pass',
    consoleErrors.length ? consoleErrors.join(' | ') : 'Nenhum erro JavaScript observado.',
  );

  return [httpCheck, iframePresent, iframeVisible, canvasPresent, canvasVisible, canvasDimensions, consoleCheck];
}

export async function checkRoute(
  page: Page,
  baseUrl: string,
  entry: AllowlistRoute,
  options: CheckRouteOptions = {},
): Promise<MonitorResultEntry> {
  const startedMs = Date.now();
  const startedAt = nowIso();
  const timeout = Number.isFinite(options.timeoutMs) ? (options.timeoutMs as number) : 20_000;

  let targetUrl: string;
  try {
    targetUrl = new URL(entry.path, baseUrl).href;
  } catch (error) {
    return {
      id: entry.id,
      name: entry.name,
      route: entry.path,
      ...(entry.criticality ? { criticality: entry.criticality } : {}),
      status: 'unknown',
      tested: false,
      coverage: 'Não declarada',
      httpStatus: null,
      durationMs: durationSince(startedMs),
      startedAt,
      finishedAt: nowIso(),
      error: sanitizeError(error),
      iframe: { present: false, visible: false, src: null, title: null },
      canvas: emptyCanvas('none', false),
      checks: [check('url', 'URL alvo valida', 'fail', sanitizeError(error))],
    };
  }

  let response: Response | null = null;
  let navigationError: string | null = null;
  const consoleErrors: string[] = [];
  const onConsole = (message: ConsoleMessage): void => {
    if (message.type() === 'error' && consoleErrors.length < 20) {
      consoleErrors.push(sanitizeText(message.text(), 500));
    }
  };
  page.on('console', onConsole);
  let iframe: IframeInfo = { present: false, visible: false, src: null, title: null };
  let inspected: InspectedCanvas = { info: emptyCanvas('none', true), locator: null, scope: null };

  try {
    response = await page.goto(targetUrl, {
      waitUntil: 'domcontentloaded',
      timeout,
    });
  } catch (error) {
    navigationError = sanitizeError(error);
  }

  const httpStatus = response ? response.status() : null;

  if (!navigationError) {
    await page.waitForLoadState('load', { timeout: Math.min(timeout, 10_000) }).catch(() => {});
    await page.waitForTimeout(500);
    if (entry.readyDelayMs) await page.waitForTimeout(entry.readyDelayMs);

    if (httpStatus !== null && httpStatus >= 200 && httpStatus < 400) {
      const iframeLocator = page.locator('iframe');
      const iframeCount = await iframeLocator.count().catch(() => 0);
      let iframeElement: Locator | null = null;

      if (iframeCount > 0) {
        iframeElement = iframeLocator.first();
        iframe = {
          present: true,
          visible: await iframeElement.isVisible().catch(() => false),
          src: sanitizeUrl(await iframeElement.getAttribute('src').catch(() => null), baseUrl),
          title: sanitizeText(await iframeElement.getAttribute('title').catch(() => null), 500) || null,
        };
      }

      inspected = await inspectCanvas(page, iframeElement, baseUrl);
    }
  }

  const canvas = inspected.info;
  const requireIframe = entry.requireIframe !== false;
  const interaction = await executeInteraction(page, inspected, entry);
  const evidencePath = await saveEvidence(page, entry, options.evidenceDir);
  const checks = checksFor({
    navigationError,
    httpStatus,
    iframe,
    requireIframe,
    canvas,
    requireCanvas: entry.requireCanvas === true,
    consoleErrors,
  });
  if (options.evidenceDir) {
    checks.push(check(
      'evidence-screenshot',
      'Screenshot final capturado',
      evidencePath ? 'pass' : 'fail',
      evidencePath ? 'Captura salva no diretório local de evidências.' : 'Não foi possível salvar o screenshot final.',
    ));
  }
  if (interaction) {
    checks.push(check(
      'interaction-response',
      'Resposta visual a interação',
      interaction.responded === null ? 'unknown' : interaction.responded ? 'pass' : 'fail',
      interaction.responded === null
        ? 'Interação não verificável (canvas inacessível ou captura indisponível).'
        : interaction.responded
          ? 'Os pixels do canvas mudaram após os comandos permitidos.'
          : 'Os pixels do canvas permaneceram iguais após os comandos permitidos.',
    ));
  }
  const status = deriveMonitorStatus({
    tested: true,
    navigationError,
    httpStatus,
    iframe,
    requireIframe,
    canvas,
    requireCanvas: entry.requireCanvas === true,
    interaction,
    consoleErrors,
    ...(options.evidenceDir ? { evidenceCaptured: Boolean(evidencePath) } : {}),
  });
  const coverage: Coverage = interaction?.responded !== undefined
    ? 'Interação visual'
    : canvas.inspectable && canvas.present
      ? 'Renderização'
    : iframe.present
      ? 'Iframe'
      : httpStatus !== null && httpStatus >= 200 && httpStatus < 400
        ? 'Catálogo'
        : 'Não declarada';

  const failedCheck = checks.find((item) => item.status === 'fail');
  const error = navigationError
    ?? (status === 'degraded' && failedCheck ? failedCheck.detail : null)
    ?? (status === 'down' && httpStatus !== null ? `HTTP ${httpStatus}` : null);

  const safeUrl = sanitizeUrl(targetUrl);
  const finishedAt = nowIso();

  return {
    id: entry.id,
    name: entry.name,
    route: entry.path,
    ...(entry.criticality ? { criticality: entry.criticality } : {}),
    // O contrato publica URL clicável apenas para alvos HTTPS (live). No modo
    // mock a origem é loopback HTTP e fica representada apenas por `route`.
    ...(safeUrl && safeUrl.startsWith('https://') ? { url: safeUrl } : {}),
    status,
    tested: true,
    coverage,
    httpStatus,
    durationMs: durationSince(startedMs),
    startedAt,
    finishedAt,
    error,
    iframe,
    canvas,
    checks,
    ...(evidencePath ? { evidence: { screenshotPath: evidencePath } } : {}),
    ...(interaction ? { interaction } : {}),
  };
}
