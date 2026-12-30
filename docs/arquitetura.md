# Arquitetura

## Propósito e limites

O SimuWatch monitora simuladores como um visitante anônimo os observaria no navegador. A coleta é de caixa-preta: verifica sinais da página pública sem depender do código-fonte do simulador. O coletor não confirma regras internas nem a correção pedagógica do jogo.

A arquitetura é desacoplada por contrato (*Contract-First*). A allowlist, os resultados e o índice do histórico têm schemas versionados. Runner, scripts e painel compartilham esses contratos em vez de depender de uma estrutura interna de banco de dados.

## Fluxo de dados

```mermaid
flowchart LR
    A[Allowlist validada] --> B[Runner Playwright]
    B --> C[Checks HTTP, iframe, canvas e console]
    B --> D[Interações declaradas e screenshots PNG]
    C --> E[Normalização e validação Ajv]
    D --> E
    E --> F[JSON normalizado versão 1.0.0]
    F --> G[Painel estático]
    F --> H[Quality gate]
    D --> I[monitoracao/out/evidences]
    I --> J[dashboard/public/evidences]
    F --> J
```

1. A allowlist restringe hosts e rotas antes de qualquer navegação live.
2. O runner Playwright navega até cada rota e coleta resposta HTTP, estado observável de iframe/canvas, erros de console e, quando configurada, a resposta visual a interações autorizadas.
3. O normalizador constrói o contrato JSON. A validação Ajv é aplicada ao resultado no runner e novamente pelos scripts de validação e pela esteira.
4. Os screenshots são evidências PNG locais. No modo live, o runner também chama a sincronização do painel: copia imagens válidas para <code>dashboard/public/evidences/</code>, escreve <code>dashboard/public/data/live-report.json</code> e troca as referências para caminhos relativos <code>./public/evidences/...</code>.
5. O painel estático carrega o relatório live empacotado, mantém a troca para cenários demonstrativos e a importação de JSON. O quality gate consome os status do resultado e falha quando algum monitor não está <code>up</code>.

A sincronização de <code>monitor:live</code> modifica arquivos em <code>dashboard/public/</code>. Em execuções locais, eles só entram no build estático e ficam públicos se forem versionados e publicados; revise o diff antes de qualquer envio. Na esteira, o workflow não versiona esses arquivos: o job <code>monitor</code> leva as cópias <code>live-&lt;id&gt;.png</code> num artifact de curta retenção até o <code>prepare-pages</code>, que as empacota no site por cima das cópias versionadas e rejeita o deploy se algum caminho público citado no <code>latest.json</code> não existir.

## Componentes e contratos

| Componente | Responsabilidade |
| --- | --- |
| <code>monitoracao/config/allowlist.json</code> | Escopo técnico das rotas live |
| <code>monitoracao/config/mock-allowlist.json</code> | Rotas exclusivas do servidor local |
| <code>monitoracao/lib/checks.ts</code> | Navegação, inspeção de iframe/canvas, interação e captura PNG |
| <code>monitoracao/lib/normalize.ts</code> | Resultado normalizado, resumo e histórico |
| <code>monitoracao/lib/schema.ts</code> | Validação Ajv dos resultados e do índice |
| <code>schemas/allowlist.schema.json</code> | Contrato da configuração de rotas |
| <code>schemas/monitor-results.schema.json</code> | Contrato versionado do resultado |
| <code>schemas/monitor-index.schema.json</code> | Contrato do índice de histórico |
| <code>dashboard/src/monitor-adapter.ts</code> | Validação e adaptação antes de renderizar |
| <code>dashboard/scripts/copy-assets.ts</code> | Cópia dos assets e verificação dos caminhos de evidência no build |

O resultado normalizado tem <code>schemaVersion</code> <code>1.0.0</code>. Ele é diferente do relatório bruto de testes Playwright. Os campos de evidência e interação podem faltar em fixtures antigos; quando presentes, <code>evidence.screenshotPath</code> aponta para um PNG e <code>interaction</code> registra se a ação foi executada, se houve resposta visual e, opcionalmente, quantas ações foram enviadas.

## Classificação de status

| Status | Significado |
| --- | --- |
| <code>up</code> | A navegação recebeu HTTP entre 200 e 399 e os requisitos configurados foram satisfeitos, sem erro de console; quando uma interação está configurada, a resposta visual é confirmada; e a captura esperada foi concluída. |
| <code>degraded</code> | A rota respondeu, mas um requisito falhou: por exemplo, iframe obrigatório ausente/invisível, canvas obrigatório ausente/inacessível/invisível, erro de console, interação configurada sem resposta confirmada ou screenshot esperado não capturado. |
| <code>down</code> | A navegação falhou, não houve resposta HTTP válida ou o status HTTP ficou fora do intervalo aceito. |
| <code>unknown</code> | O monitor não foi executado ou não produziu dados suficientes para classificar a rota. Não significa aprovação. |

No resumo geral, todos os monitores precisam estar <code>up</code> para o resultado ser <code>up</code>. Uma mistura de falhas e estados saudáveis/degradados resulta em <code>degraded</code>. Monitores não testados permanecem <code>unknown</code>; o quality gate também reprova <code>unknown</code>. Um check individual <code>unknown</code> não torna automaticamente o status geral <code>unknown</code>: por exemplo, a ausência de iframe com <code>requireIframe: false</code> é não aplicável. Se uma interação configurada não puder ser verificada, <code>interaction.responded: null</code> faz o monitor ficar <code>degraded</code>, nunca <code>up</code>.

## Regra de requireIframe

<code>requireIframe</code> é opcional e assume <code>true</code> quando omitido, preservando o comportamento dos cenários legados. Com <code>true</code>, a ausência de iframe degrada o monitor.

Com <code>requireIframe: false</code>, a ausência de iframe produz checks de iframe <code>unknown</code> (não aplicável), em vez de falha. Isso permite monitorar páginas diretas com canvas. A rota ainda precisa cumprir os outros requisitos definidos, como <code>requireCanvas</code>, visibilidade e dimensões plausíveis do canvas, HTTP aceito, console sem erros e evidência capturada quando solicitada.

Um iframe cross-origin pode ser detectado como elemento da página, mas seu DOM interno não pode ser inspecionado pelo monitor. Nessa condição, a captura da página externa pode continuar, porém a presença ou a resposta interna do canvas fica desconhecida. O sistema não deve inferir que o jogo respondeu.

## Decisões arquiteturais

- **JSON versionado antes de banco de dados:** os resultados são portáveis, revisáveis em diff e fáceis de validar. Quando a persistência é habilitada, o histórico é imutável em <code>history/AAAA/MM/DD/&lt;run-id&gt;-&lt;tentativa&gt;.json</code>; <code>latest.json</code> e <code>index.json</code> são derivados. O projeto não precisa de banco para apresentar o protótipo ou investigar execuções.
- **Painel estático:** HTML, CSS, TypeScript compilado, JSON e PNGs são suficientes para a apresentação. Não há backend nem credenciais no navegador; caminhos relativos permitem servir o painel sob subcaminhos como <code>/simuwatch/</code>.
- **Sem Docker:** o produto é HTML, CSS, TypeScript compilado, JSON e PNGs, sem estado nem serviço para containerizar; um container só acrescentaria uma etapa de build sem ganho operacional.
- **GitHub Pages:** hospedagem estática gratuita e na mesma origem dos simuladores, sob o subcaminho <code>/simuwatch/</code>, sem backend para manter.
- **Caixa-preta:** o Playwright mede sinais disponíveis a um visitante público. A mudança de pixels após uma ação confirma resposta visual observada, não a regra ou o resultado correto do jogo.
- **Playwright:** a mesma ferramenta navega como um visitante, inspeciona <code>iframe</code>, <code>canvas</code> e console e também executa os testes E2E do projeto, evitando uma segunda dependência de automação.
- **Isolamento de mocks:** cenários mock são atendidos por um servidor local em <code>127.0.0.1</code>, sem usar produção.
- **Gates separados:** <code>pages-demo.yml</code> compila assets versionados e contém um job de deploy para <code>develop</code>. <code>synthetic-monitor.yml</code> separa execução, persistência e publicação de dados reais atrás de variáveis explícitas. A configuração da esteira não substitui autorização escrita para acessar ou publicar conteúdo.
- **Dados de monitoramento em branch própria:** o histórico publicado vive em <code>monitor-data</code>, separado do código, criado automaticamente na primeira persistência (<code>persist-history.ts</code>) e reconstruído do zero se alguém apagá-lo. A cada execução o script aplica retenção (90 dias e no máximo 500 execuções por padrão, ajustável por <code>SIMUWATCH_MONITOR_HISTORY_RETENTION_DAYS</code> e <code>SIMUWATCH_MONITOR_HISTORY_MAX_RUNS</code>), então a branch chega a um estado de equilíbrio em vez de crescer sem limite. Só o JSON normalizado e sanitizado vai para a branch: nunca screenshots, traces ou vídeos.

## Limitações

- Sem alertas: nada é enviado quando um check reprova; alguém precisa executar o fluxo ou abrir o painel para perceber a falha.
- Sem backend, banco ou autenticação: o estado vive em arquivos JSON versionados; não há API para consumir os resultados.
- Sem medição de performance nem regressão visual: os checks verificam disponibilidade e resposta, não tempo de resposta nem comparação de imagens entre execuções.
- Relatórios e evidências no painel são de execuções passadas e não representam o estado atual dos simuladores.

## Evoluções futuras

> **Status (branch `feat/fase-2`):** os três itens abaixo estão implementados nessa branch e aguardam merge — ver [PRD da Fase 2](prd-fase-2.md) e o [plano de implementação](sdd/plans/2026-12-15-simuwatch-fase2.md). Enquanto a branch não for fusionada, esta seção continua valendo para a `main`.

Se o projeto for continuado em uma próxima fase, os três próximos passos seriam:

- **Alertas proativos:** notificação em tempo real por webhooks para Slack, Discord e e-mail sempre que uma aplicação crítica falhar.
- **Histórico temporal:** gráficos de disponibilidade (SLA) e tempo de resposta ao longo das semanas.
- **Onboarding assistido:** assistente guiado com validação de propriedade de domínio (registro DNS ou arquivo de verificação) para que o dono da aplicação gere seus próprios testes com segurança.
