# SimuWatch

[![Painel ao Vivo](https://img.shields.io/badge/Painel-ao%20vivo-2f795f?style=flat)](https://laas26.github.io/simuwatch/#inicio)
[![CI](https://img.shields.io/github/actions/workflow/status/laas26/simuwatch/synthetic-monitor.yml?branch=develop&style=flat&label=CI)](https://github.com/laas26/simuwatch/actions/workflows/synthetic-monitor.yml)
![Versão](https://img.shields.io/badge/Vers%C3%A3o-1.1.2-425466?style=flat)

> **SimuWatch** é um projeto independente. Logotipo, nome e aplicações pertencem ao próprio projeto; qualquer cópia, fork ou derivação não implica parceria ou afiliação.
> [**Repositório oficial.**](https://github.com/laas26/simuwatch/)

O **SimuWatch** é um monitor sintético de caixa-preta para **aplicações web interativas e gráficas (`<canvas>`)**, como simuladores educacionais, laboratórios virtuais e jogos HTML5. O Playwright verifica rotas explicitamente configuradas, observa sinais HTTP, `iframe`, `canvas` e console, executa apenas interações declaradas e produz resultados JSON validados por schema. O painel dispensa servidor backend dedicado, sendo publicado no GitHub Pages e atualizado de forma automatizada via GitHub Actions, sem exigir acesso ao código-fonte das aplicações monitoradas.


**Por que existe:** simuladores costumam ser apresentados ao vivo sem nenhum sinal de saúde: se a página falha no meio da demonstração, isso só é descoberto na hora. E como o simulador é caixa-preta, sem acesso ao código-fonte para testar por dentro, a verificação precisa acontecer de fora, do mesmo jeito que um visitante veria.

Os dois alvos monitorados são aplicações próprias publicadas junto com o painel:

| Simulador | Rota | Início |
| --- | --- | --- |
| Arena de Robôs - Simulação 2D | `/simuwatch/simuladores/arena-sumo/` | botão **Iniciar** |
| Navegação em Labirinto - Simulação 2D | `/simuwatch/simuladores/robo-labirinto/` | botão **PF** |

O código-fonte dessas aplicações fica em `simuladores/` e é copiado para `dashboard/dist/simuladores/` no build, na mesma origem do painel.

> [!NOTE]
> Relatórios e screenshots em `dashboard/public/` registram uma execução específica e não garantem disponibilidade atual. Execuções live exigem autorização, allowlist e HTTPS: veja a [**Política de Segurança**](SECURITY.md).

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
- **Evidências locais e para o painel:** o runner salva PNGs em `monitoracao/out/evidences/`. O modo live também sincroniza o JSON e as capturas válidas para `dashboard/public/data/` e `dashboard/public/evidences/`; revise essas alterações antes de publicá-las. No CI, o workflow publica essas capturas automaticamente no site do Pages por meio de artifact de curta duração, sem commit no repositório.
- **Demonstração isolada:** cenários mock usam `127.0.0.1` e permitem reproduzir resultados sem consultar simuladores públicos.

O fluxo completo, de onde vêm as URLs até o painel publicado (inclusive o papel da branch `monitor-data`), está no guia [**Como Funciona**](docs/como-funciona.md).

## Como executar

**Requisitos:** Node.js 20+ e npm.

```bash
cd dashboard && npm ci && npm run build               # compila o painel
cd ../monitoracao && npm ci && npx playwright install chromium
npm test                                              # typecheck + unit + E2E
npm run dashboard:serve                               # http://127.0.0.1:4174/dashboard/ (Ctrl+C encerra)
```

Comandos detalhados - **modo live autorizado**, **loopback local**, **PowerShell** e **quality gate** - estão no guia [**Como Executar (completo**)](docs/como-executar.md).

## Tecnologias

![Playwright](https://img.shields.io/badge/Playwright-2EAD33?style=flat&logo=playwright&logoColor=white) ![Chromium](https://img.shields.io/badge/Chromium-478AF0?style=flat&logo=chromium&logoColor=white) ![Node.js](https://img.shields.io/badge/Node.js-339933?style=flat&logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat&logo=typescript&logoColor=white)
![JSON Schema](https://img.shields.io/badge/JSON%20Schema-Draft%202020--12-805ad5?style=flat) ![Ajv](https://img.shields.io/badge/Ajv-212121?style=flat)
![HTML5](https://img.shields.io/badge/HTML5-E34F26?style=flat&logo=html5&logoColor=white) ![CSS3](https://img.shields.io/badge/CSS3-1572B6?style=flat&logo=css3&logoColor=white)
![GitHub Actions](https://img.shields.io/badge/GitHub%20Actions-2088FF?style=flat&logo=githubactions&logoColor=white)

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
│   ├── screenshots/
├── sdd/                            # Especificações (SDD)
│   ├── arquitetura.md              # Fluxo de dados, regras e decisões técnicas
│   ├── como-adicionar-simulador.md # Guia para cadastrar novos simuladores
│   ├── como-executar.md            # Guia completo de comandos de execução
│   ├── runbooks.md                 # Procedimentos de resposta a incidentes
│   └── prd-fase-2.md               # Requisitos da próxima fase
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
├── CHANGELOG.md                    # Histórico de versões do projeto
├── CONTRIBUTING.md                 # Padrões de commits, branches e Pull Requests
├── LICENSE                         # Licença MIT
├── README.md                       # Visão geral e guia rápido de execução
└── SECURITY.md                     # Política de segurança e limites operacionais
```

- [**Índice de Documentos**](docs/README.md)
- [**Arquitetura do Projeto**](docs/arquitetura.md)
- [**Como Adicionar um Simulador**](docs/como-adicionar-simulador.md)
- [**Runbooks de Resposta a Incidentes**](docs/runbooks.md)
- [**Design do Painel**](docs/design-painel.md)
- [**PRD da Fase 2**](docs/prd-fase-2.md)
- [**Spec e Plano da Fase 2 (SDD)**](docs/sdd/plans/2026-12-15-simuwatch-fase2.md)
- [**Changelog**](CHANGELOG.md)
- [**Guia de Contribuição**](CONTRIBUTING.md)
- [**Licença MIT**](LICENSE)

- **[Ver todos os documentos do projeto](docs/README.md)**


## Equipe

<a href="https://github.com/laas26"><img src="https://github.com/laas26.png" width="48" alt="@laas26"></a> [@laas26](https://github.com/laas26) &nbsp; <a href="https://github.com/ivan-teotonio"><img src="https://github.com/ivan-teotonio.png" width="48" alt="@ivan-teotonio"></a> [@ivan-teotonio](https://github.com/ivan-teotonio) &nbsp; <a href="https://github.com/MdSFelpe"><img src="https://github.com/MdSFelpe.png" width="48" alt="@MdSFelpe"></a> [@MdSFelpe](https://github.com/MdSFelpe) &nbsp; <a href="https://github.com/iKazuh"><img src="https://github.com/iKazuh.png" width="48" alt="@iKazuh"></a> [@iKazuh](https://github.com/iKazuh)

---

<p align="center"><strong>SimuWatch</strong> · Observabilidade sintética de simuladores</p>