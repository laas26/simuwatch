# SimuWatch Implementation Plan (Fase 2)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implementar as próximas evoluções do SimuWatch (fase 2): alertas proativos, histórico temporal com SLA e onboarding assistido, conforme `docs/prd-fase-2.md`.

**Architecture:** A fase 2 adiciona três features independentes: (1) alertas proativos — após uma execução live autorizada, monitórios com status `down`/`degraded` geram alertas via webhooks configurados pelo usuário (Slack, Discord, e-mail), deduplicados até nova mudança de status; (2) histórico temporal com SLA — agregação semanal de disponibilidade (%) e tempo de resposta por rota a partir do histórico JSON versionado, com gráficos no painel estático; (3) onboarding assistido — assistente guiado que monta a entrada da allowlist para uma nova aplicação, exigindo prova de domínio por DNS TXT ou arquivo antes de gerar a configuração live.

**Tech Stack:** Node.js 20+, npm, TypeScript, Playwright + Chromium, Ajv (JSON Schema), GitHub Actions; Markdown/HTML por string no painel; sem novas dependências de runtime (RN-2).

**Spec:** `docs/sdd/specs/2026-12-15-simuwatch-design.md`

## Global Constraints

- Node.js 20+, npm; TypeScript; Playwright + Chromium; JSON Schema (Ajv); GitHub Actions.
- Contratos versionados: resultado e índice usam `schemaVersion` `1.0.0`; o contrato da allowlist usa `1`.
- Regras do projeto (AGENTS.md): status válidos; histórico imutável em `history/AAAA/MM/DD/<run-id>-<tentativa>.json`; `latest.json` e `index.json` são derivados; uma execução divergente não pode sobrescrever outra com o mesmo identificador.
- Live exige autorização escrita, allowlist correspondente e HTTPS; o modo local aceita apenas hosts de loopback (`127.0.0.1`, `localhost`, `::1`) e nunca afrouxa as regras de HTTPS para alvos remotos.
- Não alterar `.github/workflows/ci-security.yml`; não usar `pull_request_target`.
- Interpolar dados não confiáveis diretamente em comandos de shell: passá-los por variáveis de ambiente.

## Review Focus

- **Webhook não configurado:** comportamento esperado: nada é disparado; apenas endpoints configurados são enviados (Task 2).
- **Mesmo incidente em execuções consecutivas:** comportamento esperado: deduplicação até nova mudança de status (Task 1).
- **Execução mock com falha:** comportamento esperado: nenhum alerta (Task 3).
- **Sem dados para uma semana no histórico:** comportamento esperado: a semana não entra no cálculo do SLA; execuções sem dados permanecem `unknown` e não contam (Task 4).
- **Novo domínio sem prova de propriedade:** comportamento esperado: o onboarding não gera configuração live (Task 9).

---

### Task 1: Módulo de alertas (`monitoracao/lib/alerts.ts`)

**Files:**
- Create: `monitoracao/lib/alerts.ts`

**Interfaces:**
- Consumes: `MonitorResult` (de `monitoracao/lib/normalize.ts`).
- Produces: `interface Alert { route: string; status: 'down' | 'degraded'; message: string; dedupKey: string }`; `collectAlerts(result: MonitorResult): Alert[]`; `dedupeAlerts(alerts: Alert[], seen: Set<string>): Alert[]`.

- [x] **Step 1: Escrever o teste que falha** em `monitoracao/tests/unit/alerts.test.ts`: monitórios com status `down`/`degraded` viram alertas; monitórios `up` não; `dedupeAlerts` descarta duplicatas pelo `dedupKey` e mantém alerta quando o status muda.

- [x] **Step 2: Rodar o teste e confirmar que falha** — Run: `cd monitoracao && node --import tsx --test tests/unit/alerts.test.ts`; Expected: FAIL (módulo não existe).

- [x] **Step 3: Implementar `collectAlerts` e `dedupeAlerts`**: `collectAlerts` filtra monitórios com status `down`/`degraded` e monta a mensagem (rota, status, horário, execução `run.id`/`attempt` e link da evidência); `dedupeAlerts` mantém o primeiro alerta por `dedupKey` e gera novo quando o status muda.

- [x] **Step 4: Rodar o teste e confirmar que passa** — Expected: PASS.

### Task 2: Transporte de webhooks (`monitoracao/lib/webhooks.ts`)

**Files:**
- Create: `monitoracao/lib/webhooks.ts`

**Interfaces:**
- Consumes: `Alert` (Task 1).
- Produces: `sendAlert(alert: Alert, config: AlertWebhookConfig[]): Promise<void>`; `interface AlertWebhookConfig { type: 'slack' | 'discord' | 'email'; url?: string; to?: string; from?: string; smtp?: { host: string; port: number; user: string; pass: string } }`.
- Environment (RN-1): `SIMUWATCH_ALERT_SLACK_URL`, `SIMUWATCH_ALERT_DISCORD_URL`, `SIMUWATCH_ALERT_EMAIL_TO`, `SIMUWATCH_ALERT_EMAIL_FROM`, `SIMUWATCH_SMTP_HOST`, `SIMUWATCH_SMTP_PORT`, `SIMUWATCH_SMTP_USER`, `SIMUWATCH_SMTP_PASS`. Transporte sem configuração é ignorado; falha em um transporte não impede os demais (RN-1).

- [x] **Step 1: Escrever o teste que falha** em `monitoracao/tests/unit/webhooks.test.ts`: envio para Slack (incoming webhook), Discord (webhook) e e-mail (SMTP); segredos lidos de variáveis de ambiente, não do código.

- [x] **Step 2: Rodar e confirmar que falha** — Expected: FAIL.

- [x] **Step 3: Implementar `sendAlert` com um transportador por `type`.**

- [x] **Step 4: Rodar e confirmar que passa** — Expected: PASS.

### Task 3: Integração de alertas no runner (somente modo live)

**Files:**
- Modify: `monitoracao/scripts/run-monitor.ts`

**Interfaces:**
- Consumes: `collectAlerts`, `dedupeAlerts` (Task 1), `sendAlert` (Task 2).
- Produces: `dispatchLiveAlerts(result: MonitorResult, options?: { config?: AlertWebhookConfig[]; seen?: Set<string>; stateFile?: string }): Promise<Alert[]>` exportado de `run-monitor.ts`; após `buildResult`, se `target.kind === 'live'`, os alertas são coletados, deduplicados (estado persistido em `out/alert-state.json`) e enviados; modo mock não envia (RF-4). A saída do runner inclui `alertsSent`.

- [x] **Step 1: Escrever o teste que falha** em `monitoracao/tests/unit/run-monitor-alerts.test.ts`: modo mock não envia; modo live com monitor `down`/`degraded` envia para os webhooks configurados.

- [x] **Step 2: Rodar e confirmar que falha** — Expected: FAIL.

- [x] **Step 3: Implementar a chamada condicionada a `target.kind === 'live'`.**

- [x] **Step 4: Rodar e confirmar que passa** — Expected: PASS.

### Task 4: Módulo de SLA (`monitoracao/lib/sla.ts`)

**Files:**
- Create: `monitoracao/lib/sla.ts`

**Interfaces:**
- Consumes: `MonitorResult` (de `monitoracao/lib/types.ts`); o script da Task 5 carrega o histórico com `loadHistoryEntries`.
- Produces: `interface WeeklyAvailability { route: string; week: string; availability: number }`; `interface WeeklyResponseTime { route: string; week: string; averageDurationMs: number }`; `isoWeekKey(iso: string): string`; `computeWeeklyAvailability(results: MonitorResult[]): WeeklyAvailability[]`; `computeWeeklyResponseTime(results: MonitorResult[]): WeeklyResponseTime[]`; `computeResponseTimeSeries(results: MonitorResult[]): Record<string, number[]>` (por rota, série por semana); `unknown` não conta como sucesso nem entra no denominador, e semanas sem dados são omitidas (RF-5, RF-6, RF-8, RN-4).

- [x] **Step 1: Escrever o teste que falha** em `monitoracao/tests/unit/sla.test.ts`: disponibilidade semanal por rota a partir de resultados `up`/`degraded`/`down`; `unknown` não conta como sucesso; série de tempo de resposta por rota.

- [x] **Step 2: Rodar e confirmar que falha** — Expected: FAIL.

- [x] **Step 3: Implementar as funções de agregação.**

- [x] **Step 4: Rodar e confirmar que passa** — Expected: PASS.

### Task 5: Script de build do SLA (`monitoracao/scripts/build-sla.ts`)

**Files:**
- Create: `monitoracao/scripts/build-sla.ts`

**Interfaces:**
- Consumes: `loadHistoryEntries`, `computeWeeklyAvailability` e `computeWeeklyResponseTime` (Task 4).
- Produces: `buildSlaReport(results, options?)` e `buildSlaFromHistory(historyDir, options?)` exportados de `monitoracao/scripts/build-sla.ts`; script `build:sla` (registrado em `monitoracao/package.json`) que lê o histórico e escreve `out/sla.json` com `{ schemaVersion: '1.0.0', generatedAt, availability: WeeklyAvailability[], responseTime: WeeklyResponseTime[] }`.

- [x] **Step 1: Escrever o teste que falha** em `monitoracao/tests/unit/build-sla.test.ts`.

- [x] **Step 2: Rodar e confirmar que falha** — Expected: FAIL.

- [x] **Step 3: Implementar o script.**

- [x] **Step 4: Rodar e confirmar que passa** — Expected: PASS.

### Task 6: Painel de SLA no dashboard

**Files:**
- Create: `dashboard/src/sla.ts`, `dashboard/src/charts.ts`
- Modify: `dashboard/src/main.ts`, `dashboard/index.html`

**Interfaces:**
- Consumes: JSON derivado do Task 5 (`./monitor-data/sla.json`, ex.: `out/sla.json`).
- Produces: `validateSlaPayload(payload)`, `adaptSlaPayload(payload)` e tipos `SlaReport`/`SlaAvailabilityPoint`/`SlaResponseTimePoint` em `dashboard/src/sla.ts`; `renderAvailabilityChart(report, route)`, `renderResponseTimeChart(report, route)` e `renderSlaSection(report, options?)` em `dashboard/src/charts.ts`; nova view "SLA" no painel (`data-view="sla"` no `index.html`, estado `sla`/`slaError` carregado de `./monitor-data/sla.json` em `main.ts`) com gráficos SVG/HTML por string, sem bibliotecas (RF-5, RF-6, RF-7, RF-8, RN-2, RN-4).

- [x] **Step 1: Escrever o teste que falha** em `monitoracao/tests/unit/dashboard-sla.test.ts`: o adaptador de SLA valida o JSON e o renderer produz HTML/SVG para a seção "SLA".

- [x] **Step 2: Rodar e confirmar que falha** — Expected: FAIL.

- [x] **Step 3: Implementar `dashboard/src/sla.ts` e `dashboard/src/charts.ts` e integrar em `dashboard/src/main.ts` e `dashboard/index.html`.**

- [x] **Step 4: Rodar e confirmar que passa** — Expected: PASS.

### Task 7: Validação de domínio (`monitoracao/lib/domain-proof.ts`)

**Files:**
- Create: `monitoracao/lib/domain-proof.ts`

**Interfaces:**
- Consumes: `node:dns/promises` (`resolveTxt`) e `fetch` (arquivo HTTPS no domínio, sem seguir redirecionamentos), ambos injetáveis via `DomainProofOptions` para teste.
- Produces: `DOMAIN_PROOF_TXT_PREFIX` (`_simuwatch`), `DOMAIN_PROOF_PATH` (`/.well-known/simuwatch-proof.txt`), `normalizeDomain(domain)`, `domainProofToken(domain)` (`simuwatch-verify=<dominio>`) e `verifyDomainProof(domain: string, options?): Promise<boolean>` (TXT DNS ou arquivo servido no domínio; domínio inválido, erro de rede ou conteúdo divergente retornam `false`; RF-10, RF-11, RN-5).

- [x] **Step 1: Escrever o teste que falha** em `monitoracao/tests/unit/domain-proof.test.ts`: casos TXT presente, arquivo presente e ausente.

- [x] **Step 2: Rodar e confirmar que falha** — Expected: FAIL.

- [x] **Step 3: Implementar `verifyDomainProof`.**

- [x] **Step 4: Rodar e confirmar que passa** — Expected: PASS.

### Task 8: Assistente guiado de onboarding

**Files:**
- Create: `dashboard/src/onboarding.ts`
- Modify: `dashboard/index.html`

**Interfaces:**
- Consumes: contrato de allowlist extraído de `dashboard/src/main.ts` para `dashboard/src/onboarding.ts` (`parseConfigUrl`, `configRouteId`, `buildAllowlistConfig`, `CONFIG_KEY_RE`, `CONFIG_CRITICALITIES`, tipos `ConfigDraft`, `ConfigTarget`, `ConfigUrlResult`) e canais públicos de prova (DNS TXT via DoH e arquivo `https://<domínio>/.well-known/simuwatch-proof.txt`), sem credenciais.
- Produces: `ONBOARDING_PROOF_TXT_PREFIX` (`_simuwatch`), `ONBOARDING_PROOF_PATH`, `normalizeOnboardingDomain`, `onboardingProofToken`, `proofInstructions(domain)`, `verifyDomainProofPublic(domain, options?)` e `createOnboardingFlow(options?)` com estado `domain` → `proof` → `allowlist` (`submitInput`, `verifyProof`, `generateAllowlist`, `backToDomain`, `reset`); modal `#onboarding-modal` em `dashboard/index.html` (botão "Assistente de onboarding", passo 1 dados/URL, passo 2 instruções TXT/arquivo + verificação, passo 3 JSON com download/cópia) integrado em `dashboard/src/main.ts` e `dashboard/src/styles.css`. Sem prova aprovada, nenhuma allowlist é gerada (RF-9, RF-10, RF-11, RF-12, RN-5).

- [x] **Step 1: Escrever o teste que falha** em `monitoracao/tests/unit/onboarding.test.ts`: fluxo exige a prova antes de gerar a configuração; sem prova, nenhuma allowlist é gerada.

- [x] **Step 2: Rodar e confirmar que falha** — Expected: FAIL.

- [x] **Step 3: Implementar `dashboard/src/onboarding.ts` e o fluxo em `dashboard/index.html`.**

- [x] **Step 4: Rodar e confirmar que passa** — Expected: PASS.

### Task 9: Gate de prova no modo live

**Files:**
- Modify: `monitoracao/scripts/validate-config.ts`, `monitoracao/lib/allowlist.ts`

**Interfaces:**
- Consumes: `verifyDomainProof` (Task 7) como verificador padrão, injetável via `DomainProofVerifier`, e a validação estrutural `validateLiveTarget` (inalterada).
- Produces: `validateLiveTargetProof(baseUrl, allowlist, { allowLocalHttp?, verifyProof? }): Promise<LiveTargetProofValidation>` em `monitoracao/lib/allowlist.ts`, que exige prova pública para a origem base e para cada host de rota distinto não-loopback (falha fechada em erro do verificador; `verifiedDomains` ordenados; loopback local dispensado por não ser domínio público); `runValidateConfig(argv, options?)` exportado de `monitoracao/scripts/validate-config.ts` (`--mode live` reprova sem prova e inclui `proof` no JSON de sucesso; `--mode mock` inalterado); `run-monitor.ts` aplica o mesmo gate antes de iniciar uma execução live (RF-10, RF-11, RN-5).

- [x] **Step 1: Escrever o teste que falha** em `monitoracao/tests/unit/live-domain-proof.test.ts`: `validate:config --mode live` reprova alvos sem prova aprovada.

- [x] **Step 2: Rodar e confirmar que falha** — Expected: FAIL.

- [x] **Step 3: Implementar o gate no validador live.**

- [x] **Step 4: Rodar e confirmar que passa** — Expected: PASS.
