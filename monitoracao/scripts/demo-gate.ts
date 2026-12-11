import { runDemoScenarios } from './demo-scenarios.js';

/**
 * Quality gate configurável.
 *
 * Variáveis de ambiente:
 * - GATE_MIN_APPROVAL: taxa mínima de aprovação em porcentagem (0-100).
 *   Padrão 100, equivalente ao comportamento histórico: qualquer cenário
 *   que não esteja `up` reprova.
 * - GATE_MAX_DURATION_MS: duração máxima da execução em milissegundos.
 *   Sem padrão: quando ausente, a duração não é avaliada.
 */
function readPositiveNumber(name: string, raw: string | undefined, allowZero: boolean): number | undefined {
  if (raw === undefined || raw.trim() === '') return undefined;
  const value = Number(raw);
  const valid = Number.isFinite(value) && (allowZero ? value >= 0 : value > 0);
  if (!valid) {
    throw new Error(`${name} inválido: "${raw}".`);
  }
  return value;
}

try {
  const minApproval = readPositiveNumber('GATE_MIN_APPROVAL', process.env.GATE_MIN_APPROVAL, true);
  const maxDurationMs = readPositiveNumber('GATE_MAX_DURATION_MS', process.env.GATE_MAX_DURATION_MS, false);

  if (minApproval !== undefined && minApproval > 100) {
    throw new Error(`GATE_MIN_APPROVAL inválido: ${minApproval}. Use um valor entre 0 e 100.`);
  }

  const result = await runDemoScenarios();
  const total = result.monitors.length;
  const approved = result.monitors.filter((monitor) => monitor.status === 'up').length;
  // Execução sem monitores preserva o comportamento histórico: não reprova.
  const approvalRate = total === 0 ? 100 : (approved / total) * 100;
  const threshold = minApproval ?? 100;
  const durationMs = result.run.durationMs;

  const problems: string[] = [];
  if (approvalRate < threshold) {
    problems.push(`aprovação ${approvalRate.toFixed(1)}% abaixo do mínimo de ${threshold}%`);
  }
  if (maxDurationMs !== undefined && durationMs > maxDurationMs) {
    problems.push(`duração ${durationMs}ms acima do máximo de ${maxDurationMs}ms`);
  }

  console.log(
    `Quality gate: ${approved}/${total} cenário(s) aprovados (${approvalRate.toFixed(1)}%), duração ${durationMs}ms.`,
  );
  if (problems.length > 0) {
    console.error(`Gate reprovado: ${problems.join('; ')}.`);
    process.exitCode = 1;
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
