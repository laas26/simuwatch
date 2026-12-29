import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { syncEvidencePaths } from '../lib/evidence-sync.js';
import { readJson, writeJson } from '../lib/normalize.js';
import type { MonitorResult } from '../lib/types.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const monitorDir = path.resolve(here, '..');

// Uso: tsx scripts/sync-evidence-paths.ts <arquivo-de-resultado>. O script é
// um no-op para resultados mock e para arquivos ausentes (a validação
// posterior acusa um resultado que não existe). Roda antes da validação para
// que o JSON publicado seja exatamente o JSON validado.
const target = path.resolve(process.cwd(), process.argv[2] ?? 'out/result.json');
if (!fs.existsSync(target)) {
  console.log(JSON.stringify({ target, skipped: 'resultado ausente' }));
  process.exit(0);
}

const result = readJson(target) as MonitorResult;
const summary = syncEvidencePaths(result, {
  evidenceRoot: path.join(monitorDir, '..', 'dashboard', 'public', 'evidences'),
});
writeJson(target, result);
console.log(JSON.stringify({ target, ...summary }, null, 2));
