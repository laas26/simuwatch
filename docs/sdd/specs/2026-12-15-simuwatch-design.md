# Design — SimuWatch

## Intenção

O SimuWatch monitora simuladores como um visitante anônimo os observaria no navegador. A coleta é de caixa-preta: verifica sinais da página pública (HTTP, `iframe`, `canvas`, console, interação declarada e screenshots) sem depender do código-fonte do simulador. O coletor não confirma regras internas nem a correção pedagógica dos jogos. Hoje os simuladores são apresentados ao vivo sem nenhum sinal de saúde; se a página falha no meio da demonstração, isso só é descoberto na hora.

## Objetivos

1. Verificar rotas explicitamente configuradas (allowlist) sem autenticar, sem enviar formulários e sem gravar dados em serviços externos.
2. Coletar sinais observáveis via Playwright: resposta HTTP entre 200 e 399, presença e visibilidade de `iframe` e `canvas` conforme a configuração, erros de console, resposta visual de interações declaradas e screenshots.
3. Produzir JSON normalizado no contrato `schemaVersion` `1.0.0`, validado por schemas versionados (Ajv), com histórico imutável e `latest.json`/`index.json` derivados.
4. Expor o resultado em painel estático (HTML, CSS, TypeScript compilado, sem backend), que valida os dados antes de renderizar e mantém a demonstração quando o payload é inválido.
5. Classificar cada monitor em `up`, `degraded`, `down` ou `unknown`; `unknown` nunca significa aprovação.
6. Detectar e comunicar falhas críticas (`down` e `degraded`) sem depender de alguém abrir o painel (alertas proativos, fase 2).
7. Mostrar disponibilidade e tempo de resposta ao longo das semanas por rota (histórico temporal com SLA, fase 2).
8. Permitir que o dono de uma aplicação gere a própria configuração de teste com segurança (onboarding assistido, fase 2).

## Não objetivos

- Não autentica, não envia formulários nem grava dados em serviços externos.
- Não inspeciona o DOM interno de `iframe` cross-origin.
- Não corrige simuladores nem comprova regras internas dos jogos.
- Não monitora domínios de terceiros sem autorização escrita.
- Não há backend, banco de dados e autenticação de usuários; não há medição de performance nem regressão visual.

## Anti-objetivos

- Não inferir que o jogo respondeu (`iframe`/`canvas` cross-origin): apenas sinais observáveis. Quando a resposta de uma interação não pode ser avaliada, registra `interaction.responded: null`.
- Não tratar `unknown` como aprovação.
- Não publicar a URL de um alvo monitorado quando não for HTTPS (no mock local, use `route`).
- Não alterar os contratos existentes de forma incompatível.

## Restrições

- Node.js 20+, npm; TypeScript; Playwright + Chromium; JSON Schema (Ajv); GitHub Actions.
- Contratos versionados: resultado e índice usam `schemaVersion` `1.0.0`; o contrato da allowlist usa `1`.
- Regras do projeto (AGENTS.md): status válidos; histórico imutável em `history/AAAA/MM/DD/<run-id>-<tentativa>.json`; `latest.json` e `index.json` são derivados; uma execução divergente não pode sobrescrever outra com o mesmo identificador.
- Live exige autorização escrita, allowlist correspondente e HTTPS; o modo local aceita apenas hosts de loopback (`127.0.0.1`, `localhost`, `::1`) e nunca afrouxa as regras de HTTPS para alvos remotos.
- Não alterar `.github/workflows/ci-security.yml`; não usar `pull_request_target`.
- Interpolar dados não confiáveis diretamente em comandos de shell: passá-los por variáveis de ambiente.

## Abordagens consideradas

- **Monitor de caixa-preta via Playwright:** (1) Playwright navega como visitante, inspeciona `iframe`, `canvas` e console e executa interações declaradas — escolhida; (2) inspeção programática do código-fonte — descartada porque a coleta precisa acontecer de fora, do mesmo jeito que um visitante veria.
- **Contratos versionados antes de banco de dados:** (1) JSON Schema versionado para allowlist, resultado e índice — escolhida; (2) banco de dados — descartada porque não é necessário para o produto.
- **Painel estático:** (1) HTML, CSS, TypeScript compilado, JSON e PNGs — escolhida; (2) backend dedicado — descartada.
- **Publicação no GitHub Pages:** (1) hospedagem estática na mesma origem dos simuladores, sob o subcaminho `/simuwatch/` — escolhida; (2) outro host — descartada.
- **Alertas proativos:** (1) webhooks configurados pelo usuário (Slack, Discord e e-mail) — escolhida; (2) notificação apenas no painel — descartada porque não comunica fora da demonstração.
- **Histórico temporal:** (1) cálculo a partir do histórico JSON já versionado, sem banco de dados — escolhida; (2) banco de dados — descartada porque não é necessário para o produto.
- **Onboarding assistido:** (1) assistente guiado com prova de propriedade do domínio por DNS TXT ou arquivo — escolhida; (2) cadastro automatizado — descartada porque o projeto não tem autenticação.

## Decisões de implementação

- `requireIframe` é opcional e assume `true` quando omitido; com `requireIframe: false`, a ausência de `iframe` é não aplicável (`unknown`), não falha.
- `requireCanvas` é opcional e assume `false` quando omitido; quando exigido, o `canvas` deve estar visível e com dimensões plausíveis.
- Ações permitidas: teclas de seta, `Space`, `Escape` e teclas alfanuméricas curtas; ou `{ "type": "click", "x": 100, "y": 80 }`. No máximo 100 ações por rota.
- `readyDelayMs` é opcional (0 a 20000) e aguarda a estabilização do jogo após o carregamento.
- A resposta visual de uma interação é confirmada por comparação de pixels antes/depois; mudança de pixels é resposta observada, não correção do jogo.
- Rotas live atuais: `arena-sumo` (`/simuwatch/simuladores/arena-sumo/`, `requireCanvas: true`, `requireIframe: false`, botão `Iniciar`, ações click + `ArrowUp` + `ArrowRight`) e `robo-labirinto` (`/simuwatch/simuladores/robo-labirinto/`, `requireCanvas: true`, `requireIframe: false`, botão `PF`, ações `ArrowRight` + `ArrowUp`).
- Um botão inicial (`startButtonText`/`startButtonSelector`) só é clicado se estiver visível e não fizer parte de um formulário.
- A sincronização do modo live copia apenas relatórios JSON e PNGs válidos para `dashboard/public/`; revisar o diff antes de publicar.
- Alertas são disparados apenas em execuções live autorizadas; cenários mock continuam silenciosos (RF-4).
- Os gráficos de SLA são calculados a partir do histórico JSON versionado, sem novo banco de dados (RF-7, RN-4).
- O onboarding exige prova de propriedade do domínio por DNS TXT ou arquivo antes de gerar a configuração live (RF-10, RF-11, RN-5).
- Segredos de webhook ficam em variáveis de ambiente (`SIMUWATCH_ALERT_*`, `SIMUWATCH_SMTP_*`), fora do Git (RN-1); na `feat/fase-2`, a deduplicação de alertas persiste o estado em `out/alert-state.json` entre execuções.
- O `out/sla.json` declara `schemaVersion` `1.0.0`, mas ainda não tem schema versionado em `schemas/` — a validação atual é manual no painel (RN-6 pendente em qualquer branch; ver a Tarefa 5 do plano).
- Limite de taxa por execução (RN-3) não está implementado em nenhuma branch: a contenção atual é a deduplicação por `rota|status`. Registrado como dívida na Tarefa 10 do plano.

## Rastreabilidade com o PRD da Fase 2

> **Status:** a implementação vive na branch `feat/fase-2`. Os itens abaixo referem-se a essa branch.

- **Requisitos funcionais:** RF-1, RF-2, RF-3, RF-4 → alertas (objetivo 6); RF-5, RF-6, RF-7, RF-8 → histórico com SLA (objetivo 7); RF-9, RF-10, RF-11, RF-12 → onboarding (objetivo 8).
- **Requisitos não funcionais:** RN-1 (segredos em variáveis de ambiente), RN-2 (painel estático), RN-4 (SLA reproduzível) e RN-5 (canais públicos de prova) estão atendidos na `feat/fase-2`; **RN-3 e RN-6 permanecem pendentes** em qualquer branch e estão registrados no plano (Tarefa 10 e Tarefa 5, Passo 5).
- Pendências, dependências e candidatos de fase futura: ver o plano, seção **Projeção**.

## Verificação

- `cd monitoracao && npm test` (typecheck + unit + E2E).
- `npm run validate:config`, `npm run validate:result`, `npm run build:index`, `npm run demo:scenarios`, `npm run demo:gate` (este último pode retornar 1 por cenários intencionalmente `degraded` e `down`). Com a fase 2 (`feat/fase-2`): `npm run build:sla`.
- `cd dashboard && npm run build`.
- Os cenários mock usam apenas `127.0.0.1`.
