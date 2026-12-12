# Changelog

Todas as mudanças notáveis do SimuWatch são registradas neste arquivo.
O formato segue o [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e
o versionamento segue o [Semantic Versioning](https://semver.org/lang/pt-BR/).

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
