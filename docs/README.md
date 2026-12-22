# Índice de documentos

Ordem de leitura recomendada: **o quê → por quê → como → quando quebra**.

1. [PRD da Fase 2](prd-fase-2.md) — requisitos, não-objetivos e marcos (o que precisa existir).
2. [Spec da solução](sdd/specs/2026-12-15-simuwatch-design.md) — intenção, abordagens, decisões e restrições (por que é assim).
3. [Plano da Fase 1](sdd/plans/2026-12-15-simuwatch-fase1.md) e [Plano da Fase 2](sdd/plans/2026-12-15-simuwatch-fase2.md) — tarefas com passos e checkboxes (como foi ou será feito). O plano da Fase 2 traz a seção **Projeção**, com as pendências abertas e os candidatos de fase futura.
4. [Arquitetura](arquitetura.md) — fluxo de dados, estrutura do repositório e evoluções.
5. [Como Funciona](como-funciona.md) — narrativa do fluxo completo, do allowlist ao painel publicado.
6. [Como Executar](como-executar.md) — comandos locais, modo mock e modo live autorizado.
7. [Como Adicionar um Simulador](como-adicionar-simulador.md) — expansão de cobertura.
8. [Runbooks de Resposta a Incidentes](runbooks.md) — o que fazer quando algo quebra.
9. [Design do Painel](design-painel.md) — tokens visuais, layout, acessibilidade e impressão.

## Referências rápidas

- [README](../README.md) · [Changelog](../CHANGELOG.md) · [Contribuição](../CONTRIBUTING.md) · [Segurança](../SECURITY.md) · [AGENTS](../AGENTS.md)
- [Contratos versionados](../schemas/) — schemas JSON do resultado, do índice e da allowlist.
- [Prévia do painel](screenshots/dashboard-preview.png)

## Convenções de documento

- **PRD** responde *o quê*; **spec** responde *por quê*; **plano** responde *como* e é rastreado por checkboxes.
- A **spec é única e acumulativa** (evolui junto com o projeto); **planos e PRDs são por fase**.
- Pendências de uma fase ficam **abertas no plano** (seção *Projeção*), nunca escondidas nem marcadas como concluídas.
- A implementação da fase 2 vive na branch `feat/fase-2`; nesta branch (`main`) os checkboxes permanecem em aberto.
- Nenhum documento promete comportamento que o código não tenha: `unknown` significa não testado, e roadmap não é release.
