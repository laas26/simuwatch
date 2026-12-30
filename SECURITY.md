# Política de Segurança

Este documento define o que o monitoramento do SimuWatch pode fazer, como as evidências são tratadas e como relatar um problema.

## Escopo e autorização

- Alvos autorizados: apenas os dois simuladores próprios publicados pelo projeto (`simuladores/arena-sumo/` e `simuladores/robo-labirinto/`). Nenhum domínio de terceiros entra na allowlist nem deve ser monitorado.
- O monitor é de caixa-preta: não autentica, não preenche formulários, não envia transações e não grava em bancos ou APIs de negócio.
- A allowlist (`monitoracao/config/allowlist.json`) fixa os limites técnicos (origem HTTPS, hosts e caminhos) e não constitui autorização: a presença de um host nela não autoriza acessá-lo.
- `npm run monitor:live` exige autorização escrita do responsável, `SIMUWATCH_MONITOR_LIVE_ENABLED=true` e uma base URL HTTPS compatível com a allowlist. A única exceção HTTP é loopback (`127.0.0.1`, `localhost` ou `::1`) com `SIMUWATCH_MONITOR_LOCAL_HTTP=true`, usada apenas para servir o mesmo conteúdo localmente; alvos remotos continuam exigindo HTTPS.

## Interação no navegador

- Cliques e teclas executados pelo runner vêm apenas da configuração declarada por rota na allowlist e ficam limitados ao canvas visível e inspecionável na mesma origem.
- Uma interação pode alterar o estado temporário do jogo no navegador; nunca deve autenticar usuários, submeter formulários ou acionar recursos fora do simulador.
- O DOM de iframes cross-origin não é inspecionado. Quando a resposta à interação não é verificável, ela permanece desconhecida (`interaction.responded: null`); desconhecido não comprova funcionamento e `unknown` nunca significa aprovado.

## Evidências e publicação

- Screenshots originais ficam locais e fora do Git (`monitoracao/out/evidences/`). Cópias para `dashboard/public/` entram no repositório apenas revisadas, via pull request. Na esteira, as cópias de uma execução live autorizada vão direto para o artifact de curta duração do Pages, sem passar pelo repositório.
- Antes de publicar localmente, revise o diff e confirme que nenhum arquivo contém dados pessoais, credenciais, conteúdo privado ou informação que não deva ser pública.
- Nunca publique screenshots, traces, vídeos, dados pessoais ou segredos na branch `monitor-data` nem em artifacts de longa duração.

## Workflows e exposição pública

- O deploy demonstrativo (`pages-demo.yml`) só é acionado pela branch `develop` e publica conteúdo estático já versionado; ele não executa `monitor:live`.
- A publicação de dados reais (`synthetic-monitor.yml`) é dividida em gates de execução, persistência e deploy, todos atrás de variáveis de liberação explícitas; só habilitar após autorização.

## Relato de vulnerabilidade

- Não inclua detalhes exploráveis em uma issue pública. Relate vulnerabilidades ou pedidos de remoção de rota pelo Security Advisory privado do repositório, informando o caminho afetado e as evidências mínimas necessárias para reproduzir o problema.
