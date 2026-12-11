import fs from 'node:fs';
import path from 'node:path';
import { sanitizeError } from '../lib/time.js';
import type { MonitorResult } from '../lib/types.js';

const file = process.argv.slice(2)[0];
if (!file) {
  console.error('Uso: node scripts/read-status.ts <resultado.json>');
  process.exit(1);
}

try {
  const absolute = path.resolve(process.cwd(), file);
  const result: Partial<MonitorResult> = JSON.parse(fs.readFileSync(absolute, 'utf8'));
  const failed = !Array.isArray(result.monitors)
    || result.monitors.some((monitor) => monitor.status !== 'up');
  console.log(`overall_status=${result.overallStatus}`);
  console.log(`tests_failed=${failed ? 'true' : 'false'}`);
} catch (error) {
  console.error(sanitizeError(error));
  process.exit(1);
}
