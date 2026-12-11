import fs from 'node:fs';
import path from 'node:path';
import { validateMonitorIndex, validateMonitorResult } from '../lib/schema.js';
import { sanitizeError } from '../lib/time.js';

const args = process.argv.slice(2);
const file = args[0];
const kind = args.includes('--index') ? 'index' : 'result';

if (!file) {
  console.error('Uso: node scripts/validate-result.ts <arquivo.json> [--index]');
  process.exit(1);
}

try {
  const absolute = path.resolve(process.cwd(), file);
  const data: unknown = JSON.parse(fs.readFileSync(absolute, 'utf8'));
  const validation = kind === 'index' ? validateMonitorIndex(data) : validateMonitorResult(data);
  if (!validation.ok) {
    console.error(`JSON invalido (${kind}):`);
    for (const error of validation.errors) console.error(`- ${error}`);
    process.exit(1);
  }
  console.log(`JSON valido (${kind}): ${absolute}`);
} catch (error) {
  console.error(sanitizeError(error));
  process.exit(1);
}
