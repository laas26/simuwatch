import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  loadAllowlist,
  localHttpEnabled,
  validateAllowlist,
  validateLiveTargetProof,
} from '../lib/allowlist.js';
import type { DomainProofVerifier } from '../lib/allowlist.js';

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

export interface ValidateConfigOptions {
  baseUrl?: string;
  allowlistPath?: string;
  mockAllowlistPath?: string;
  allowLocalHttp?: boolean;
  verifyProof?: DomainProofVerifier;
  stdout?: (text: string) => void;
  stderr?: (text: string) => void;
}

export async function runValidateConfig(
  argv: string[],
  options: ValidateConfigOptions = {},
): Promise<number> {
  const args = parseArgs(argv);
  const stdout = options.stdout ?? ((text: string) => console.log(text));
  const stderr = options.stderr ?? ((text: string) => console.error(text));

  try {
    if (args.mode === 'mock') {
      const allowlist = loadAllowlist(
        options.mockAllowlistPath ?? path.join(monitorDir, 'config', 'mock-allowlist.json'),
      );
      const validation = validateAllowlist(allowlist, { requireRoutes: true });
      if (!validation.ok) throw new Error(validation.errors.join(' '));
      stdout(JSON.stringify({
        ok: true,
        mode: 'mock',
        host: '127.0.0.1 (servidor local)',
        routes: allowlist.routes.map((entry) => entry.path),
        note: 'Nenhum dominio de producao e consultado.',
      }, null, 2));
      return 0;
    }

    if (args.mode === 'live') {
      const baseUrl = options.baseUrl ?? process.env.SIMUWATCH_MONITOR_BASE_URL ?? '';
      const allowlist = loadAllowlist(
        options.allowlistPath ?? path.join(monitorDir, 'config', 'allowlist.json'),
      );
      const validation = await validateLiveTargetProof(baseUrl, allowlist, {
        allowLocalHttp: options.allowLocalHttp ?? localHttpEnabled(),
        verifyProof: options.verifyProof,
      });
      if (!validation.ok) throw new Error(validation.errors.join(' '));
      stdout(JSON.stringify({
        ok: true,
        mode: 'live',
        host: validation.host,
        baseUrl: validation.baseUrl,
        routes: validation.routes.map((entry) => entry.path),
        proof: validation.verifiedDomains,
      }, null, 2));
      return 0;
    }

    throw new Error('Use --mode mock ou --mode live.');
  } catch (error) {
    stderr(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  runValidateConfig(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
