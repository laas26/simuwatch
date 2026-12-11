import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadAllowlist, localHttpEnabled, validateAllowlist, validateLiveTarget } from '../lib/allowlist.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const monitorDir = path.resolve(here, '..');

interface Args {
  mode: string;
}

function parseArgs(argv: string[]): Args {
  const args: Args = { mode: '' };
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === '--mode') args.mode = argv[index + 1] ?? '';
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));

try {
  if (args.mode === 'mock') {
    const allowlist = loadAllowlist(path.join(monitorDir, 'config', 'mock-allowlist.json'));
    const validation = validateAllowlist(allowlist, { requireRoutes: true });
    if (!validation.ok) throw new Error(validation.errors.join(' '));
    console.log(JSON.stringify({
      ok: true,
      mode: 'mock',
      host: '127.0.0.1 (servidor local)',
      routes: allowlist.routes.map((entry) => entry.path),
      note: 'Nenhum dominio de producao e consultado.',
    }, null, 2));
  } else if (args.mode === 'live') {
    const baseUrl = process.env.SIMUWATCH_MONITOR_BASE_URL || '';
    const allowlist = loadAllowlist(path.join(monitorDir, 'config', 'allowlist.json'));
    const validation = validateLiveTarget(baseUrl, allowlist, { allowLocalHttp: localHttpEnabled() });
    if (!validation.ok) throw new Error(validation.errors.join(' '));
    console.log(JSON.stringify({
      ok: true,
      mode: 'live',
      host: validation.host,
      baseUrl: validation.baseUrl,
      routes: validation.routes.map((entry) => entry.path),
    }, null, 2));
  } else {
    throw new Error('Use --mode mock ou --mode live.');
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
