# Changelog

Todas as mudanças notáveis do SimuWatch são registradas neste arquivo.
O formato segue o [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e
o versionamento segue o [Semantic Versioning](https://semver.org/lang/pt-BR/).

## 1.1.2 - 2026-12-30

### Corrigido

- **As evidências live passam a aparecer no painel publicado.** O README prometia a sincronização das capturas para `dashboard/public/evidences/`, mas a última milha do CI não existia: o `latest.json` publicado apontava para `monitoracao/out/evidences/...`, caminho inexistente no Pages, e a galeria mostrava "Captura não publicada nesta origem". Agora o workflow reescreve `evidence.screenshotPath` para `./public/evidences/live-<id>.png` antes da validação e da persistência, leva os PNGs num artifact de curta retenção até o `prepare-pages` e rejeita o deploy se algum caminho público citado no `latest.json` não existir no site. As cópias seguem apenas no artifact do Pages: sem commit no repositório e sem tocar na branch `monitor-data`. Validado de ponta a ponta pela execução live `52674911828` (30/12/2026), com as duas capturas servidas pelo Pages.
- O painel exibe aviso quando a captura não está disponível na origem, em vez de uma imagem quebrada (#8).
- O artefato do `pages-demo` passa a incluir a cópia da `monitor-data` (#7).
- O guia de evidências deixa a captura condicionada a estar publicada na origem (#28).

### Adicionado

- Esteira de segurança: análise estática com CodeQL (#26), análise dinâmica com ZAP/DAST (#25) e Jenkinsfile da pipeline DevSecOps (#14).
- Configuração do Dependabot (#15) e verificação de disponibilidade pós-deploy (#12).
- Documentação SDD com design e planos das fases 1 e 2 (#11, #35, #36), guia de design do painel (#10) e reorganização do README e da documentação (#27).
- Captura de prévia do painel regenerada com as imagens da primeira execução live publicada após o fix (#47, #48).

### Alterado

- A suíte completa de testes passa a rodar somente em pull requests e dispatches; no cron agendado, o monitoramento live é a checagem (#41).
- Documentação do canal de evidências: arquitetura, como-funciona, README, SECURITY e runbooks descrevem a publicação automática via artifact e a separação entre cópias revisadas no repositório e cópias de execução live no Pages (#45).
- Dependências atualizadas: `@playwright/test` 1.66.1 (#21, #34), `tsx` 4.23.16 (#24, #39) e `actions/download-artifact` v8.0.2 (#38).

### Notas da release

- Versões `dashboard` e `monitoracao` (+ locks) em `1.1.2`; badge do README atualizado.
- Schemas inalterados: `schemaVersion` continua `1.0.0`.
- Validação: typecheck + 43 testes unitários + 37 E2E verdes; execução live `52674911828` com publicação e deploy do Pages concluídos; gate de evidências aprovado no prepare-pages.

## 1.1.1 - 2026-12-15

### Alterado

- O logo `logo-simuwatch.svg` perde o traço verde da marca no extremo direito, deixando apenas o glifo e o wordmark. A alteração é cosmética: o painel usa `icon-simuwatch.svg` e nada de comportamento ou contrato muda com ela.

### Corrigido

- O painel passa a dar prioridade ao resultado publicado em `./monitor-data/` sobre o relatório live empacotado no build (`public/data/live-report.json`). Antes o empacotado era consultado primeiro e, quando existia, era usado sem checar o `latest.json` publicado — então o GitHub Pages mostrava o snapshot versionado no repositório (execução de ~95 h atrás, sinalizada como desatualizada) mesmo com a branch `monitor-data` sendo atualizada a cada execução agendada. Agora o publicado é a fonte viva e o empacotado só entra como fallback (página local e builds sem a branch); os testes E2E cobrem os dois mundos, inclusive o caso em que os dois coexistem no Pages.

## 1.1.0 - 2026-12-13

### Adicionado

- Exportação do relatório em PDF pelo painel: botão **Exportar PDF** na aba Simuladores abre uma vista de impressão dedicada (folha de relatório com proveniência, bloco de execução, resumo, tabela por simulador, verificações detalhadas, evidências e rodapé carimbado) e dispara a rotina de impressão do próprio navegador (`window.print()`), que gera o arquivo em A4 pela folha `@media print`. O título da página vira o nome padrão do arquivo salvo. Sem novas dependências, sem backend e sem alteração de contrato: os schemas permanecem em `schemaVersion` `1.0.0`, e uma amostra demonstrativa nunca imprime contrato nem execução real.
- Tour guiado com spotlight, em um único percurso de 13 passos iniciado pelo botão **Fazer tour** na vista Guia: um balão com contador `N / total`, título, texto, Anterior/Próximo/Fechar e recorte iluminado sobre o elemento real de cada passo. O percurso tem duas fases, primeiro as quatro vistas (navegação, origem dos dados, indicadores, triagem, inventário, runbooks e guia), depois os fluxos de importar arquivo e gerar a configuração, abrindo o modal real do gerador no passo do formulário e da pré-visualização, fechando-o ao voltar/concluir e preservando foco e navegação por teclado (Esc e Tab-trap). O tour troca de vista sozinho, bloqueia a rolagem enquanto está aberto e não faz nenhuma requisição: é derivação visual dos dados já renderizados.

### Alterado

- O topo do painel passa a ter um único botão de demonstração, **Cenários mock**: ele carrega os cenários de teste locais e some quando já se está neles. O botão **Amostra cenográfica** foi removido: a amostra deixou de ser um modo selecionável e permanece apenas como fallback quando não há resultado publicado; a volta a partir dos cenários mock ou de um arquivo importado é pelos botões **Execução real** e **Atualizar execução**, ou recarregando a página.

### Documentação

- Novo guia **Como Funciona** (`docs/como-funciona.md`): fluxo ponta a ponta (allowlist no código, runner, contrato, branch `monitor-data` e Pages), com o papel de cada lugar do repositório, a comparação local × automatizado, as fontes de dados do painel e as perguntas rápidas (inclusive de onde vêm as URLs monitoradas).
- Seção **Gerar a allowlist pelo painel** em `docs/como-executar.md`: campo a campo do gerador, passo a passo até a validação e o alerta de que gerar o arquivo não substitui a autorização.
- Captura de prévia do painel regenerada com a interface da 1.1.0 e badge de versão do README atualizada para 1.1.0.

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
