# Como executar - guia completo

O `README.md` mantém apenas o bloco de início rápido. Este guia reúne todos os comandos: testes, cenários demonstrativos, painel local, modo live autorizado e execução em loopback.

**Requisitos:** Node.js 20 ou superior e npm.

> [!IMPORTANT]
> Os comandos do modo **live** só devem ser usados depois de autorização escrita do responsável, com allowlist correspondente, alvos em HTTPS e a variável `SIMUWATCH_MONITOR_LIVE_ENABLED=true`. Uma entrada na allowlist, por si só, não comprova autorização. Consulte [SECURITY.md](../SECURITY.md).

**Neste guia**

- [Testes e cenários demonstrativos](#testes-e-cenários-demonstrativos)
- [Painel local](#painel-local)
- [Monitoramento live autorizado](#monitoramento-live-autorizado)
- [Execução local do modo live (somente loopback)](#execução-local-do-modo-live-somente-loopback)
- [Comandos principais](#comandos-principais)
- [Ver também](#ver-também)

## Testes e cenários demonstrativos

Os cenários mock usam somente `127.0.0.1` e não consultam a allowlist live.

```bash
cd monitoracao
npm ci
npx playwright install chromium
npm test                 # typecheck + testes unitários + E2E
npm run demo:scenarios   # cenários demonstrativos
npm run demo:gate        # quality gate demonstrativo
```

> `npm run demo:gate` reproduz cenários intencionalmente `degraded` e `down` e pode terminar com código de saída `1`. Isso demonstra o comportamento do gate; não é alerta de produção.

## Painel local

O comando `dashboard:serve` serve `dashboard/dist` como está (prévia fiel ao GitHub Pages), com o relatório e as capturas dos simuladores empacotados.

```bash
cd dashboard
npm ci
npm run build

cd ../monitoracao
npm ci
npm run dashboard:serve
# http://127.0.0.1:4174/dashboard/
```

Para abrir o painel no modo fixture `ready`:

```bash
npm run dashboard:serve:fixtures
# http://127.0.0.1:4176/dashboard/
```

## Monitoramento live autorizado

Configure `monitoracao/config/allowlist.json` com os hosts e caminhos aprovados. A origem cadastrada em `hosts` deve ser apenas a origem HTTPS, sem caminho adicional, query ou fragmento.

### PowerShell

```powershell
cd monitoracao
npm ci
npx playwright install chromium
$env:SIMUWATCH_MONITOR_BASE_URL = "https://host-autorizado.example/"
npx tsx scripts/validate-config.ts --mode live
$env:SIMUWATCH_MONITOR_LIVE_ENABLED = "true"
npm run monitor:live
```

### Bash

```bash
cd monitoracao
npm ci
npx playwright install chromium
export SIMUWATCH_MONITOR_BASE_URL="https://host-autorizado.example/"
npx tsx scripts/validate-config.ts --mode live
SIMUWATCH_MONITOR_LIVE_ENABLED=true npm run monitor:live
```

`validate-config.ts` verifica a configuração sem navegar até os simuladores. `monitor:live` navega pelas rotas da allowlist, grava `monitoracao/out/live-report.json` e sincroniza relatório e screenshots para `dashboard/public/`. Essa sincronização pode deixar arquivos modificados no checkout; revise `git status` antes de publicar.

Para a origem autorizada `https://laas26.github.io/simuwatch/`:

```bash
cd monitoracao
export SIMUWATCH_MONITOR_BASE_URL="https://laas26.github.io/"
npx tsx scripts/validate-config.ts --mode live
SIMUWATCH_MONITOR_LIVE_ENABLED=true npm run monitor:live
```

## Execução local do modo live (somente loopback)

O runner aceita HTTP apenas em `127.0.0.1`, e somente com liberação explícita `SIMUWATCH_MONITOR_LOCAL_HTTP=true`. Serva o build real no mesmo prefixo do Pages e aponte a base URL para o loopback:

```bash
cd dashboard
npm run build

cd ../monitoracao
npm run simulators:serve -- --port 4180
```

Em outro terminal (Bash):

```bash
cd monitoracao
SIMUWATCH_MONITOR_LOCAL_HTTP=true \
SIMUWATCH_MONITOR_BASE_URL="http://127.0.0.1:4180/" \
SIMUWATCH_MONITOR_LIVE_ENABLED=true \
npm run monitor:live
```

Em outro terminal (PowerShell):

```powershell
cd monitoracao
$env:SIMUWATCH_MONITOR_LOCAL_HTTP = "true"
$env:SIMUWATCH_MONITOR_BASE_URL = "http://127.0.0.1:4180/"
$env:SIMUWATCH_MONITOR_LIVE_ENABLED = "true"
npm run monitor:live
```

Alvos remotos continuam exigindo HTTPS; a exceção local nunca afrouxa a allowlist nem libera outros hosts.

## Comandos principais

| Comando | Descrição |
| --- | --- |
| `npm test` | Typecheck, testes unitários e E2E |
| `npm run typecheck` | Apenas verificação de tipos |
| `npm run monitor:mock` | Execução mock completa em `out/mock-result.json` |
| `npm run validate:config` | Valida a configuração em modo mock |
| `npm run validate:result` | Valida o resultado mock contra o schema |
| `npm run build:index` | Constrói `index.json` a partir de `out/history` |
| `npm run demo:scenarios` | Cenários demonstrativos no servidor local |
| `npm run demo:gate` | Quality gate demonstrativo (pode retornar `1`) |
| `npm run dashboard:serve` | Painel em `http://127.0.0.1:4174/dashboard/` |
| `npm run dashboard:serve:fixtures` | Painel no modo fixture `ready` (`:4176`) |
| `npm run simulators:serve -- --port 4180` | Serve os simuladores no mesmo prefixo do Pages |
| `npm run monitor:live` | Execução live (exige autorização e allowlist) |

## Ver também

- [Como Adicionar um Simulador](como-adicionar-simulador.md)
- [Arquitetura do Projeto](arquitetura.md)
- [Runbooks de Resposta a Incidentes](runbooks.md)
- [Política de Segurança](../SECURITY.md)
