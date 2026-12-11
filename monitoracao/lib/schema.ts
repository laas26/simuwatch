import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Ajv2020 } from 'ajv/dist/2020.js';
import addFormatsModule from 'ajv-formats';
import type { AnySchema, ErrorObject, ValidateFunction } from 'ajv';
import type { MonitorIndex, MonitorResult, ValidationResult } from './types.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const schemasDir = path.resolve(here, '../../schemas');

// Sob NodeNext o import default de pacote CommonJS resolve para o namespace
// do modulo; o plugin real esta em `.default`.
const addFormats = (addFormatsModule as unknown as { default: typeof addFormatsModule.default }).default;
const ajv = new Ajv2020({ allErrors: true, strict: true });
addFormats(ajv);

function loadValidator(fileName: string): ValidateFunction {
  const schema = JSON.parse(fs.readFileSync(path.join(schemasDir, fileName), 'utf8')) as AnySchema;
  return ajv.compile(schema);
}

const resultValidator = loadValidator('monitor-results.schema.json');
const indexValidator = loadValidator('monitor-index.schema.json');

function formatErrors(errors: ErrorObject[] | null | undefined): string[] {
  return (errors ?? []).map((error) => {
    const location = error.instancePath || '/';
    return `${location} ${error.message ?? 'valor invalido'}`;
  });
}

export function validateMonitorResult(data: unknown): ValidationResult {
  const ok = resultValidator(data) as boolean;
  return { ok, errors: ok ? [] : formatErrors(resultValidator.errors) };
}

export function validateMonitorIndex(data: unknown): ValidationResult {
  const ok = indexValidator(data) as boolean;
  return { ok, errors: ok ? [] : formatErrors(indexValidator.errors) };
}

export function assertValidMonitorResult(data: unknown): MonitorResult {
  const result = validateMonitorResult(data);
  if (!result.ok) {
    throw new Error(`Resultado fora do schema: ${result.errors.join('; ')}`);
  }
  return data as MonitorResult;
}

export function assertValidMonitorIndex(data: unknown): MonitorIndex {
  const result = validateMonitorIndex(data);
  if (!result.ok) {
    throw new Error(`Indice fora do schema: ${result.errors.join('; ')}`);
  }
  return data as MonitorIndex;
}
