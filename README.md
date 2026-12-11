# SimuWatch

[![Painel ao Vivo](https://img.shields.io/badge/Painel-ao%20vivo-2f795f?style=flat)](https://laas26.github.io/simuwatch/#inicio)
[![CI](https://img.shields.io/github/actions/workflow/status/laas26/simuwatch/synthetic-monitor.yml?branch=develop&style=flat&label=CI)](https://github.com/laas26/simuwatch/actions/workflows/synthetic-monitor.yml)
![Versão](https://img.shields.io/badge/Vers%C3%A3o-1.0.0-425466?style=flat)
![Visual Testing](https://img.shields.io/badge/Visual%20Testing-Playwright-2f795f?style=flat)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178c6?style=flat)
![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933?style=flat)
![JSON Schema](https://img.shields.io/badge/JSON%20Schema-Draft%202020-805ad5?style=flat)

> **SimuWatch** é um projeto independente. Logotipo, nome e aplicações pertencem ao próprio projeto; qualquer cópia, fork ou derivação não implica parceria ou afiliação.

O **SimuWatch** é um monitor sintético de caixa-preta para simuladores educacionais públicos. O Playwright verifica rotas explicitamente configuradas, observa sinais HTTP, `iframe`, `canvas` e console, executa apenas interações declaradas e produz resultados JSON validados por schema. O painel é estático e pode ser apresentado sem acesso ao código-fonte dos simuladores.

Os dois alvos monitorados são aplicações próprias publicadas junto com o painel:

| Simulador | Rota | Início |
| --- | --- | --- |
| Arena de Robôs — Simulação 2D | `/simuwatch/simuladores/arena-sumo/` | botão **Iniciar** |
| Navegação em Labirinto — Simulação 2D | `/simuwatch/simuladores/robo-labirinto/` | botão **PF** |

O código-fonte dessas aplicações fica em `simuladores/` e é copiado para `dashboard/dist/simuladores/` no build, na mesma origem do painel.

> [!NOTE]
> O repositório contém relatórios e screenshots versionados em `dashboard/public/`; eles registram uma execução e não garantem disponibilidade atual. O workflow `pages-demo.yml` está configurado para compilar e acionar o deploy demonstrativo em pushes na branch `develop` que alterem `dashboard/**` ou o próprio workflow (ou por dispatch em `develop`), mas a URL pública depende das configurações do GitHub. Execuções live exigem escopo autorizado, HTTPS, allowlist correspondente e a variável `SIMUWATCH_MONITOR_LIVE_ENABLED=true`. Uma entrada na allowlist, por si só, não comprova autorização.

[![Prévia do painel SimuWatch](docs/screenshots/dashboard-preview.png)](https://laas26.github.io/simuwatch/#inicio)

## Como funciona

```mermaid
flowchart LR
    A[Simuladores / Mocks] --> B[Playwright]
    B --> C[Checks + Evidências PNG]
    C --> D[JSON Validado]
    D --> E[Painel Web & Quality Gate]

```

- **Observação de caixa-preta:** o coletor mede o que o navegador consegue observar; não inspeciona o código ou as regras internas do jogo.
- **Status explícitos:** `up`, `degraded`, `down` e `unknown` distinguem saúde, degradação, indisponibilidade e ausência de teste. `unknown` nunca significa aprovado.
- **Evidências locais e para o painel:** o runner salva PNGs em `monitoracao/out/evidences/`. O modo live também sincroniza o JSON e as capturas válidas para `dashboard/public/data/` e `dashboard/public/evidences/`; revise essas alterações antes de publicá-las.
- **Demonstração isolada:** cenários mock usam `127.0.0.1` e permitem reproduzir resultados sem consultar simuladores públicos.

## Como executar

**Requisitos:** Node.js 20 ou superior e npm. Os exemplos live abaixo só devem ser usados depois de confirmar por escrito o escopo e as rotas com o responsável.

### Monitoramento live autorizado

Configure `monitoracao/config/allowlist.json` com os hosts e caminhos aprovados. Substitua a origem de exemplo pela origem HTTPS autorizada, cadastrada em `hosts`. O endereço deve ser apenas a origem, sem caminho adicional, query ou fragmento.

PowerShell:

    cd monitoracao
    npm ci
    npx playwright install chromium
    $env:SIMUWATCH_MONITOR_BASE_URL = "https://host-autorizado.example/"
    npx tsx scripts/validate-config.ts --mode live
    $env:SIMUWATCH_MONITOR_LIVE_ENABLED = "true"
    npm run monitor:live

Bash:

    cd monitoracao
    npm ci
    npx playwright install chromium
    export SIMUWATCH_MONITOR_BASE_URL="https://host-autorizado.example/"
    npx tsx scripts/validate-config.ts --mode live
    SIMUWATCH_MONITOR_LIVE_ENABLED=true npm run monitor:live

`validate-config.ts` verifica a configuração sem navegar até os simuladores. `monitor:live` navega pelas rotas da allowlist, grava `monitoracao/out/live-report.json` e sincroniza relatório e screenshots para `dashboard/public/`. Essa sincronização pode deixar arquivos modificados no checkout.

Para a origem autorizada `https://laas26.github.io/simuwatch/`:

    export SIMUWATCH_MONITOR_BASE_URL="https://laas26.github.io/"
    npx tsx scripts/validate-config.ts --mode live
    SIMUWATCH_MONITOR_LIVE_ENABLED=true npm run monitor:live

### Execução local do modo live (somente loopback)

O runner aceita HTTP apenas em `127.0.0.1`, e somente com liberação explícita `SIMUWATCH_MONITOR_LOCAL_HTTP=true`. Serva o build real no mesmo prefixo do Pages e aponte a base URL para o loopback:

    cd dashboard
    npm run build

    cd ../monitoracao
    npm run simulators:serve -- --port 4180

    # outro terminal
    cd monitoracao
    SIMUWATCH_MONITOR_LOCAL_HTTP=true \
    SIMUWATCH_MONITOR_BASE_URL="http://127.0.0.1:4180/" \
    SIMUWATCH_MONITOR_LIVE_ENABLED=true \
    npm run monitor:live

Alvos remotos continuam exigindo HTTPS; a exceção local nunca afrouxa a allowlist nem libera outros hosts.

### Cenários mock e quality gate demonstrativo

Os cenários rodam somente no servidor local. O gate demonstrativo reproduz também cenários intencionalmente degradados ou fora do ar e, por isso, pode terminar com código de saída `1`.

    cd monitoracao
    npm ci
    npx playwright install chromium
    npm run demo:scenarios
    npm run demo:gate

### Painel local

O comando `dashboard:serve` abre a prévia fiel ao GitHub Pages: serve `dashboard/dist` como está, com o relatório live e as capturas dos simuladores empacotadas. Abra o endereço indicado:

    cd dashboard
    npm ci
    npm run build

    cd ../monitoracao
    npm ci
    npm run dashboard:serve

    # http://127.0.0.1:4174/dashboard/

Para testar os modos de fixture do painel, use `dashboard:serve:fixtures`, que abre no modo `ready`:

    npm run dashboard:serve:fixtures

    # http://127.0.0.1:4176/dashboard/

## Tecnologias

| Área | Tecnologias |
| --- | --- |
| Navegação e coleta | Playwright, Chromium, Node.js |
| Implementação | TypeScript |
| Contratos e validação | JSON Schema Draft 2020-12, Ajv |
| Painel | HTML, CSS e TypeScript estáticos |
| Automação | GitHub Actions |

## Estrutura e Documentação

```text
.
├── .github/
│   └── workflows/                  # Esteiras de CI, segurança e deploy no Pages
├── dashboard/
│   ├── public/
│   │   ├── data/                   # Relatórios JSON sincronizados (live e mocks)
│   │   └── evidences/              # Capturas de tela públicas dos simuladores
│   └── src/                        # Interface, adaptadores e componentes estáticos
├── docs/
│   ├── screenshots/                # Captura de tela oficial do painel
│   ├── arquitetura.md              # Fluxo de dados, regras e decisões técnicas
│   ├── como-adicionar-simulador.md # Guia para cadastrar novos simuladores
│   └── runbooks.md                 # Procedimentos de resposta a incidentes
├── monitoracao/
│   ├── config/                     # Allowlist de hosts e rotas autorizadas
│   ├── lib/                        # Checks (HTTP, iframe, canvas) e validação Ajv
│   ├── scripts/                    # Runners (monitor:live, demo:scenarios, gate)
│   └── tests/                      # Suítes unitárias e E2E com Playwright
├── simuladores/
│   ├── arena-sumo/                 # Aplicação canvas própria: Arena de Robôs
│   └── robo-labirinto/             # Aplicação canvas própria: Navegação em Labirinto
├── schemas/                        # Contratos JSON Schema versionados
├── AGENTS.md                       # Regras e invariantes para agentes de código
├── CONTRIBUTING.md                 # Padrões de commits, branches e Pull Requests
├── LICENSE                         # Licença MIT
├── README.md                       # Visão geral e guia rápido de execução
└── SECURITY.md                     # Política de segurança e limites operacionais
```

- [Arquitetura do Projeto](docs/arquitetura.md)
- [Como Adicionar um Simulador](docs/como-adicionar-simulador.md)
- [Runbooks de Resposta a Incidentes](docs/runbooks.md)
- [Guia de Contribuição](CONTRIBUTING.md)
- [Política de Segurança](SECURITY.md)
- [Licença MIT](LICENSE)

---

<p align="center"><strong>SimuWatch</strong> · Observabilidade sintética de simuladores</p>
