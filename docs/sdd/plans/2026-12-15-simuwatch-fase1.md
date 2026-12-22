# SimuWatch: Plano de Implementação (Fase 1)

> **Documento histórico da implementação da fase 1.** Concluído na versão `1.0.0` em 2026-12-12. Este arquivo registra o plano usado para organizar a implementação; para o estado atual do projeto, consulte o `CHANGELOG.md`, a arquitetura em `docs/arquitetura.md` e o guia `docs/como-funciona.md`.

**Objetivo:** Implementar a fase 1 do SimuWatch: monitoramento sintético de caixa-preta, contratos versionados, painel estático e modo mock, conforme descrito na design.

**Arquitetura:** A fase 1 é composta por seis trabalhos independentes: (1) contratos versionados em `schemas/` com validação Ajv; (2) validação da allowlist de alvos; (3) runner Playwright com verificações de HTTP, iframe, canvas, console, interações e screenshots; (4) normalização dos resultados, histórico imutável e `latest.json`/`index.json` derivados; (5) painel estático que valida os dados antes de renderizar; (6) cenários mock e quality gate.

**Stack tecnológica:** Node.js 20+, npm, TypeScript, Playwright + Chromium, Ajv (JSON Schema), GitHub Actions; Markdown/HTML por string no painel.

**Especificação:** `docs/sdd/specs/2026-12-15-simuwatch-design.md`

## Restrições globais

- Node.js 20+, npm; TypeScript; Playwright + Chromium; JSON Schema (Ajv); GitHub Actions.
- Contratos versionados: resultado e índice usam `schemaVersion` `1.0.0`; o contrato da allowlist usa `1`.
- Regras do projeto (AGENTS.md): status válidos; histórico imutável em `history/AAAA/MM/DD/<run-id>-<tentativa>.json`; `latest.json` e `index.json` são derivados; uma execução divergente não pode sobrescrever outra com o mesmo identificador.
- Live exige autorização escrita, allowlist correspondente e HTTPS; o modo local aceita apenas hosts de loopback (`127.0.0.1`, `localhost`, `::1`) e nunca afrouxa as regras de HTTPS para alvos remotos.
- Não alterar `.github/workflows/ci-security.yml`; não usar `pull_request_target`.
- Interpolar dados não confiáveis diretamente em comandos de shell: passá-los por variáveis de ambiente.

## Foco de revisão

- **Allowlist com host inválido ou path malformado:** comportamento esperado: a validação reprova a configuração (Tarefa 2).
- **Resultado JSON inválido contra schema:** comportamento esperado: a validação reprova (Tarefa 1).
- **Monitor com status `unknown`:** comportamento esperado: não conta como aprovação; o quality gate reprova (Tarefa 6).
- **Sessão live sem autorização:** comportamento esperado: modo live bloqueado (Tarefa 2).
- **Painel com payload inválido:** comportamento esperado: o painel mantém a demonstração (Tarefa 5).

---

### Tarefa 1: Contratos versionados (schemas)

**Arquivos:**
- Criar: `schemas/allowlist.schema.json`, `schemas/monitor-results.schema.json`, `schemas/monitor-index.schema.json`

**Interfaces:**
- Consome: N/A
- Produz: `validateMonitorResult`, `validateMonitorIndex`, `assertValidMonitorResult`, `assertValidMonitorIndex` (em `monitoracao/lib/schema.ts`).

- [x] **Passo 1: Escrever o teste que falha** em `monitoracao/tests/unit/schema.test.ts`: schemas ausentes ou inválidos são reprovados; schemas válidos passam.

- [x] **Passo 2: Rodar o teste e confirmar que falha**. Executar: `cd monitoracao && node --import tsx --test tests/unit/schema.test.ts`; Esperado: FAIL (módulos de validação não existem).

- [x] **Passo 3: Implementar os schemas em `schemas/` e as funções de validação em `monitoracao/lib/schema.ts`.**

- [x] **Passo 4: Rodar o teste e confirmar que passa**. Esperado: PASS.

### Tarefa 2: Validação da allowlist

**Arquivos:**
- Criar: `monitoracao/lib/allowlist.ts`

**Interfaces:**
- Consome: N/A
- Produz: `normalizeHost`, `validateRoutePath`, `validateAllowlist`, `loadAllowlist`, `validateLiveTarget`, `localHttpEnabled`, `assertRouteAllowed`.

- [x] **Passo 1: Escrever o teste que falha** em `monitoracao/tests/unit/allowlist.test.ts`: host não normalizado, path malformado, duplicados e origem live inválida são reprovados; origem loopback aceita com `SIMUWATCH_MONITOR_LOCAL_HTTP=true`.

- [x] **Passo 2: Rodar o teste e confirmar que falha**. Esperado: FAIL.

- [x] **Passo 3: Implementar `monitoracao/lib/allowlist.ts` com as funções listadas.**

- [x] **Passo 4: Rodar o teste e confirmar que passa**. Esperado: PASS.

### Tarefa 3: Runner e checks (coleta)

**Arquivos:**
- Criar: `monitoracao/lib/checks.ts`, `monitoracao/scripts/run-monitor.ts`

**Interfaces:**
- Consome: `checkRoute` (de `monitoracao/lib/checks.ts`); `run-monitor.ts` orquestra: carrega a allowlist, navega por rota, chama `checkRoute`, constrói o resultado e grava o JSON.
- Produz: `checkRoute(page, baseUrl, entry, options)`; orquestração em `run-monitor.ts`; código de saída 1 se algum monitor não for `up`.

- [x] **Passo 1: Escrever o teste que falha** em `monitoracao/tests/unit/checks.test.ts`: navegação, HTTP fora de 200-399, iframe/canvas ausentes, erro de console, ação sem resposta e screenshot esperado não capturado produzem entradas `down`/`degraded`.

- [x] **Passo 2: Rodar o teste e confirmar que falha**. Esperado: FAIL.

- [x] **Passo 3: Implementar `monitoracao/lib/checks.ts` e `monitoracao/scripts/run-monitor.ts`.**

- [x] **Passo 4: Rodar o teste e confirmar que passa**. Esperado: PASS.

### Tarefa 4: Normalização e histórico

**Arquivos:**
- Criar: `monitoracao/lib/normalize.ts`, `monitoracao/scripts/build-index.ts`

**Interfaces:**
- Consome: `MonitorResult` validado (de `schemas/monitor-results.schema.json`).
- Produz: `buildResult`, `historyPathFor`, `writeJson`, `readJson`, `loadHistoryEntries`, `applyRetention`, `rebuildHistory`; script `build:index` escreve `latest.json` e `index.json`.

- [x] **Passo 1: Escrever o teste que falha** em `monitoracao/tests/unit/normalize.test.ts`: `buildResult` deriva resumo e status; `historyPathFor` produz `history/AAAA/MM/DD/<run-id>-<tentativa>.json`; `rebuildHistory` gera `latest.json` e `index.json`.

- [x] **Passo 2: Rodar o teste e confirmar que falha**. Esperado: FAIL.

- [x] **Passo 3: Implementar `monitoracao/lib/normalize.ts` e `monitoracao/scripts/build-index.ts`.**

- [x] **Passo 4: Rodar o teste e confirmar que passa**. Esperado: PASS.

### Tarefa 5: Painel estático

**Arquivos:**
- Criar: `dashboard/src/monitor-adapter.ts`, `dashboard/src/main.ts`, `dashboard/index.html`
- Modificar: `dashboard/scripts/copy-assets.ts`

**Interfaces:**
- Consome: JSONs do contrato (`monitor-result`, índice) já validados.
- Produz: adaptador/validação dos payloads; renderização por string; cópia de assets no build.

- [x] **Passo 1: Escrever o teste que falha** em `monitoracao/tests/unit/adapter.test.ts`: payloads inválidos são rejeitados; payloads válidos são adaptados; o painel renderiza a demonstração quando o payload é inválido.

- [x] **Passo 2: Rodar o teste e confirmar que falha**. Esperado: FAIL.

- [x] **Passo 3: Implementar `dashboard/src/monitor-adapter.ts`, `dashboard/src/main.ts`, `dashboard/index.html` e ajustar `dashboard/scripts/copy-assets.ts`.**

- [x] **Passo 4: Rodar o teste e confirmar que passa**. Esperado: PASS.

### Tarefa 6: Modo mock e cenários

**Arquivos:**
- Criar: `monitoracao/scripts/demo-scenarios.ts`, `monitoracao/scripts/demo-gate.ts`

**Interfaces:**
- Consome: servidor mock local (`monitoracao/tests/mock-server.ts`).
- Produz: `demo:scenarios` (gera relatórios e imagens de demonstração em `127.0.0.1`); `demo:gate` (reproduz cenários intencionalmente `degraded` e `down` e reprova com código de saída 1).

- [x] **Passo 1: Escrever o teste que falha** em `monitoracao/tests/unit/demo.test.ts`: os cenários mock usam apenas `127.0.0.1` e o gate reprova os estados não saudáveis.

- [x] **Passo 2: Rodar o teste e confirmar que falha**. Esperado: FAIL.

- [x] **Passo 3: Implementar `monitoracao/scripts/demo-scenarios.ts` e `monitoracao/scripts/demo-gate.ts`.**

- [x] **Passo 4: Rodar o teste e confirmar que passa**. Esperado: PASS.
