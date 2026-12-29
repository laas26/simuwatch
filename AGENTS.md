# Instruções para agentes

Este arquivo reúne regras de trabalho e invariantes do SimuWatch. Para visão funcional e procedimentos completos, consulte `README.md` e `docs/`.

## Escopo e segurança

- O monitor não autentica, não envia formulários nem grava dados em serviços. Interações só podem ser comandos explícitos na allowlist, limitados a canvas visível e inspecionável na mesma origem.
- Não interaja com DOM interno de iframe cross-origin. Capture a página externa e registre `interaction.responded: null` quando não for possível avaliar a resposta.
- Screenshots originais ficam em `monitoracao/out/evidences/`, ignorados pelo Git. O workflow sincroniza automaticamente as cópias para `dashboard/public/evidences/` (elas viajam só no artifact do Pages, sem commit no repositório); esse conteúdo fica público no Pages e nunca deve ir para `monitor-data`.
- A allowlist live em `monitoracao/config/allowlist.json` só pode conter hosts e rotas autorizados pelo responsável; não teste domínios reais sem autorização escrita.
- Alvos autorizados: os dois simuladores próprios em `simuladores/`, publicados em `https://laas26.github.io/simuwatch/`. Nenhum domínio de terceiros está incluído.
- O modo live local (`SIMUWATCH_MONITOR_LOCAL_HTTP=true`) aceita apenas hosts de loopback (`127.0.0.1`, `localhost`, `::1`) e nunca afrouxa as regras de HTTPS para alvos remotos.
- Não altere `.github/workflows/ci-security.yml`.
- Não altere configurações remotas, publique, faça commit, push ou crie branches remotas sem autorização explícita.
- Antes de qualquer publicação, confirme o destino e verifique se já existe conteúdo publicado que seria substituído.
- Não invente SHAs de Actions; use SHAs completos verificados e comentários de versão.
- Não use `pull_request_target`.
- Não interpole dados não confiáveis diretamente em comandos de shell; passe-os por variáveis de ambiente.
- Prefira `GITHUB_TOKEN` quando ele atender à operação; não use PAT sem necessidade.
- Não publique traces, vídeos, dados pessoais ou segredos.
- `unknown` significa não testado e nunca deve ser tratado como aprovado.

## Contratos

- Nos contratos de resultados e índice, `schemaVersion` é `1.0.0` (o contrato da allowlist usa `1`).
- Status válidos: `up`, `degraded`, `down`, `unknown`.
- Histórico é imutável em `history/AAAA/MM/DD/<run-id>-<tentativa>.json`.
- `latest.json` e `index.json` são derivados do histórico; uma execução divergente não pode sobrescrever outra com o mesmo identificador.
- A URL de um alvo monitorado só pode ser publicada quando HTTPS. No mock local, use `route`.
- O painel valida os dados antes de renderizar; payload inválido mantém a demonstração.
- O painel usa caminhos relativos para funcionar em hospedagem estática.

## Mapa do projeto

- `monitoracao/config/allowlist.json`: alvos live explicitamente autorizados.
- `monitoracao/config/allowlist.example.json`: modelo inerte com host reservado; não autoriza produção.
- `monitoracao/config/mock-allowlist.json`: alvos exclusivos do servidor local de testes.
- `monitoracao/lib/allowlist.ts`: valida host, HTTPS, rotas e credenciais.
- `monitoracao/lib/checks.ts`: navegação, comandos allowlisted no canvas, screenshots locais e inspeção de iframe/canvas.
- `monitoracao/lib/normalize.ts` e `monitoracao/lib/schema.ts`: normalização, histórico e validação dos contratos.
- `monitoracao/scripts/`: execução, persistência e validação dos resultados.
- `monitoracao/tests/`: testes Playwright, unitários e páginas mock.
- `dashboard/`: painel estático em TypeScript, sem backend.
- `dashboard/src/monitor-adapter.ts`: validação/adaptação do contrato normalizado.
- `schemas/`: schemas versionados dos resultados e do índice; evidência e interação são campos opcionais.
- `.github/workflows/synthetic-monitor.yml`: automação do monitoramento.
- `.github/workflows/pages-demo.yml`: build e deploy do painel no Pages.
- `.github/workflows/ci-security.yml`: esteira de segurança (não alterar).
- `docs/`: arquitetura, como-executar, como-adicionar-simulador, runbooks e screenshots.

## Validação local

Consulte o `README.md` e `docs/como-executar.md` para instalar dependências e ver todos os comandos. Os principais são:

```bash
cd monitoracao
npm test                 # typecheck + unit + E2E
npm run validate:config
npm run monitor:mock
npm run validate:result
npm run build:index
npm run demo:scenarios
npm run demo:gate
```

O modo mock e os cenários usam apenas `127.0.0.1`. O modo live requer autorização escrita, allowlist preenchida e `SIMUWATCH_MONITOR_LIVE_ENABLED=true`. Simuladores sem teste permanecem `unknown`.
