# Política de Segurança

Este documento descreve os limites de execução, o tratamento de evidências e as condições para usar o monitoramento do SimuWatch.

## Escopo e autorização

- O monitor observa páginas públicas de simuladores por meio do navegador. Ele não autentica, preenche formulários, envia transações nem grava diretamente em bancos ou APIs de negócio.
- Os limites técnicos do modo live são definidos por `monitoracao/config/allowlist.json`: origem HTTPS, hosts e caminhos. A presença de um host ou caminho nesse arquivo não é, sozinha, autorização para acessá-lo.
- Não execute `npm run monitor:live` nem teste domínios reais sem autorização escrita do responsável pelo serviço e confirmação do escopo. O runner também exige `SIMUWATCH_MONITOR_LIVE_ENABLED=true` e um `SIMUWATCH_MONITOR_BASE_URL` HTTPS compatível com a allowlist. A única exceção HTTP é loopback (`127.0.0.1`) com `SIMUWATCH_MONITOR_LOCAL_HTTP=true`, usada para rodar o mesmo conteúdo localmente; alvos remotos continuam exigindo HTTPS.
- Use `monitoracao/config/mock-allowlist.json` e o servidor em `127.0.0.1` para testes locais. Os mocks não autorizam tráfego de produção.

## Interação no navegador

- As ações de clique e teclado precisam estar declaradas por rota na allowlist. O runner limita a automação a essas ações e ao canvas que pode inspecionar na mesma origem.
- Uma interação pode alterar o estado temporário do jogo no navegador. Ela não deve autenticar usuários, submeter formulários ou acionar recursos fora do simulador.
- `requireIframe` assume `true` quando omitido. Se for `false` e não houver iframe, a verificação de presença do iframe fica como `unknown`; ela não é tratada como aprovação nem reprovação. Uma rota direta pode ser `up` somente se os demais requisitos declarados passarem.
- O DOM de um iframe cross-origin não é inspecionado. Quando a resposta visual à interação não puder ser verificada, ela permanece desconhecida (`interaction.responded: null`). Uma resposta desconhecida não comprova funcionamento.

## Evidências e publicação

- Screenshots originais são salvos localmente em `monitoracao/out/evidences/`, diretório ignorado pelo Git.
- A execução live chama a sincronização do painel e copia screenshots válidos para `dashboard/public/evidences/`, além de gravar `dashboard/public/data/live-report.json` com caminhos relativos às imagens. Os cenários mock sincronizam seus próprios dados e capturas demonstrativas.
- Os arquivos em `dashboard/public/` são assets estáticos versionáveis. Um build e deploy do painel pode torná-los acessíveis publicamente. Antes de adicionar ou publicar essas alterações, confira o diff e confirme que nenhuma imagem contém dados pessoais, credenciais, conteúdo privado ou informação que não deva ser pública.
- Não publique screenshots, traces, vídeos, dados pessoais ou segredos na branch de histórico `monitor-data` nem em artifacts de longa duração. O artifact do workflow de monitoramento contém o JSON normalizado sanitizado e tem retenção curta.

## Workflows e exposição pública

`pages-demo.yml` compila os relatórios e evidências já versionados no painel e tem um job de deploy ligado à branch `develop`; pushes só acionam o workflow quando alteram `dashboard/**` ou o próprio arquivo do workflow, e o dispatch precisa usar `develop`. Esse workflow não executa `monitor:live`, mas pode publicar o conteúdo estático incluído no build. Verifique as configurações do GitHub Pages e revise os assets antes de enviar alterações para a branch acionadora.

O workflow `synthetic-monitor.yml` usa gates separados para executar live, persistir o histórico e preparar o deploy com dados reais. O deploy desse fluxo requer as variáveis de liberação documentadas no próprio workflow e só deve ser habilitado após autorização. Não altere `ci-security.yml` como parte da configuração desses fluxos.

## Relato de vulnerabilidade

Não inclua detalhes exploráveis em uma issue pública. Comunique vulnerabilidades ou solicitações de remoção de rota em privado aos mantenedores do repositório, informando o caminho afetado e evidências mínimas necessárias para reproduzir o problema.
