# SimuWatch Implementation Plan (Fase 1)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implementar a fase 1 do SimuWatch: monitoramento sintético de caixa-preta, contratos versionados, painel estático e modo mock, conforme descrito na design.

**Architecture:** A fase 1 é composta por seis trabalhos independentes: (1) contratos versionados em `schemas/` com validação Ajv; (2) validação da allowlist de alvos; (3) runner Playwright com checks de HTTP, iframe, canvas, console, interações e screenshots; (4) normalização dos resultados, histórico imutável e `latest.json`/`index.json` derivados; (5) painel estático que valida os dados antes de renderizar; (6) cenários mock e quality gate.

**Tech Stack:** Node.js 20+, npm, TypeScript, Playwright + Chromium, Ajv (JSON Schema), GitHub Actions; Markdown/HTML por string no painel.

**Spec:** `docs/sdd/specs/2026-12-15-simuwatch-design.md`

**Status:** implementado. Checkboxes marcados no alinhamento do plano com o código existente (os testes de `checkRoute` e do painel são E2E em Playwright; os cenários mock são validados pelos scripts `demo:scenarios`/`demo:gate`).

## Global Constraints

- Node.js 20+, npm; TypeScript; Playwright + Chromium; JSON Schema (Ajv); GitHub Actions.
- Contratos versionados: resultado e índice usam `schemaVersion` `1.0.0`; o contrato da allowlist usa `1`.
- Regras do projeto (AGENTS.md): status válidos; histórico imutável em `history/AAAA/MM/DD/<run-id>-<tentativa>.json`; `latest.json` e `index.json` são derivados; uma execução divergente não pode sobrescrever outra com o mesmo identificador.
- Live exige autorização escrita, allowlist correspondente e HTTPS; o modo local aceita apenas hosts de loopback (`127.0.0.1`, `localhost`, `::1`) e nunca afrouxa as regras de HTTPS para alvos remotos.
- Não alterar `.github/workflows/ci-security.yml`; não usar `pull_request_target`.
- Interpolar dados não confiáveis diretamente em comandos de shell: passá-los por variáveis de ambiente.

## Review Focus

- **Allowlist com host inválido ou path malformado:** comportamento esperado: a validação reprova a configuração (Task 2).
- **Resultado JSON inválido contra schema:** comportamento esperado: a validação reprova (Task 1).
- **Monitor com status `unknown`:** comportamento esperado: não conta como aprovação; o quality gate reprova (Task 6).
- **Sessão live sem autorização:** comportamento esperado: modo live bloqueado (Task 2).
- **Painel com payload inválido:** comportamento esperado: o painel mantém a demonstração (Task 5).

---

### Task 1: Contratos versionados (schemas)

**Files:**
- Create: `schemas/allowlist.schema.json`, `schemas/monitor-results.schema.json`, `schemas/monitor-index.schema.json`

**Interfaces:**
- Consumes: N/A
- Produces: `validateMonitorResult`, `validateMonitorIndex`, `assertValidMonitorResult`, `assertValidMonitorIndex` (em `monitoracao/lib/schema.ts`).

- [x] **Step 1: Escrever o teste que falha** em `monitoracao/tests/unit/schema.test.ts`: schemas ausentes ou inválidos são reprovados; schemas válidos passam.

- [x] **Step 2: Rodar o teste e confirmar que falha** — Run: `cd monitoracao && node --import tsx --test tests/unit/schema.test.ts`; Expected: FAIL (módulos de validação não existem).

- [x] **Step 3: Implementar os schemas em `schemas/` e as funções de validação em `monitoracao/lib/schema.ts`.**

- [x] **Step 4: Rodar o teste e confirmar que passa** — Expected: PASS.

### Task 2: Validação da allowlist

**Files:**
- Create: `monitoracao/lib/allowlist.ts`

**Interfaces:**
- Consumes: N/A
- Produces: `normalizeHost`, `validateRoutePath`, `validateAllowlist`, `loadAllowlist`, `validateLiveTarget`, `localHttpEnabled`, `assertRouteAllowed`.

- [x] **Step 1: Escrever o teste que falha** em `monitoracao/tests/unit/allowlist.test.ts`: host não normalizado, path malformado, duplicados e origem live inválida são reprovados; origem loopback aceita com `SIMUWATCH_MONITOR_LOCAL_HTTP=true`.

- [x] **Step 2: Rodar o teste e confirmar que falha** — Expected: FAIL.

- [x] **Step 3: Implementar `monitoracao/lib/allowlist.ts` com as funções listadas.**

- [x] **Step 4: Rodar o teste e confirmar que passa** — Expected: PASS.

### Task 3: Runner e checks (coleta)

**Files:**
- Create: `monitoracao/lib/checks.ts`, `monitoracao/scripts/run-monitor.ts`

**Interfaces:**
- Consumes: `checkRoute` (de `monitoracao/lib/checks.ts`); `run-monitor.ts` orquestra: carrega a allowlist, navega por rota, chama `checkRoute`, constrói o resultado e grava o JSON.
- Produces: `checkRoute(page, baseUrl, entry, options)`; orquestração em `run-monitor.ts`; exit code 1 se algum monitor não for `up`.

- [x] **Step 1: Escrever o teste que falha** em `monitoracao/tests/monitor.spec.ts` (Playwright E2E, pois `checkRoute` exige uma `Page` real): navegação, HTTP fora de 200-399, iframe/canvas ausentes, erro de console, ação sem resposta e screenshot esperado não capturado produzem entradas `down`/`degraded`.

- [x] **Step 2: Rodar o teste e confirmar que falha** — Run: `cd monitoracao && npx playwright test tests/monitor.spec.ts`; Expected: FAIL.

- [x] **Step 3: Implementar `monitoracao/lib/checks.ts` e `monitoracao/scripts/run-monitor.ts`.**

- [x] **Step 4: Rodar o teste e confirmar que passa** — Run: `cd monitoracao && npx playwright test tests/monitor.spec.ts`; Expected: PASS.

### Task 4: Normalização e histórico

**Files:**
- Create: `monitoracao/lib/normalize.ts`, `monitoracao/scripts/build-index.ts`

**Interfaces:**
- Consumes: `MonitorResult` validado (de `schemas/monitor-results.schema.json`).
- Produces: `buildResult`, `historyPathFor`, `writeJson`, `readJson`, `loadHistoryEntries`, `applyRetention`, `rebuildHistory`; script `build:index` escreve `latest.json` e `index.json`.

- [x] **Step 1: Escrever o teste que falha** em `monitoracao/tests/unit/normalize.test.ts`: `buildResult` deriva resumo e status; `historyPathFor` produz `history/AAAA/MM/DD/<run-id>-<tentativa>.json`; `rebuildHistory` gera `latest.json` e `index.json`.

- [x] **Step 2: Rodar o teste e confirmar que falha** — Expected: FAIL.

- [x] **Step 3: Implementar `monitoracao/lib/normalize.ts` e `monitoracao/scripts/build-index.ts`.**

- [x] **Step 4: Rodar o teste e confirmar que passa** — Expected: PASS.

### Task 5: Painel estático

**Files:**
- Create: `dashboard/src/monitor-adapter.ts`, `dashboard/src/main.ts`, `dashboard/index.html`
- Modify: `dashboard/scripts/copy-assets.ts`

**Interfaces:**
- Consumes: JSONs do contrato (`monitor-result`, índice) já validados.
- Produces: adaptador/validação dos payloads; renderização por string; cópia de assets no build.

- [x] **Step 1: Escrever o teste que falha** em `monitoracao/tests/unit/adapter.test.ts` (payloads inválidos são rejeitados; payloads válidos são adaptados) e em `monitoracao/tests/dashboard.spec.ts` (E2E: o painel mantém a demonstração e não renderiza payload quebrado).

- [x] **Step 2: Rodar o teste e confirmar que falha** — Expected: FAIL.

- [x] **Step 3: Implementar `dashboard/src/monitor-adapter.ts`, `dashboard/src/main.ts`, `dashboard/index.html` e ajustar `dashboard/scripts/copy-assets.ts`.**

- [x] **Step 4: Rodar o teste e confirmar que passa** — Run: `cd monitoracao && npm run test:unit` e `npx playwright test tests/dashboard.spec.ts`; Expected: PASS.

### Task 6: Modo mock e cenários

**Files:**
- Create: `monitoracao/scripts/demo-scenarios.ts`, `monitoracao/scripts/demo-gate.ts`

**Interfaces:**
- Consumes: servidor mock local (`monitoracao/tests/mock-server.ts`).
- Produces: `demo:scenarios` (gera relatórios e imagens de demonstração em `127.0.0.1`); `demo:gate` (reproduz cenários intencionalmente `degraded` e `down` e reprova com exit 1).

- [x] **Step 1: Validar os cenários mock** pelos scripts `npm run demo:scenarios` e `npm run demo:gate`: os cenários usam apenas a allowlist mock em `127.0.0.1` e o gate reprova os estados não saudáveis (cenários intencionais `degraded`/`down`, exit code 1). Não há teste unitário dedicado; a verificação segue o checklist de `docs/runbooks.md`.

- [x] **Step 2: Rodar e confirmar a reprovação esperada** — Run: `cd monitoracao && npm run demo:gate`; Expected: EXIT 1 para os cenários intencionais.

- [x] **Step 3: Implementar `monitoracao/scripts/demo-scenarios.ts` e `monitoracao/scripts/demo-gate.ts`.**

- [x] **Step 4: Rodar o cenário feliz e confirmar que passa** — Run: `cd monitoracao && npm run demo:scenarios`; Expected: PASS (relatório e imagens gerados em `127.0.0.1`).
