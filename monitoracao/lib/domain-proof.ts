import { resolveTxt as resolveDnsTxt } from 'node:dns/promises';

// Prova publica de propriedade de dominio (RF-10, RF-11, RN-5): o dono publica
// um TXT em _simuwatch.<dominio> ou um arquivo em
// https://<dominio>/.well-known/simuwatch-proof.txt. O token e derivado do
// proprio dominio, sem estado nem credenciais.
export const DOMAIN_PROOF_TXT_PREFIX = '_simuwatch';
export const DOMAIN_PROOF_PATH = '/.well-known/simuwatch-proof.txt';

export interface DomainProofOptions {
  resolveTxt?: (name: string) => Promise<string[][]>;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

const MAX_PROOF_BYTES = 4096;
const DEFAULT_TIMEOUT_MS = 5000;
const LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export function normalizeDomain(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 254) return null;
  const withoutTrailingDot = trimmed.endsWith('.') ? trimmed.slice(0, -1) : trimmed;
  const lower = withoutTrailingDot.toLowerCase();
  if (!lower || lower.length > 253) return null;
  const labels = lower.split('.');
  if (!labels.every((label) => LABEL_RE.test(label))) return null;
  return lower;
}

export function domainProofToken(domain: string): string {
  const normalized = normalizeDomain(domain);
  if (!normalized) {
    throw new Error('Dominio invalido para prova de propriedade.');
  }
  return `simuwatch-verify=${normalized}`;
}

function txtMatches(records: unknown, expected: string): boolean {
  if (!Array.isArray(records)) return false;
  return records.some((chunks) => Array.isArray(chunks)
    && chunks.every((chunk) => typeof chunk === 'string')
    && chunks.join('').trim() === expected);
}

export async function verifyDomainProof(
  domain: string,
  options: DomainProofOptions = {},
): Promise<boolean> {
  const normalized = normalizeDomain(domain);
  if (!normalized) return false;
  const expected = domainProofToken(normalized);

  const resolver = options.resolveTxt ?? ((name: string) => resolveDnsTxt(name));
  try {
    const records = await resolver(`${DOMAIN_PROOF_TXT_PREFIX}.${normalized}`);
    if (txtMatches(records, expected)) return true;
  } catch {
    // Sem TXT ou resolucao indisponivel: tenta o arquivo publico do dominio.
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  try {
    const response = await fetchImpl(`https://${normalized}${DOMAIN_PROOF_PATH}`, {
      method: 'GET',
      redirect: 'error',
      headers: { accept: 'text/plain' },
      signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });
    if (!response.ok) return false;
    const text = await response.text();
    if (text.length > MAX_PROOF_BYTES) return false;
    return text.trim() === expected;
  } catch {
    return false;
  }
}
