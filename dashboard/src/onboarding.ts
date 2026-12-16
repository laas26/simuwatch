// Assistente guiado de onboarding (fase 2, RF-9..RF-12, RN-5).
// Fluxo em 3 passos: URL do domínio -> prova pública de propriedade ->
// allowlist gerada. O estado só libera a allowlist depois que o verificador
// confirma a prova do domínio informado. O módulo é puro (sem DOM e sem Node)
// para rodar no painel estático e ser testado em Node.

export const ONBOARDING_PROOF_TXT_PREFIX = '_simuwatch';
export const ONBOARDING_PROOF_PATH = '/.well-known/simuwatch-proof.txt';

const PROOF_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const MAX_PROOF_BYTES = 4096;
const DEFAULT_PROOF_TIMEOUT_MS = 5000;
const DOH_ENDPOINT = 'https://cloudflare-dns.com/dns-query';

export function normalizeOnboardingDomain(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 254) return null;
  const withoutTrailingDot = trimmed.endsWith('.') ? trimmed.slice(0, -1) : trimmed;
  const lower = withoutTrailingDot.toLowerCase();
  if (!lower || lower.length > 253) return null;
  if (!lower.split('.').every((label) => PROOF_LABEL_RE.test(label))) return null;
  return lower;
}

export function onboardingProofToken(domain: string): string {
  const normalized = normalizeOnboardingDomain(domain);
  if (!normalized) throw new Error('Domínio inválido para prova de propriedade.');
  return `simuwatch-verify=${normalized}`;
}

export interface DomainProofInstructions {
  domain: string;
  token: string;
  txtName: string;
  txtValue: string;
  fileUrl: string;
  fileContent: string;
}

export function proofInstructions(domain: string): DomainProofInstructions {
  const normalized = normalizeOnboardingDomain(domain);
  if (!normalized) throw new Error('Domínio inválido para prova de propriedade.');
  const token = onboardingProofToken(normalized);
  return {
    domain: normalized,
    token,
    txtName: `${ONBOARDING_PROOF_TXT_PREFIX}.${normalized}`,
    txtValue: token,
    fileUrl: `https://${normalized}${ONBOARDING_PROOF_PATH}`,
    fileContent: token,
  };
}

export interface PublicProofOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

function decodeDohTxt(raw: string): string {
  const quoted = raw.match(/"(?:[^"\\]|\\.)*"/g);
  if (!quoted) return raw.trim();
  return quoted.map((part) => {
    try {
      return JSON.parse(part) as string;
    } catch {
      return part.slice(1, -1);
    }
  }).join('').trim();
}

interface DohAnswer {
  type?: number;
  data?: string;
}

// Verificação no navegador: usa apenas canais públicos (DNS TXT via DoH e o
// arquivo HTTPS do domínio), sem credenciais. Qualquer falha fecha o gate.
export async function verifyDomainProofPublic(
  domain: string,
  options: PublicProofOptions = {},
): Promise<boolean> {
  const normalized = normalizeOnboardingDomain(domain);
  if (!normalized) return false;
  const expected = onboardingProofToken(normalized);
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeout = options.timeoutMs ?? DEFAULT_PROOF_TIMEOUT_MS;

  try {
    const query = `${DOH_ENDPOINT}?name=${encodeURIComponent(`${ONBOARDING_PROOF_TXT_PREFIX}.${normalized}`)}&type=TXT`;
    const response = await fetchImpl(query, {
      method: 'GET',
      headers: { accept: 'application/dns-json' },
      signal: AbortSignal.timeout(timeout),
    });
    if (response.ok) {
      const payload = await response.json() as { Answer?: DohAnswer[] };
      if (Array.isArray(payload?.Answer) && payload.Answer.some((answer) => (
        answer?.type === 16
        && typeof answer.data === 'string'
        && decodeDohTxt(answer.data) === expected
      ))) {
        return true;
      }
    }
  } catch {
    // DoH indisponível ou bloqueado: tenta o arquivo público do domínio.
  }

  try {
    const response = await fetchImpl(`https://${normalized}${ONBOARDING_PROOF_PATH}`, {
      method: 'GET',
      redirect: 'error',
      headers: { accept: 'text/plain' },
      signal: AbortSignal.timeout(timeout),
    });
    if (!response.ok) return false;
    const text = await response.text();
    if (text.length > MAX_PROOF_BYTES) return false;
    return text.trim() === expected;
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------
   Contrato da allowlist (mesmas regras de
   monitoracao/lib/allowlist.ts). Exportado para o gerador manual
   e para o assistente de onboarding compartilharem a montagem.
   ------------------------------------------------------------ */

const CONFIG_HOST_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/;
const CONFIG_ROUTE_RE = /^\/(?:[A-Za-z0-9._~!$&'()*+,;=:@%/-]*)$/;
export const CONFIG_KEY_RE = /^(?:Arrow(?:Up|Down|Left|Right)|Space|Escape|[A-Za-z0-9]{1,20})$/;
export const CONFIG_CRITICALITIES = ['alta', 'media', 'baixa'];
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost']);

export interface ConfigTarget {
  host: string;
  path: string;
  origin: string;
  local: boolean;
}

export type ConfigUrlResult = { ok: true; target: ConfigTarget } | { ok: false; error: string };


export function parseConfigUrl(raw: string): ConfigUrlResult {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!value) {
    return { ok: false, error: 'Informe a URL completa do simulador (ex.: https://meu-site.com/simulador/).' };
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { ok: false, error: 'URL inválida. Use o formato https://meu-site.com com o caminho do simulador.' };
  }
  if (url.username || url.password) return { ok: false, error: 'A URL não pode conter usuário ou senha.' };

  const host = url.hostname.toLowerCase();
  const local = LOOPBACK_HOSTS.has(host);
  if (url.protocol === 'http:') {
    if (!local) {
      return { ok: false, error: 'Use HTTPS. http:// só é aceito em 127.0.0.1 ou localhost, com SIMUWATCH_MONITOR_LOCAL_HTTP=true.' };
    }
  } else if (url.protocol !== 'https:') {
    return { ok: false, error: 'A URL precisa começar com https:// (ou http:// em 127.0.0.1 / localhost para testes locais).' };
  }
  if (url.port && url.port !== '443' && !local) {
    return { ok: false, error: 'Alvos remotos não podem usar porta diferente de 443; remova a porta da URL.' };
  }
  if (!host) return { ok: false, error: 'A URL precisa informar o host (ex.: meu-site.com).' };
  if (host === '[::1]') return { ok: false, error: 'Para testes locais use 127.0.0.1 ou localhost.' };
  if (!CONFIG_HOST_RE.test(host)) return { ok: false, error: `Host não aceito pelo contrato da allowlist: ${host}` };

  const path = url.pathname;
  if (!path.startsWith('/')) return { ok: false, error: 'A rota precisa começar com "/".' };
  if (path.includes('?') || path.includes('#') || path.includes('\\') || path.includes('//')) {
    return { ok: false, error: 'A rota não pode conter query, fragmento, barra invertida ou "//".' };
  }
  if (!CONFIG_ROUTE_RE.test(path)) return { ok: false, error: 'A rota contém caracteres não permitidos pelo contrato.' };
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return { ok: false, error: 'A rota tem escape percentual inválido (ex.: %zz).' };
  }
  if (decoded.split('/').some((segment) => segment === '.' || segment === '..')) {
    return { ok: false, error: 'A rota não pode conter segmentos de travessia ("." ou "..").' };
  }

  return { ok: true, target: { host, path, origin: `${url.origin}/`, local } };
}

export function configRouteId(name: string): string {
  const slug = name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100)
    .replace(/-+$/g, '');
  return slug || 'simulador';
}

export interface ConfigDraft {
  name: string;
  target: ConfigTarget;
  criticality: string;
  requireCanvas: boolean;
  requireIframe: boolean;
  startButtonText: string;
  key: string;
}

export function buildAllowlistConfig(draft: ConfigDraft): Record<string, unknown> {
  const route: Record<string, unknown> = {
    id: configRouteId(draft.name),
    name: draft.name,
    path: draft.target.path,
    readyDelayMs: 800,
    requireCanvas: draft.requireCanvas,
    requireIframe: draft.requireIframe,
    criticality: draft.criticality,
  };
  if (draft.startButtonText) route.startButtonText = draft.startButtonText;
  const actions: Record<string, unknown>[] = [];
  if (draft.key) actions.push({ type: 'key', value: draft.key });
  if (actions.length) route.actions = actions;

  return {
    schemaVersion: 1,
    hosts: [draft.target.host],
    routes: [route],
    notes: `Configuracao gerada no painel SimuWatch para ${draft.target.origin}. Substitua monitoracao/config/allowlist.json e revise os alvos autorizados antes de habilitar o modo live (SIMUWATCH_MONITOR_LIVE_ENABLED=true).`,
  };
}

/* ------------------------------------------------------------
   Fluxo guiado do assistente
   ------------------------------------------------------------ */

export type OnboardingStep = 'domain' | 'proof' | 'allowlist';

export interface OnboardingInput {
  name: string;
  url: string;
  criticality?: string;
  requireCanvas?: boolean;
  requireIframe?: boolean;
  startButtonText?: string;
  key?: string;
}

export interface OnboardingProof {
  domain: string;
  verified: true;
}

export interface OnboardingState {
  step: OnboardingStep;
  domain: string | null;
  target: ConfigTarget | null;
  instructions: DomainProofInstructions | null;
  proof: OnboardingProof | null;
  allowlist: Record<string, unknown> | null;
  errors: string[];
}

export type ProofVerifier = (domain: string) => Promise<boolean>;

export interface OnboardingFlowOptions {
  verifyProof?: ProofVerifier;
  buildAllowlist?: (draft: ConfigDraft) => Record<string, unknown>;
}

export interface OnboardingFlow {
  getState(): OnboardingState;
  submitInput(input: OnboardingInput): OnboardingState;
  verifyProof(verifier?: ProofVerifier): Promise<OnboardingState>;
  generateAllowlist(): OnboardingState;
  backToDomain(): OnboardingState;
  reset(): void;
}

function emptyState(): OnboardingState {
  return {
    step: 'domain',
    domain: null,
    target: null,
    instructions: null,
    proof: null,
    allowlist: null,
    errors: [],
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function createOnboardingFlow(options: OnboardingFlowOptions = {}): OnboardingFlow {
  const builder = options.buildAllowlist ?? buildAllowlistConfig;
  let state = emptyState();
  let prepared: ConfigDraft | null = null;

  const snapshot = (): OnboardingState => ({
    ...state,
    errors: [...state.errors],
  });

  const clearProgress = (): void => {
    prepared = null;
    state.target = null;
    state.domain = null;
    state.instructions = null;
    state.proof = null;
    state.allowlist = null;
  };

  const generateAllowlist = (): OnboardingState => {
    if (!state.domain || !state.target || !prepared) {
      clearProgress();
      state.step = 'domain';
      state.errors = ['Informe a URL do domínio antes de gerar a allowlist.'];
      return snapshot();
    }
    if (!state.proof || state.proof.domain !== state.domain) {
      state.allowlist = null;
      state.step = 'proof';
      state.errors = ['Valide a prova de domínio antes de gerar a allowlist.'];
      return snapshot();
    }
    try {
      state.allowlist = builder(prepared);
      state.errors = [];
      state.step = 'allowlist';
    } catch (error) {
      state.allowlist = null;
      state.step = 'proof';
      state.errors = [`Falha ao gerar allowlist: ${errorMessage(error)}`];
    }
    return snapshot();
  };

  const submitInput = (input: OnboardingInput): OnboardingState => {
    const errors: string[] = [];
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    if (!name) errors.push('Informe o nome da aplicação / simulador.');
    else if (name.length > 300) errors.push('O nome pode ter no máximo 300 caracteres.');

    const parsed = parseConfigUrl(input.url);
    if (!parsed.ok) errors.push(parsed.error);

    const criticality = typeof input.criticality === 'string' && input.criticality.trim()
      ? input.criticality.trim()
      : 'media';
    if (!CONFIG_CRITICALITIES.includes(criticality)) {
      errors.push('Selecione uma criticidade válida (alta, media ou baixa).');
    }

    const startButtonText = typeof input.startButtonText === 'string' ? input.startButtonText.trim() : '';
    if (startButtonText.length > 100) errors.push('O texto do botão pode ter no máximo 100 caracteres.');

    const key = typeof input.key === 'string' ? input.key.trim() : '';
    if (key && !CONFIG_KEY_RE.test(key)) errors.push('A tecla selecionada não é aceita pelo contrato.');

    let domain: string | null = null;
    if (parsed.ok) {
      domain = normalizeOnboardingDomain(parsed.target.host);
      if (!domain) errors.push(`Host não aceito para prova de domínio: ${parsed.target.host}`);
    }

    if (errors.length || !parsed.ok || !domain) {
      clearProgress();
      state.step = 'domain';
      state.errors = errors;
      return snapshot();
    }

    const target: ConfigTarget = { ...parsed.target, host: domain };
    state = {
      step: 'proof',
      domain,
      target,
      instructions: proofInstructions(domain),
      proof: null,
      allowlist: null,
      errors: [],
    };
    prepared = {
      name,
      target,
      criticality,
      requireCanvas: input.requireCanvas ?? true,
      requireIframe: input.requireIframe ?? false,
      startButtonText,
      key,
    };
    return snapshot();
  };

  const verifyProof = async (verifier?: ProofVerifier): Promise<OnboardingState> => {
    if (!state.domain || !state.instructions) {
      state.step = 'domain';
      state.allowlist = null;
      state.errors = ['Informe a URL do domínio antes de validar a prova.'];
      return snapshot();
    }
    const verify = verifier ?? options.verifyProof ?? verifyDomainProofPublic;
    let verified = false;
    try {
      verified = (await verify(state.domain)) === true;
    } catch {
      verified = false;
    }
    if (!verified) {
      state.proof = null;
      state.allowlist = null;
      state.step = 'proof';
      state.errors = [
        `Prova de domínio não encontrada para ${state.domain}. Publique o TXT ${state.instructions.txtName} ou o arquivo ${state.instructions.fileUrl} e tente novamente.`,
      ];
      return snapshot();
    }
    state.proof = { domain: state.domain, verified: true };
    state.errors = [];
    return generateAllowlist();
  };

  const backToDomain = (): OnboardingState => {
    state.proof = null;
    state.allowlist = null;
    state.errors = [];
    state.step = 'domain';
    return snapshot();
  };

  const reset = (): void => {
    state = emptyState();
    prepared = null;
  };

  return {
    getState: snapshot,
    submitInput,
    verifyProof,
    generateAllowlist,
    backToDomain,
    reset,
  };
}
