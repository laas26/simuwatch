# SimuWatch — Plano de Implementação (Fase 2)

> **Para trabalhadores agênticos:** SUB-SKILL OBRIGATÓRIO: use superpowers:subagent-driven-development (recomendado) ou superpowers:executing-plans para implementar este plano tarefa por tarefa. Os passos usam a sintaxe de checkbox (`- [ ]`) para acompanhamento.

**Objetivo:** Implementar as próximas evoluções do SimuWatch (fase 2): alertas proativos, histórico temporal com SLA e onboarding assistido, conforme `docs/prd-fase-2.md`.

**Arquitetura:** A fase 2 adiciona três funcionalidades independentes: (1) alertas proativos — após uma execução live autorizada, monitórios com status `down`/`degraded` geram alertas via webhooks configurados pelo usuário (Slack, Discord, e-mail), deduplicados até nova mudança de status; (2) histórico temporal com SLA — agregação semanal de disponibilidade (%) e tempo de resposta por rota a partir do histórico JSON versionado, com gráficos no painel estático; (3) onboarding assistido — assistente guiado que monta a entrada da allowlist para uma nova aplicação, exigindo prova de domínio por DNS TXT ou arquivo antes de gerar a configuração live.

**Stack tecnológica:** Node.js 20+, npm, TypeScript, Playwright + Chromium, Ajv (JSON Schema), GitHub Actions; Markdown/HTML por string no painel; sem novas dependências de runtime (RN-2).

**Especificação:** `docs/sdd/specs/2026-12-15-simuwatch-design.md`

> **Status de implementação:** a fase 2 foi implementada na branch `feat/fase-2` (Tarefas 1 a 9). Esta branch parte da `main`, onde todos os checkboxes abaixo permanecem em aberto. Mesmo na `feat/fase-2`, seguem abertas as pendências **RN-3** (Tarefa 10), **RN-6** (Tarefa 5, Passo 5) e **RF-12** (Tarefa 8, Passo 5) — ver a seção *Projeção* no fim deste plano.

## Restrições globais

- Node.js 20+, npm; TypeScript; Playwright + Chromium; JSON Schema (Ajv); GitHub Actions.
- Contratos versionados: resultado e índice usam `schemaVersion` `1.0.0`; o contrato da allowlist usa `1`. O relatório de SLA (`out/sla.json`) também declara `schemaVersion` `1.0.0` e precisa de schema versionado em `schemas/` validado por Ajv (RN-6 — pendente, ver a Tarefa 5, Passo 5).
- Regras do projeto (AGENTS.md): status válidos; histórico imutável em `history/AAAA/MM/DD/<run-id>-<tentativa>.json`; `latest.json` e `index.json` são derivados; uma execução divergente não pode sobrescrever outra com o mesmo identificador.
- Live exige autorização escrita, allowlist correspondente e HTTPS; o modo local aceita apenas hosts de loopback (`127.0.0.1`, `localhost`, `::1`) e nunca afrouxa as regras de HTTPS para alvos remotos.
- Não alterar `.github/workflows/ci-security.yml`; não usar `pull_request_target`.
- Interpolar dados não confiáveis diretamente em comandos de shell: passá-los por variáveis de ambiente.

## Foco de revisão

- **Webhook não configurado:** comportamento esperado: nada é disparado; apenas endpoints configurados são enviados (Tarefa 2).
- **Mesmo incidente em execuções consecutivas:** comportamento esperado: deduplicação até nova mudança de status (Tarefa 1).
- **Execução mock com falha:** comportamento esperado: nenhum alerta (Tarefa 3).
- **Sem dados para uma semana no histórico:** comportamento esperado: a semana não entra no cálculo do SLA; execuções sem dados permanecem `unknown` e não contam (Tarefa 4).
- **Novo domínio sem prova de propriedade:** comportamento esperado: o onboarding não gera configuração live (Tarefa 9).
- **Mais alertas que o teto da execução:** comportamento esperado: envia no máximo o teto permitido e registra o descarte (Tarefa 10 — pendente, RN-3).

---

### Tarefa 1: Módulo de alertas (`monitoracao/lib/alerts.ts`)

**Arquivos:**
- Criar: `monitoracao/lib/alerts.ts`

**Interfaces:**
- Consome: `MonitorResult` (de `monitoracao/lib/normalize.ts`).
- Produz: `interface Alert { route: string; status: 'down' | 'degraded'; message: string; dedupKey: string }`; `collectAlerts(result: MonitorResult): Alert[]`; `dedupeAlerts(alerts: Alert[], seen: Set<string>): Alert[]`.

- [ ] **Passo 1: Escrever o teste que falha** em `monitoracao/tests/unit/alerts.test.ts`: monitórios com status `down`/`degraded` viram alertas; monitórios `up` não; `dedupeAlerts` descarta duplicatas pelo `dedupKey` e mantém alerta quando o status muda (RF-3).

- [ ] **Passo 2: Rodar o teste e confirmar que falha** — Executar: `cd monitoracao && node --import tsx --test tests/unit/alerts.test.ts`; Esperado: FAIL (módulo não existe).

- [ ] **Passo 3: Implementar `collectAlerts` e `dedupeAlerts`**: `collectAlerts` filtra monitórios com status `down`/`degraded` e monta a mensagem (rota, status, horário, execução `run.id`/`attempt` e link da evidência); `dedupeAlerts` mantém o primeiro alerta por `dedupKey` e gera novo quando o status muda (RF-2, RF-3).

- [ ] **Passo 4: Rodar o teste e confirmar que passa** — Esperado: PASS.

### Tarefa 2: Transporte de webhooks (`monitoracao/lib/webhooks.ts`)

**Arquivos:**
- Criar: `monitoracao/lib/webhooks.ts`

**Interfaces:**
- Consome: `Alert` (Tarefa 1).
- Produz: `sendAlert(alert: Alert, config: AlertWebhookConfig[]): Promise<void>`; `interface AlertWebhookConfig { type: 'slack' | 'discord' | 'email'; url?: string; smtp?: { host: string; port: number; user: string; pass: string } }` (RF-1).

- [ ] **Passo 1: Escrever o teste que falha** em `monitoracao/tests/unit/webhooks.test.ts`: envio via webhooks do Slack e do Discord e e-mail (SMTP); segredos lidos de variáveis de ambiente, não do código (RN-1).

- [ ] **Passo 2: Rodar e confirmar que falha** — Esperado: FAIL.

- [ ] **Passo 3: Implementar `sendAlert` com um transportador por `type`.**

- [ ] **Passo 4: Rodar e confirmar que passa** — Esperado: PASS.

### Tarefa 3: Integração de alertas no runner (somente modo live)

**Arquivos:**
- Modificar: `monitoracao/scripts/run-monitor.ts`

**Interfaces:**
- Consome: `collectAlerts`, `dedupeAlerts` (Tarefa 1), `sendAlert` (Tarefa 2).
- Produz: após `buildResult`, se `target.kind === 'live'`, os alertas são coletados, deduplicados e enviados; modo mock não envia (RF-4).

- [ ] **Passo 1: Escrever o teste que falha** em `monitoracao/tests/unit/run-monitor-alerts.test.ts`: modo mock não envia; modo live com monitor `down`/`degraded` envia para os webhooks configurados.

- [ ] **Passo 2: Rodar e confirmar que falha** — Esperado: FAIL.

- [ ] **Passo 3: Implementar a chamada condicionada a `target.kind === 'live'`.**

- [ ] **Passo 4: Rodar e confirmar que passa** — Esperado: PASS.

### Tarefa 4: Módulo de SLA (`monitoracao/lib/sla.ts`)

**Arquivos:**
- Criar: `monitoracao/lib/sla.ts`

**Interfaces:**
- Consome: `loadHistoryEntries` (de `monitoracao/lib/normalize.ts`), tipos `MonitorResult`, `RunEntry`.
- Produz: `interface WeeklyAvailability { week: string; availability: number }`; `computeWeeklyAvailability(results: MonitorResult[]): WeeklyAvailability[]`; `computeResponseTimeSeries(results: MonitorResult[]): Record<string, number[]>` (por rota, série por semana); `unknown` não conta como sucesso (RF-5, RF-6, RF-8, RN-4).

- [ ] **Passo 1: Escrever o teste que falha** em `monitoracao/tests/unit/sla.test.ts`: disponibilidade semanal por rota a partir de resultados `up`/`degraded`/`down`; `unknown` não conta como sucesso; série de tempo de resposta por rota.

- [ ] **Passo 2: Rodar e confirmar que falha** — Esperado: FAIL.

- [ ] **Passo 3: Implementar as funções de agregação.**

- [ ] **Passo 4: Rodar e confirmar que passa** — Esperado: PASS.

### Tarefa 5: Script de build do SLA (`monitoracao/scripts/build-sla.ts`)

**Arquivos:**
- Criar: `monitoracao/scripts/build-sla.ts`

**Interfaces:**
- Consome: `loadHistoryEntries`, `computeWeeklyAvailability` (Tarefa 4).
- Produz: script `build:sla` (registrado em `monitoracao/package.json`) que lê o histórico e escreve `out/sla.json` (RF-7).

- [ ] **Passo 1: Escrever o teste que falha** em `monitoracao/tests/unit/build-sla.test.ts`.

- [ ] **Passo 2: Rodar e confirmar que falha** — Esperado: FAIL.

- [ ] **Passo 3: Implementar o script.**

- [ ] **Passo 4: Rodar e confirmar que passa** — Esperado: PASS.

- [ ] **Passo 5 (pendente — RN-6): criar `schemas/sla.schema.json`** versionado para o payload de `out/sla.json` e validá-lo com Ajv no `build:sla`, em vez da validação manual atual em `dashboard/src/sla.ts`. Referência: `schemas/monitor-results.schema.json`. Não implementado em nenhuma branch.

### Tarefa 6: Painel de SLA no dashboard

**Arquivos:**
- Criar: `dashboard/src/sla.ts`, `dashboard/src/charts.ts`
- Modificar: `dashboard/src/main.ts`, `dashboard/index.html`

**Interfaces:**
- Consome: JSON derivado da Tarefa 5 (ex.: `out/sla.json`).
- Produz: seção "SLA" no painel renderizando gráficos SVG/HTML por string (sem bibliotecas).

- [ ] **Passo 1: Escrever o teste que falha** em `monitoracao/tests/unit/dashboard-sla.test.ts`: o adaptador de SLA valida o JSON e o renderer produz HTML/SVG para a seção "SLA".

- [ ] **Passo 2: Rodar e confirmar que falha** — Esperado: FAIL.

- [ ] **Passo 3: Implementar `dashboard/src/sla.ts` e `dashboard/src/charts.ts` e integrar em `dashboard/src/main.ts` e `dashboard/index.html`.

- [ ] **Passo 4: Rodar e confirmar que passa** — Esperado: PASS.

### Tarefa 7: Validação de domínio (`monitoracao/lib/domain-proof.ts`)

**Arquivos:**
- Criar: `monitoracao/lib/domain-proof.ts`

**Interfaces:**
- Consome: `fetch` (navegação HTTPS no domínio).
- Produz: `verifyDomainProof(domain: string): Promise<boolean>` (TXT DNS ou arquivo servido no domínio; canais públicos de comprovação, sem credenciais do dono — RN-5).

- [ ] **Passo 1: Escrever o teste que falha** em `monitoracao/tests/unit/domain-proof.test.ts`: casos TXT presente, arquivo presente e ausente.

- [ ] **Passo 2: Rodar e confirmar que falha** — Esperado: FAIL.

- [ ] **Passo 3: Implementar `verifyDomainProof`.**

- [ ] **Passo 4: Rodar e confirmar que passa** — Esperado: PASS.

### Tarefa 8: Assistente guiado de onboarding

**Arquivos:**
- Criar: `dashboard/src/onboarding.ts`
- Modificar: `dashboard/index.html`

**Interfaces:**
- Consome: `verifyDomainProof` (Tarefa 7), helpers existentes de allowlist em `dashboard/src/main.ts` (`buildAllowlistConfig`).
- Produz: modal/fluxo guiado em 3 passos: URL do domínio → prova de domínio → allowlist gerada; sem prova, nenhuma configuração live é gerada (RF-9, RF-10, RF-11, RF-12).

- [ ] **Passo 1: Escrever o teste que falha** em `monitoracao/tests/unit/onboarding.test.ts`: fluxo exige a prova antes de gerar a configuração; sem prova, nenhuma allowlist é gerada.

- [ ] **Passo 2: Rodar e confirmar que falha** — Esperado: FAIL.

- [ ] **Passo 3: Implementar `dashboard/src/onboarding.ts` e o fluxo em `dashboard/index.html`.**

- [ ] **Passo 4: Rodar e confirmar que passa** — Esperado: PASS.

- [ ] **Passo 5 (pendente — RF-12): teste do fluxo mínimo de dados.** O teste do onboarding deve verificar que o assistente não coleta dados além dos necessários para provar a propriedade e gerar a configuração (RF-12). Nem na `feat/fase-2` há essa cobertura.

### Tarefa 9: Gate de prova no modo live

**Arquivos:**
- Modificar: `monitoracao/scripts/validate-config.ts`, `monitoracao/lib/allowlist.ts`

**Interfaces:**
- Consome: `verifyDomainProof` (Tarefa 7).
- Produz: a validação live exige prova de domínio para cada alvo live (RF-11).

- [ ] **Passo 1: Escrever o teste que falha** em `monitoracao/tests/unit/live-domain-proof.test.ts`: `validate:config --mode live` reprova alvos sem prova aprovada.

- [ ] **Passo 2: Rodar e confirmar que falha** — Esperado: FAIL.

- [ ] **Passo 3: Implementar o gate no validador live.**

- [ ] **Passo 4: Rodar e confirmar que passa** — Esperado: PASS.

---

### Tarefa 10 (pendente — dívida RN-3): Limite de alertas por execução

> **Status: não implementado em nenhuma branch** (nem na `feat/fase-2`). O `docs/prd-fase-2.md` define o RN-3 (*"alertas não podem gerar efeito cascata, com limite de taxa por execução"*) e o risco associado (*"deduplicação **e** limite de taxa são obrigatórios"*). Hoje a única contenção é a deduplicação por `rota|status` (Tarefa 1): ela limita o volume, mas **não atende literalmente ao teto por execução**. Registrado como dívida técnica — deve ser fechado antes de habilitar webhooks reais em produção.

**Arquivos:**
- Modificar: `monitoracao/scripts/run-monitor.ts` (e/ou `monitoracao/lib/alerts.ts`)

**Interfaces:**
- Consome: `Alert[]` deduplicados (Tarefa 1), `dispatchLiveAlerts` (Tarefa 3).
- Produz: teto de alertas por execução — ex.: `maxAlertsPerRun`, configurável por `SIMUWATCH_ALERT_MAX_PER_RUN` com padrão conservador — aplicado antes do envio; excedente é registrado no log da execução, nunca silenciosamente descartado (RN-3, RN-6).

- [ ] **Passo 1: Escrever o teste que falha** em `monitoracao/tests/unit/run-monitor-alerts.test.ts` (ou arquivo dedicado): execução com mais alertas que o teto envia no máximo o teto e registra o descarte.

- [ ] **Passo 2: Rodar e confirmar que falha** — Executar: `cd monitoracao && node --import tsx --test tests/unit/run-monitor-alerts.test.ts`; Esperado: FAIL.

- [ ] **Passo 3: Implementar o teto por execução em `dispatchLiveAlerts`.**

- [ ] **Passo 4: Rodar e confirmar que passa** — Esperado: PASS.

---

## Projeção — estado e próximos passos da Fase 2

> **Escopo desta seção:** registrar o que ainda falta e o que pode vir depois. **Não é compromisso de entrega** e não altera nenhuma decisão do `docs/prd-fase-2.md`.

### Estado da implementação

- Na `main`, a fase 2 ainda **não foi implementada**: todos os checkboxes deste plano estão em aberto.
- A implementação vive na branch `feat/fase-2` (Tarefas 1 a 9). As pendências da tabela abaixo continuam abertas **mesmo lá**.

### Pendências que permanecem abertas

| Item | Requisito | Estado |
| --- | --- | --- |
| Tarefa 10 — teto de alertas por execução | RN-3 | não implementado em nenhuma branch (dívida técnica) |
| Tarefa 5, Passo 5 — `schemas/sla.schema.json` | RN-6 | não implementado em nenhuma branch (dívida técnica) |
| Tarefa 8, Passo 5 — teste do fluxo mínimo de dados | RF-12 | sem cobertura de teste em nenhuma branch |

### Bloqueios de revisão do PR #13 (condição para fusionar a fase 2)

A revisão registrada em 18/dez/2026 no PR #13 (encerrado sem merge) apontou três erros que **continuam não corrigidos em nenhuma branch** — verificado em `origin/feat/fase-2` em 21/dez/2026:

1. **O gate de prova quebra o live.** `laas26.github.io` não pode provar domínio (DNS gerido pelo GitHub; o Pages só serve sob `/simuwatch/`), o que deixaria todo run de 6 h vermelho. Correção prevista: prova opt-in/por host, isentando os 2 simuladores atuais.
2. **Alertas re-alertam a cada 6 h.** O estado fica em `out/alert-state.json` (`monitoracao/scripts/run-monitor.ts`) e morre a cada checkout do CI, violando a RF-3. Correção prevista: persistir na branch `monitor-data`.
3. **A prova por arquivo é bloqueada por CORS.** `monitoracao/lib/domain-proof.ts` ainda tenta o arquivo `.well-known` como alternativa ao TXT. Correção prevista: confiar só no TXT, idealmente via DoH.

> Esses três ajustes são condição para qualquer merge da `feat/fase-2` na `main`.

### Dependência crítica para a Fase 2 render

O agendamento atual executa apenas **mocks** (ver `docs/prd-fase-2.md`, seção *Riscos e dependências*). Alertas (M1) e SLA (M2) só exercitam de verdade com **execuções live autorizadas em recorrência** — sem isso, os marcos ficam implementados mas não exercitados. Essa é a condição a resolver antes de considerar a fase concluída na prática.

### Candidatos de fase futura (não comprometidos)

- Expandir a cobertura: novos simuladores e rotas, seguindo `docs/como-adicionar-simulador.md`.
- Novos transportadores de alerta (ex.: Telegram, webhook genérico) em `monitoracao/lib/webhooks.ts`.
- Assistente de consulta que responda perguntas lendo **apenas** os JSONs publicados — sem backend e sem inferência, coerente com os anti-objetivos da spec.
- Re-prova periódica de domínio no onboarding, com marcação `degraded` quando a prova expirar.
- Linha do tempo de evidências no painel, a partir do `history/` imutável (comparação manual; regressão visual automática continua sendo não-objetivo).

> Qualquer item acima exige PRD próprio antes de virar plano.
