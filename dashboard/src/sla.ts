// Adaptador e validador do payload de SLA gerado por build:sla.
// O painel valida o JSON antes de renderizar; payload invalido nao substitui
// a ausencia de dados por um grafico enganoso (RN-4, RN-6).

export const SLA_SCHEMA_VERSION = '1.0.0';

const WEEK_RE = /^\d{4}-W(?:0[1-9]|[1-4]\d|5[0-3])$/;
const MAX_POINTS = 5000;

export interface SlaAvailabilityPoint {
  route: string;
  week: string;
  availability: number;
}

export interface SlaResponseTimePoint {
  route: string;
  week: string;
  averageDurationMs: number;
}

export interface SlaReport {
  schemaVersion: string;
  generatedAt: string;
  availability: SlaAvailabilityPoint[];
  responseTime: SlaResponseTimePoint[];
  routes: string[];
}

export interface SlaValidationResult {
  ok: boolean;
  errors: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function compareText(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

export function validateSlaPayload(payload: unknown): SlaValidationResult {
  const errors: string[] = [];
  if (!isRecord(payload)) {
    return { ok: false, errors: ['payload precisa ser um objeto JSON'] };
  }

  if (payload.schemaVersion !== SLA_SCHEMA_VERSION) {
    errors.push(`schemaVersion deve ser ${SLA_SCHEMA_VERSION}`);
  }
  if (typeof payload.generatedAt !== 'string' || Number.isNaN(Date.parse(payload.generatedAt))) {
    errors.push('generatedAt precisa ser uma data ISO valida');
  }
  if (!Array.isArray(payload.availability)) {
    errors.push('availability precisa ser uma lista');
  } else {
    if (payload.availability.length > MAX_POINTS) errors.push('availability excede o limite de pontos');
    payload.availability.forEach((point, index) => {
      if (!isRecord(point)) {
        errors.push(`availability[${index}] precisa ser um objeto`);
        return;
      }
      if (typeof point.route !== 'string' || !point.route.trim()) {
        errors.push(`availability[${index}].route precisa ser uma rota nao vazia`);
      }
      if (typeof point.week !== 'string' || !WEEK_RE.test(point.week)) {
        errors.push(`availability[${index}].week precisa seguir AAAA-Www`);
      }
      if (typeof point.availability !== 'number' || !Number.isFinite(point.availability)
        || point.availability < 0 || point.availability > 100) {
        errors.push(`availability[${index}].availability precisa estar entre 0 e 100`);
      }
    });
  }
  if (!Array.isArray(payload.responseTime)) {
    errors.push('responseTime precisa ser uma lista');
  } else {
    if (payload.responseTime.length > MAX_POINTS) errors.push('responseTime excede o limite de pontos');
    payload.responseTime.forEach((point, index) => {
      if (!isRecord(point)) {
        errors.push(`responseTime[${index}] precisa ser um objeto`);
        return;
      }
      if (typeof point.route !== 'string' || !point.route.trim()) {
        errors.push(`responseTime[${index}].route precisa ser uma rota nao vazia`);
      }
      if (typeof point.week !== 'string' || !WEEK_RE.test(point.week)) {
        errors.push(`responseTime[${index}].week precisa seguir AAAA-Www`);
      }
      if (typeof point.averageDurationMs !== 'number' || !Number.isFinite(point.averageDurationMs)
        || point.averageDurationMs < 0) {
        errors.push(`responseTime[${index}].averageDurationMs precisa ser um numero nao negativo`);
      }
    });
  }

  return { ok: errors.length === 0, errors };
}

export function adaptSlaPayload(payload: unknown): SlaReport {
  const validation = validateSlaPayload(payload);
  if (!validation.ok) {
    throw new Error(`SLA inválido: ${validation.errors.slice(0, 5).join('; ')}`);
  }
  const source = payload as {
    schemaVersion: string;
    generatedAt: string;
    availability: SlaAvailabilityPoint[];
    responseTime: SlaResponseTimePoint[];
  };
  const availability = source.availability.map((point) => ({
    route: point.route,
    week: point.week,
    availability: point.availability,
  }));
  const responseTime = source.responseTime.map((point) => ({
    route: point.route,
    week: point.week,
    averageDurationMs: point.averageDurationMs,
  }));
  const routes = [...new Set([
    ...availability.map((point) => point.route),
    ...responseTime.map((point) => point.route),
  ])].sort(compareText);

  return {
    schemaVersion: source.schemaVersion,
    generatedAt: source.generatedAt,
    availability,
    responseTime,
    routes,
  };
}
