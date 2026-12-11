# SimuWatch

[![Painel ao Vivo](https://shields.io)](https://github.io)
[![CI](https://shields.io)](https://github.com)
![Versão](https://shields.io)
![HTML5](https://shields.io)
![GitHub Actions](https://shields.io)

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
