# Como funciona

Este guia descreve o SimuWatch de ponta a ponta em linguagem simples: de onde vêm as URLs monitoradas, quem executa os testes, o que a branch `monitor-data` guarda e como o painel mostra tudo isso. Para detalhes técnicos (contratos, schemas e status), veja [Arquitetura](arquitetura.md); para os comandos, veja [Como Executar](como-executar.md).

## Visão geral

```mermaid
flowchart LR
    A["1. Allowlist (URLs) no código"] --> B["2. Runner Playwright"]
    B --> C["3. JSON normalizado"]
    C --> D["4. CI grava na monitor-data"]
    D --> E["5. Pages serve o painel"]
```

1. **Configuração**: as URLs autorizadas ficam em `monitoracao/config/allowlist.json`, versionado no branch de código.
2. **Coleta**: o runner Playwright navega pelas rotas e mede sinais públicos: HTTP, `iframe`, `canvas`, console, interação e screenshot.
3. **Contrato**: a saída é JSON normalizado em `schemaVersion` `1.0.0`, validado antes de qualquer uso.
4. **Publicação**: no GitHub Actions, o histórico vai para a branch `monitor-data` (somente JSON).
5. **Painel**: o site estático no Pages lê esse JSON e renderiza; sem dado válido, cai na amostra demonstrativa.

## 1. Configuração - as URLs vivem no código

| Arquivo | Para quê |
| --- | --- |
| `monitoracao/config/allowlist.json` | Alvos reais (modo live): os simuladores próprios publicados |
| `monitoracao/config/mock-allowlist.json` | Rotas do servidor local usado nos testes e no modo mock |
| `monitoracao/config/allowlist.example.json` | Modelo inerte para copiar; não autoriza produção |

Cada entrada declara host, rota, criticidade, exigências de `<canvas>`/`<iframe>` e a interação autorizada (tecla ou texto do botão). Tudo é conferido contra `schemas/allowlist.schema.json`.

> [!IMPORTANT]
> Uma entrada na allowlist, por si só, não comprova autorização. O modo live exige autorização escrita do responsável; veja a [Política de Segurança](../SECURITY.md).

O painel também monta esse arquivo pelo botão **Gerar configuração**: o passo a passo está em [Como Executar - Gerar a allowlist pelo painel](como-executar.md#gerar-a-allowlist-pelo-painel).

## 2. Coleta - quem executa e o que mede

O runner (`monitoracao/scripts/run-monitor.ts`) tem dois modos:

| | `npm run monitor:mock` | `npm run monitor:live` |
| --- | --- | --- |
| Alvo | servidor fake que sobe em `127.0.0.1` | URL publicada (HTTPS) |
| Allowlist | `mock-allowlist.json` | `allowlist.json` |
| Autorização | nenhuma | escrita + `SIMUWATCH_MONITOR_LIVE_ENABLED=true` |
| Quando | testes, PRs e CI o tempo todo | agendado ou manual, depois de autorizado |

Para cada rota ele verifica:

- resposta HTTP entre 200 e 399;
- presença e visibilidade de `<iframe>` e `<canvas>`, conforme a configuração;
- erros de console;
- a interação declarada (clique no botão ou tecla), comparando os pixels antes e depois;
- a captura do screenshot como evidência.

A saída é um JSON no contrato `schemaVersion` `1.0.0`, gravado em `monitoracao/out/`, mais os PNGs em `monitoracao/out/evidences/`. Se algum monitor não ficar `up`, o processo termina com código 1, o quality gate. No modo live, o runner ainda copia o relatório e as capturas para `dashboard/public/`; revise `git status` antes de publicar esses arquivos.

## 3. Publicação - o CI e a branch monitor-data

O workflow `.github/workflows/synthetic-monitor.yml` dispara:

- **a cada 6 horas** (cron `17 */6 * * *`);
- em **pull requests** para `main`/`develop`, sempre em modo mock;
- **manualmente** (`workflow_dispatch`), escolhendo mock ou live.

Quando o modo live está liberado, o resultado segue para a branch `monitor-data`:

```mermaid
flowchart LR
    A[out/result.json] --> B[persist-history.ts]
    B --> C["history/AAAA/MM/DD/&lt;run-id&gt;-&lt;tentativa&gt;.json"]
    C --> D[latest.json]
    C --> E[index.json]
    D --> F["deploy copia para ./monitor-data/ no Pages"]
    E --> F
```

- O histórico é **imutável**: cada execução grava um arquivo novo; `latest.json` e `index.json` são derivados.
- Retenção: 90 dias e no máximo 500 execuções por padrão (`SIMUWATCH_MONITOR_HISTORY_RETENTION_DAYS` e `SIMUWATCH_MONITOR_HISTORY_MAX_RUNS`).
- **Só JSON normalizado e sanitizado vai para a branch** - nunca screenshots, traces ou vídeos.
- **As capturas da execução não vão para a branch nem para o repositório:** o job `monitor` as leva num artifact de curta retenção até o deploy, que as empacota em `./public/evidences/` no site. O deploy é reprovado se algum caminho público citado no `latest.json` não existir.
- Ninguém escreve nela à mão: apenas o job `publish` (o único com permissão `contents: write`), e somente com as variáveis de liberação ativadas.

## 4. O papel de cada lugar

| Onde | O que vive lá | Quem escreve |
| --- | --- | --- |
| `develop` / `main` | código, allowlist, painel, simuladores, documentação | pessoas, via pull request |
| branch `monitor-data` | só JSON de resultados: `history/`, `latest.json`, `index.json` | apenas o workflow `synthetic-monitor.yml` |
| GitHub Pages | site estático: painel + simuladores + cópia da `monitor-data` em `./monitor-data/` + evidências da execução em `./public/evidences/` | jobs de deploy |

> [!NOTE]
> As URLs **não** ficam na `monitor-data`. Colar configuração lá não tem efeito: essa branch é consequência da execução, não entrada dela.

## 5. Local × automatizado - a mesma allowlist, dois executores

| | Local (sua máquina) | Automatizado (GitHub Actions) |
| --- | --- | --- |
| Comando | `npm run monitor:mock` / `npm run monitor:live` | cron de 6 h, pull request ou disparo manual |
| Allowlist | a mesma (`mock-allowlist.json` / `allowlist.json`) | a mesma, versionada no repositório |
| Onde vai o resultado | `monitoracao/out/` (+ `dashboard/public/` no live) | artefato da run + branch `monitor-data` |
| Como o painel vê | você importa o JSON manualmente (**Importar arquivo**) | o Pages atualiza sozinho |
| O que é preciso | para live: autorização escrita e variáveis no shell | para live: as 5 variáveis de liberação no repositório |

Resumindo:

- **Só local, sem automação:** use `npm run monitor:mock` (ou `npm run demo:scenarios`) e importe o JSON no painel. Não ative nenhuma variável no repositório e nada será publicado.
- **Automatizar:** versione a allowlist correta em `develop` e ative as variáveis de liberação (`SIMUWATCH_MONITOR_LIVE_ENABLED`, `SIMUWATCH_MONITOR_BASE_URL`, `SIMUWATCH_MONITOR_PUBLISH_ENABLED`, `SIMUWATCH_MONITOR_DEPLOY_PAGES` e `SIMUWATCH_MONITOR_PAGES_PUBLIC_APPROVED`). A partir daí o cron roda sozinho e o painel se atualiza.

## 6. As fontes de dados do painel

| Fonte | Origem | Serve para |
| --- | --- | --- |
| **Execução real** | `live-report.json` empacotado ou `./monitor-data/latest.json` | acompanhar a saúde atual do catálogo |
| **Cenários mock** | `demo-scenarios.json`, gerado por uma execução local | apresentar estados de falha; nunca é disponibilidade real |
| **Importado** | arquivo carregado na sessão (relatório Playwright ou resultado do monitor) | analisar um relatório específico; some ao recarregar |
| **Amostra cenográfica** | dados fixos no código do painel | fallback quando não há dado publicado |

Os botões do topo trocam a fonte na hora. A amostra **não** é um modo selecionável: sem dado publicado ela aparece automaticamente, identificada pelo banner, e o retorno a partir dos cenários mock ou de um arquivo importado é por **Execução real** (quando há dado publicado) ou recarregando a página. A exportação em PDF fica na aba **Simuladores** (**Exportar PDF**).

## 7. Perguntas rápidas

**Coloco as URLs na branch `monitor-data`?**
Não. As URLs vão em `monitoracao/config/allowlist.json`, no branch de código. A `monitor-data` guarda apenas JSON de resultados já executados, gerado pelo CI.

**O que precisa para a automação live rodar?**
Quatro coisas juntas: allowlist correta versionada, workflow agendado, variáveis de liberação ativadas e autorização escrita do responsável. Sem as variáveis, o cron roda apenas o teste em mock.

**Preciso do CI para usar o painel?**
Não. O painel é estático: ele lê o que estiver publicado. Localmente você pode servir com `npm run dashboard:serve` e importar JSONs manualmente.

**Como sei se um dado é real ou de demonstração?**
Pelo banner acima dos cards. E `unknown` (não testado) nunca significa aprovado.
