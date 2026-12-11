export const CATEGORIES = [
  'Arena',
  'Navegação',
];

export const COVERAGE_LEVELS = [
  'Catálogo',
  'Iframe',
  'Renderização',
  'Interação visual',
  'Regra do jogo',
  'Não declarada',
];

export interface CatalogGame {
  id: string;
  name: string;
  category: string;
  format: string;
  route?: string;
  frameTitle?: string;
  aliases: string[];
  // Classificacao ilustrativa do catalogo demonstrativo. Em dados do monitor,
  // a criticidade exibida vem da allowlist e nunca deste campo.
  criticality?: 'alta' | 'media' | 'baixa';
}

export const CATALOG: CatalogGame[] = [
  { id: 'arena-sumo', name: 'Arena de Robôs — Simulação 2D', category: 'Arena', format: '2D', route: '/simuwatch/simuladores/arena-sumo/', criticality: 'alta', aliases: ['arena de robôs', 'arena sumo', 'sumô de robôs'] },
  { id: 'robo-labirinto', name: 'Navegação em Labirinto — Simulação 2D', category: 'Navegação', format: '2D', route: '/simuwatch/simuladores/robo-labirinto/', criticality: 'media', aliases: ['labirinto', 'robô labirinto', 'navegação em labirinto'] },
];

// Cenário cenográfico para apresentar os estados possíveis. Não representa testes
// executados, disponibilidade atual, nem evidências reais do site.
const demoStatus: string[] = ['passed', 'unstable'];

const demoCoverage: string[] = ['Interação visual', 'Renderização'];

export interface DemoRow extends CatalogGame {
  status: string;
  coverage: string;
  lastRun: string;
  duration: number;
  cases: never[];
  evidence: never[];
  error: string | null;
}

export function getDemoRows(): DemoRow[] {
  return CATALOG.map((game, index) => ({
    ...game,
    status: demoStatus[index] ?? 'unknown',
    coverage: demoCoverage[index] ?? 'Não declarada',
    lastRun: 'Amostra demonstrativa',
    duration: [1240, 2180, 3050, 12000, 30000][index % 5],
    cases: [],
    evidence: [],
    error: demoStatus[index] === 'failed'
      ? 'Exemplo de falha criado para demonstrar a triagem; não é um erro observado no site.'
      : demoStatus[index] === 'unstable'
        ? 'Exemplo de instabilidade criado para demonstrar a triagem; não é um resultado real.'
        : null,
  }));
}
