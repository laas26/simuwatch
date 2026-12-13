# Changelog

Todas as mudanças notáveis do SimuWatch são registradas neste arquivo.
O formato segue o [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e
o versionamento segue o [Semantic Versioning](https://semver.org/lang/pt-BR/).

## 1.0.1 - 2026-12-13

### Corrigido

- O job de monitoramento do GitHub Actions repassa agora `SIMUWATCH_MONITOR_LIVE_ENABLED` ao executar o coletor: a pré-checagem escolhia o modo live, mas o step não levava a variável no `env` e o `run-monitor.ts` bloqueava a execução, terminando a run sem `out/result.json`. Com a correção, o monitoramento agendado monitora os dois simuladores próprios (`arena-sumo` e `robo-labirinto`), persiste o histórico na branch `monitor-data` e publica os resultados no Pages.

## 1.0.0 - 2026-12-12

Versão inicial da plataforma de monitoramento sintético.

### Adicionado

- Coletor Playwright com allowlist de hosts e rotas autorizadas, verificações de HTTP, iframe, canvas e console, e evidências em PNG.
- Contratos JSON Schema versionados (`schemaVersion` `1.0.0`) com histórico imutável em `history/AAAA/MM/DD/` e índice derivado (`latest.json` e `index.json`).
- Painel estático em TypeScript publicado no GitHub Pages, com validação de payload e modo demonstrativo quando os dados são inválidos.
- Dois simuladores próprios monitorados: Arena de Robôs (`arena-sumo`) e Robô Labirinto (`robo-labirinto`).
- Quality gates: typecheck, testes unitários e E2E, validação de configuração e de resultado, e gate dos cenários demonstrativos.
- Automação: monitoramento sintético agendado, esteira de segurança com Gitleaks e Trivy, e build do painel no Pages.
- Documentação de arquitetura, execução, cadastro de simuladores, runbooks, segurança e contribuição, além do PRD da fase 2.

### Segurança

- Allowlist ao vivo restrita a hosts e rotas autorizados pelo responsável, com HTTPS obrigatório para alvos remotos.
- Modo live local restrito a hosts de loopback, sem afrouxamento das regras de HTTPS.
- Evidências fora do Git por padrão; cópias públicas apenas quando solicitadas.
