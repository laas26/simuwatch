import fs from 'node:fs';
import { DOMAIN_PROOF_PATH, DOMAIN_PROOF_TXT_PREFIX, verifyDomainProof } from './domain-proof.js';
import { asString, isRecord } from './guards.js';
import type { Allowlist, AllowlistRoute, ValidationResult } from './types.js';

const HOST_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/;
const ROUTE_RE = /^\/(?:[A-Za-z0-9._~!$&'()*+,;=:@%/-]*)$/;
const ID_RE = /^[a-z0-9-]+$/;
const KEY_RE = /^(?:Arrow(?:Up|Down|Left|Right)|Space|Escape|[A-Za-z0-9]{1,20})$/;
const CRITICALITIES = new Set(['alta', 'media', 'baixa']);

export interface LiveTargetValidation extends ValidationResult {
  host: string;
  baseUrl: string;
  routes: AllowlistRoute[];
}

export function normalizeHost(host: unknown): string {
  return String(host ?? '').trim().toLowerCase().replace(/\.$/, '');
}

export function validateRoutePath(route: unknown): string | null {
  if (typeof route !== 'string' || !route) return 'Rota ausente.';
  if (!route.startsWith('/')) return `Rota precisa comecar com "/": ${route}`;
  if (route.includes('?') || route.includes('#')) return `Rota nao pode conter query ou fragmento: ${route}`;
  if (route.includes('\\')) return `Rota nao pode conter barra invertida: ${route}`;
  if (route.includes('//')) return `Rota nao pode conter "//": ${route}`;
  if (!ROUTE_RE.test(route)) return `Rota contem caracteres nao permitidos: ${route}`;
  let decoded: string;
  try {
    decoded = decodeURIComponent(route);
  } catch {
    return `Rota com escape invalido: ${route}`;
  }
  if (decoded.split('/').includes('..') || decoded.split('/').includes('.')) {
    return `Rota com segmento de travessia: ${route}`;
  }
  return null;
}

export function validateAllowlist(
  allowlist: unknown,
  { requireRoutes = false }: { requireRoutes?: boolean } = {},
): ValidationResult {
  const errors: string[] = [];
  if (!isRecord(allowlist)) {
    return { ok: false, errors: ['Allowlist precisa ser um objeto JSON.'] };
  }
  if (allowlist.schemaVersion !== 1) errors.push('schemaVersion da allowlist precisa ser 1.');
  if (!Array.isArray(allowlist.hosts)) {
    errors.push('hosts precisa ser uma lista.');
  } else {
    for (const host of allowlist.hosts) {
      const normalized = normalizeHost(host);
      if (!normalized || !HOST_RE.test(normalized)) errors.push(`Host invalido: ${String(host)}`);
    }
  }
  const allowedHosts = new Set(
    Array.isArray(allowlist.hosts) ? allowlist.hosts.map(normalizeHost) : [],
  );
  if (!Array.isArray(allowlist.routes)) {
    errors.push('routes precisa ser uma lista.');
  } else {
    const ids = new Set<string>();
    const paths = new Set<string>();
    for (const [index, entry] of allowlist.routes.entries()) {
      if (!isRecord(entry)) {
        errors.push(`routes[${index}] precisa ser um objeto.`);
        continue;
      }
      if (typeof entry.id !== 'string' || !ID_RE.test(entry.id)) {
        errors.push(`routes[${index}].id invalido.`);
      } else if (ids.has(entry.id)) {
        errors.push(`routes[${index}].id duplicado: ${entry.id}`);
      } else {
        ids.add(entry.id);
      }
      if (typeof entry.name !== 'string' || !entry.name.trim()) {
        errors.push(`routes[${index}].name ausente.`);
      }
      if (entry.host !== undefined) {
        const routeHost = typeof entry.host === 'string' ? normalizeHost(entry.host) : '';
        if (!routeHost || !HOST_RE.test(routeHost)) {
          errors.push(`routes[${index}].host invalido.`);
        } else if (entry.host !== routeHost || !allowedHosts.has(routeHost)) {
          errors.push(`routes[${index}].host precisa ser um host normalizado cadastrado em hosts.`);
        }
      }
      if (entry.readyDelayMs !== undefined
        && (typeof entry.readyDelayMs !== 'number' || !Number.isInteger(entry.readyDelayMs)
          || entry.readyDelayMs < 0 || entry.readyDelayMs > 20_000)) {
        errors.push(`routes[${index}].readyDelayMs precisa ser inteiro entre 0 e 20000.`);
      }
      const routeError = validateRoutePath(entry.path);
      const routePath = asString(entry.path);
      if (routeError) {
        errors.push(`routes[${index}]: ${routeError}`);
      } else if (paths.has(routePath)) {
        errors.push(`routes[${index}].path duplicado: ${routePath}`);
      } else {
        paths.add(routePath);
      }
      if (entry.startButtonSelector !== undefined
        && (typeof entry.startButtonSelector !== 'string' || !entry.startButtonSelector.trim() || entry.startButtonSelector.length > 300)) {
        errors.push(`routes[${index}].startButtonSelector precisa ser texto nao vazio com ate 300 caracteres.`);
      }
      if (entry.startButtonText !== undefined
        && (typeof entry.startButtonText !== 'string' || !entry.startButtonText.trim() || entry.startButtonText.length > 100)) {
        errors.push(`routes[${index}].startButtonText precisa ser texto nao vazio com ate 100 caracteres.`);
      }
      if (entry.startButtonSelector !== undefined && entry.startButtonText !== undefined) {
        errors.push(`routes[${index}] deve usar startButtonSelector ou startButtonText, nao ambos.`);
      }
      if (entry.requireCanvas !== undefined && typeof entry.requireCanvas !== 'boolean') {
        errors.push(`routes[${index}].requireCanvas precisa ser booleano.`);
      }
      if (entry.requireIframe !== undefined && typeof entry.requireIframe !== 'boolean') {
        errors.push(`routes[${index}].requireIframe precisa ser booleano.`);
      }
      if (entry.criticality !== undefined && !CRITICALITIES.has(String(entry.criticality))) {
        errors.push(`routes[${index}].criticality deve ser alta, media ou baixa.`);
      }
      if (entry.actions !== undefined) {
        if (!Array.isArray(entry.actions) || entry.actions.length > 100) {
          errors.push(`routes[${index}].actions precisa ser uma lista com ate 100 comandos.`);
        } else {
          entry.actions.forEach((action: unknown, actionIndex: number) => {
            if (!isRecord(action)) {
              errors.push(`routes[${index}].actions[${actionIndex}] precisa ser um objeto.`);
              return;
            }
            if (action.type === 'key') {
              if (typeof action.value !== 'string' || !KEY_RE.test(action.value)) {
                errors.push(`routes[${index}].actions[${actionIndex}].value contem uma tecla nao permitida.`);
              }
            } else if (action.type === 'click') {
              for (const coordinate of ['x', 'y'] as const) {
                const value = action[coordinate];
                if (value !== undefined && (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 10_000)) {
                  errors.push(`routes[${index}].actions[${actionIndex}].${coordinate} precisa ser numero entre 0 e 10000.`);
                }
              }
            } else {
              errors.push(`routes[${index}].actions[${actionIndex}].type deve ser key ou click.`);
            }
          });
        }
      }
    }
    if (requireRoutes && allowlist.routes.length === 0) {
      errors.push('Nenhuma rota autorizada na allowlist. Testes live permanecem bloqueados.');
    }
  }
  return { ok: errors.length === 0, errors };
}

export function loadAllowlist(file: string): Allowlist {
  const raw = fs.readFileSync(file, 'utf8');
  const parsed: unknown = JSON.parse(raw);
  const result = validateAllowlist(parsed);
  if (!result.ok) {
    throw new Error(`Allowlist invalida em ${file}: ${result.errors.join(' ')}`);
  }
  return parsed as Allowlist;
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

// Alvo de loopback: so aceito com a liberacao explicita da variavel de ambiente
// SIMUWATCH_MONITOR_LOCAL_HTTP=true, usada para executar o modo live contra as
// aplicacoes servidas localmente. Alvos remotos continuam exigindo HTTPS na
// porta 443, sem excecao.
function isLoopbackTarget(url: URL, allowLocalHttp: boolean): boolean {
  return allowLocalHttp && LOOPBACK_HOSTS.has(normalizeHost(url.hostname));
}

export interface LiveTargetOptions {
  allowLocalHttp?: boolean;
}

export function validateLiveTarget(
  baseUrl: string,
  allowlist: unknown,
  { allowLocalHttp = false }: LiveTargetOptions = {},
): LiveTargetValidation {
  const errors: string[] = [];
  const allowlistResult = validateAllowlist(allowlist, { requireRoutes: true });
  errors.push(...allowlistResult.errors);

  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    return {
      ok: false,
      errors: [...errors, 'SIMUWATCH_MONITOR_BASE_URL ausente ou invalida.'],
      host: '',
      baseUrl: '',
      routes: [],
    };
  }

  const localTarget = isLoopbackTarget(url, allowLocalHttp);
  if (url.protocol !== 'https:' && !(localTarget && url.protocol === 'http:')) {
    errors.push('SIMUWATCH_MONITOR_BASE_URL precisa usar HTTPS.');
  }
  if (url.username || url.password) errors.push('SIMUWATCH_MONITOR_BASE_URL nao pode conter credenciais.');
  if (url.search || url.hash) errors.push('SIMUWATCH_MONITOR_BASE_URL nao pode conter query ou fragmento.');
  if (url.pathname !== '/' && url.pathname !== '') {
    errors.push('SIMUWATCH_MONITOR_BASE_URL deve ser uma origem, sem caminho adicional.');
  }
  if (url.port && url.port !== '443' && !localTarget) {
    errors.push('SIMUWATCH_MONITOR_BASE_URL nao pode usar porta diferente de 443.');
  }

  const host = normalizeHost(url.hostname);
  const record = isRecord(allowlist) ? allowlist : {};
  const hosts = Array.isArray(record.hosts) ? record.hosts.map(normalizeHost) : [];
  const routes = (Array.isArray(record.routes) ? record.routes : []) as AllowlistRoute[];
  if (!hosts.includes(host)) {
    errors.push(`Host nao autorizado na allowlist: ${host}`);
  }

  return {
    ok: errors.length === 0,
    errors,
    host,
    baseUrl: url.origin + '/',
    routes,
  };
}

export type DomainProofVerifier = (domain: string) => Promise<boolean>;

export interface LiveTargetProofValidation extends LiveTargetValidation {
  verifiedDomains: string[];
}

export interface LiveProofOptions extends LiveTargetOptions {
  verifyProof?: DomainProofVerifier;
}

function isLoopbackHost(host: string): boolean {
  return LOOPBACK_HOSTS.has(normalizeHost(host));
}

// Alvos efetivos da execucao live: a origem base e cada host de rota distinto.
// Loopback fica de fora porque e a maquina local, não um dominio publico.
function liveTargetDomains(validation: LiveTargetValidation): string[] {
  const domains = new Set<string>();
  if (validation.host && !isLoopbackHost(validation.host)) {
    domains.add(normalizeHost(validation.host));
  }
  for (const route of validation.routes) {
    if (isRecord(route) && typeof route.host === 'string') {
      const host = normalizeHost(route.host);
      if (host && !isLoopbackHost(host)) domains.add(host);
    }
  }
  return [...domains].sort();
}

// Gate de prova de dominio (RF-10, RF-11, RN-5): a allowlist so libera uma
// execucao live depois que cada dominio alvo comprova propriedade por DNS TXT
// ou arquivo HTTPS publico. Sem prova aprovada, a configuracao live e recusada.
export async function validateLiveTargetProof(
  baseUrl: string,
  allowlist: unknown,
  { allowLocalHttp = false, verifyProof = verifyDomainProof }: LiveProofOptions = {},
): Promise<LiveTargetProofValidation> {
  const validation = validateLiveTarget(baseUrl, allowlist, { allowLocalHttp });
  const verifiedDomains: string[] = [];
  if (!validation.ok) {
    return { ...validation, verifiedDomains };
  }

  const errors = [...validation.errors];
  for (const domain of liveTargetDomains(validation)) {
    let verified = false;
    try {
      verified = (await verifyProof(domain)) === true;
    } catch {
      verified = false;
    }
    if (!verified) {
      errors.push(
        `Prova de dominio ausente ou invalida para ${domain}. `
        + `Publique o TXT ${DOMAIN_PROOF_TXT_PREFIX}.${domain} ou o arquivo https://${domain}${DOMAIN_PROOF_PATH}.`,
      );
      continue;
    }
    verifiedDomains.push(domain);
  }

  return {
    ...validation,
    ok: errors.length === 0,
    errors,
    verifiedDomains,
  };
}

export function localHttpEnabled(): boolean {
  return process.env.SIMUWATCH_MONITOR_LOCAL_HTTP === 'true';
}

export function assertRouteAllowed(route: string, allowlist: unknown): void {
  const record = isRecord(allowlist) ? allowlist : {};
  const routes = Array.isArray(record.routes) ? record.routes : [];
  const allowed = routes.some((entry) => isRecord(entry) && entry.path === route);
  if (!allowed) {
    throw new Error(`Rota fora da allowlist: ${route}`);
  }
}
