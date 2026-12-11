import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

// Captura docs/screenshots/dashboard-preview.png (1440x900) do build real
// servido localmente em /simuwatch/, igual a origem do GitHub Pages.

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const output = path.join(root, 'docs', 'screenshots', 'dashboard-preview.png');
const baseUrl = process.env.SIMUWATCH_PREVIEW_BASE_URL ?? 'http://127.0.0.1:4180/simuwatch/';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(baseUrl, { waitUntil: 'networkidle' });
await page.waitForSelector('.source-banner');
await page.screenshot({ path: output });
await browser.close();

console.log(`Preview salvo em ${output} (${fs.statSync(output).size} bytes)`);
