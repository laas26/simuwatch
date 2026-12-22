# PRD da Fase 2

### Sobre o documento

Este PRD define os requisitos da segunda fase do SimuWatch, correspondente à seção [Evoluções futuras](arquitetura.md#evoluções-futuras). A fase 1 está entregue e documentada (desde a `v1.1.0`); este documento serve de base para construir a fase 2 sem reabrir decisões já tomadas.

**Status:** implementado na branch `feat/fase-2`, pendente de merge. Rastreabilidade requisito a requisito no [plano de implementação](sdd/plans/2026-12-15-simuwatch-fase2.md) e decisões de design na [spec](sdd/specs/2026-12-15-simuwatch-design.md). Pendências abertas (RN-3, RN-6 e RF-12) estão registradas na seção *Projeção* do plano.

## Contexto

A fase 1 monitora os simuladores e publica o resultado, mas o fluxo é reativo: alguém precisa executar o fluxo ou abrir o painel para perceber uma falha. Também não existe tendência de disponibilidade ao longo do tempo, e quem deseja monitorar uma nova aplicação precisa montar a configuração manualmente.

## Objetivos

- Detectar e comunicar falhas críticas sem depender de alguém abrir o painel.
- Mostrar disponibilidade e tempo de resposta ao longo das semanas.
- Permitir que o dono de uma aplicação gere a própria configuração de teste com segurança.

## Não-objetivos

- Não vira SaaS: continua sem backend, banco de dados e autenticação de usuários.
- Não monitora domínios de terceiros: a propriedade precisa ser comprovada antes de qualquer execução.
- Não substitui monitoramento de infraestrutura (rede, servidor, banco do simulador): o escopo continua sendo a página observável.
- Não altera os contratos existentes (`schemaVersion` `1.0.0`) de forma incompatível.

## Persona

- **Responsável técnico pelo simulador** (dono da aplicação): quer saber cedo quando a página quebra e configurar testes sem depender de terceiros.
- **Apresentador ou docente**: usa o painel na demonstração e precisa de tendências para provar estabilidade.

## Requisitos funcionais

### Alertas proativos

- RF-1: a execução live comunica falhas (`down` e `degraded`) para endpoints de webhook configurados pelo usuário (Slack, Discord e e-mail).
- RF-2: a mensagem identifica rota, status, horário, execução correspondente e link para a evidência.
- RF-3: alertas repetidos do mesmo incidente são deduplicados até que haja nova mudança de status.
- RF-4: o disparo acontece apenas em execuções live autorizadas; cenários mock continuam silenciosos.

### Histórico temporal com SLA

- RF-5: o painel exibe gráfico semanal de disponibilidade (percentual de `up`) por rota.
- RF-6: o painel exibe o tempo de resposta ao longo das semanas por rota.
- RF-7: os gráficos são calculados a partir do histórico JSON já versionado, sem banco de dados.
- RF-8: execuções sem dados permanecem `unknown` e não contam como sucesso no cálculo do SLA.

### Onboarding assistido

- RF-9: um assistente guiado monta a entrada da allowlist para uma nova aplicação.
- RF-10: antes de qualquer monitoramento, o assistente exige prova de propriedade do domínio por registro DNS TXT ou arquivo de verificação servido no domínio.
- RF-11: a prova é validada localmente pelo runner; sem prova aprovada, nenhuma configuração live é gerada.
- RF-12: o assistente não coleta dados além dos necessários para provar a propriedade e gerar a configuração.

## Requisitos não funcionais

- RN-1: segredos de webhook ficam fora do Git, em variáveis de ambiente ou cofre, como as variáveis de liberação atuais.
- RN-2: o painel continua estático; nenhum dos três itens exige backend.
- RN-3: alertas não podem gerar efeito cascata, com limite de taxa por execução.
- RN-4: o cálculo do SLA é reproduzível: mesmos JSONs de entrada produzem o mesmo gráfico.
- RN-5: a validação de domínio usa apenas canais públicos de comprovação (DNS ou arquivo), sem credenciais do dono.
- RN-6: toda saída estruturada (mensagem de alerta, gráfico, configuração gerada) segue os contratos versionados quando houver payload.

## Métricas de sucesso

- Tempo entre a falha e o recebimento do alerta: minutos (hoje depende de alguém abrir o painel).
- 100% das rotas live com gráfico semanal de SLA no painel.
- Configuração de uma nova aplicação pelo assistente em menos de 10 minutos, incluindo a prova de domínio.

## Marcos

1. **M1 - Alertas:** configuração de endpoints, disparo ao vivo e deduplicação.
2. **M2 - Histórico:** cálculo de SLA e tempo de resposta, com gráficos no painel.
3. **M3 - Onboarding:** assistente com validação de propriedade de domínio.

## Riscos e dependências

- E-mail exige provedor de envio configurado (custo e limite); Slack e Discord usam webhooks nativos.
- Webhooks publicamente expostos podem ser abusados: deduplicação e limite de taxa são obrigatórios (RN-3).
- A prova de domínio exige que o dono tenha acesso ao DNS ou ao servidor do domínio.
- O agendamento atual executa apenas mocks; alertas dependem de execuções live autorizadas.
