# Runbooks de Resposta a Incidentes

Este documento orienta a triagem de resultados do SimuWatch. O monitor fornece sinais de navegação e de renderização; ele não corrige o simulador nem comprova as regras internas do jogo.

## 1. Preserve o contexto da execução

Ao receber uma falha de CI ou um resultado <code>degraded</code>/<code>down</code>:

1. Registre o workflow, branch, SHA, <code>run.id</code>, tentativa e horários de início/fim.
2. Leia o resumo do job e identifique o modo: <code>mock</code> ou <code>live</code>.
3. Confirme a origem e as rotas da execução com a allowlist autorizada.
4. Não repita testes live nem interaja manualmente com produção sem autorização escrita vigente.
5. Não publique screenshots ou relatórios com dados sensíveis.

Uma falha em <code>pages-demo.yml</code> é uma falha de build/deploy estático e não, por si só, uma indisponibilidade dos simuladores.

## 2. Entenda o resultado do quality gate

O script <code>read-status.ts</code> marca a execução como falha se qualquer monitor tiver status diferente de <code>up</code>, inclusive <code>unknown</code>. O workflow live pode salvar/publicar o resultado válido antes de executar o job final de gate; um gate vermelho não significa que o relatório foi descartado.

<code>npm run demo:gate</code> executa novamente cinco cenários somente em <code>127.0.0.1</code>. Há cenários intencionalmente <code>degraded</code> e <code>down</code>, então o comando pode retornar código <code>1</code> por projeto. Isso demonstra o comportamento do gate; não é alerta de produção. O script não usa a allowlist live.

## 3. Diagnostique pelo status e pelos checks

| Status | Sinais típicos no JSON | Próxima verificação |
| --- | --- | --- |
| <code>down</code> | Erro de navegação, ausência de resposta HTTP ou HTTP fora de 200-399 | Confira a origem autorizada, o caminho, DNS/TLS e status da rota no período. Se necessário, compare com uma execução posterior autorizada. |
| <code>degraded</code> | HTTP respondeu, mas iframe/canvas obrigatório ausente ou oculto, canvas inválido, erro de console, interação sem resposta confirmada ou falha na captura esperada | Leia cada item de <code>checks</code>, depois <code>iframe</code>, <code>canvas</code> e <code>interaction</code>. Verifique se o requisito configurado continua correto e se a tela exige um início diferente. |
| <code>unknown</code> | <code>tested: false</code> ou resultado global sem dados suficientes para classificar a rota | Descubra se a execução foi bloqueada, se o iframe é cross-origin ou se o teste não chegou ao elemento. Preserve <code>unknown</code>; não o reclassifique como saudável sem nova evidência. |
| <code>up</code> | Requisitos configurados atendidos | O resultado confirma apenas os sinais observados nesta execução, não o funcionamento de todas as regras do jogo. |

Um check individual <code>unknown</code> não é necessariamente o status geral do monitor. Com <code>requireIframe: false</code>, a ausência do iframe é não aplicável e aparece como check <code>unknown</code>, sem impedir que os outros sinais classifiquem a rota. Uma rota direta ainda pode falhar por canvas obrigatório ausente/invisível, erros de console, HTTP, interação ou captura. Para iframes cross-origin, o monitor não pode inspecionar o DOM interno. Se uma interação foi configurada e <code>interaction.responded: null</code>, o check de interação é desconhecido e o status do monitor fica <code>degraded</code> porque a resposta exigida não foi confirmada.

## 4. Leia e valide o JSON local

O runner local grava <code>monitoracao/out/live-report.json</code>. Em PowerShell:

    cd monitoracao
    npx tsx scripts/validate-result.ts out/live-report.json
    npx tsx scripts/read-status.ts out/live-report.json

Para resumir checks e caminhos de screenshot:

    $report = Get-Content .outlive-report.json -Raw | ConvertFrom-Json
    $report.monitors | ForEach-Object {
      [PSCustomObject]@{
        Id = $_.id
        Simulador = $_.name
        Status = $_.status
        HTTP = $_.httpStatus
        ChecksFalhos = (($_.checks | Where-Object status -eq "fail" | ForEach-Object { "$($_.id): $($_.detail)" }) -join "; ")
        Interacao = ($_.interaction | ConvertTo-Json -Compress)
        Screenshot = $_.evidence.screenshotPath
      }
    } | Format-List

Use <code>checks[].detail</code> para encontrar a observação que produziu a classificação. Verifique se <code>httpStatus</code> e <code>route</code> correspondem ao alvo previsto. O schema valida a forma do JSON; ele não garante que a rota configurada seja a rota correta.

## 5. Inspecione as evidências

O screenshot local costuma estar em <code>monitoracao/out/evidences/&lt;id&gt;-&lt;timestamp&gt;.png</code>, referenciado por <code>evidence.screenshotPath</code>. Abra a imagem e confira host visual, tela carregada, estado do canvas e eventual sobreposição de erro. Compare com o horário registrado no mesmo monitor.

Na sincronização para o painel, o workflow reescreve <code>evidence.screenshotPath</code> para <code>./public/evidences/...</code> antes de publicar o resultado e leva os PNGs para <code>dashboard/public/evidences/</code> com nomes <code>live-&lt;id&gt;.png</code>; localmente, <code>run-monitor.ts --mode live</code> faz a mesma cópia. As cópias sincronizadas viajam num artifact separado até o site do Pages e não são commitadas no repositório. O arquivo estático pode representar uma execução anterior; compare <code>generatedAt</code> e <code>finishedAt</code> antes de atribuir o screenshot à falha atual.

O artifact do job de monitoramento no GitHub Actions contém somente o JSON normalizado sanitizado, com retenção curta; um segundo artifact carrega apenas as cópias públicas dos PNGs desta execução, também com retenção curta. Nenhum deles inclui traces ou vídeos. Se não houver uma cópia local ou uma evidência aprovada no painel, registre que a imagem não está disponível; não a infira pelo status.

## 6. Reproduza sem atingir produção

Para conferir a instrumentação e os cenários conhecidos:

    cd monitoracao
    npm ci
    npx playwright install chromium
    npm run demo:scenarios
    npm run demo:gate

Os cenários usam servidor local e geram relatório e imagens de demonstração. O <code>demo:gate</code> deve reprovar os estados não saudáveis da fixture. Se isso não ocorrer, investigue a implementação do status/gate e os testes locais antes de avaliar qualquer problema externo.

Para a esteira, consulte o resumo do workflow <code>synthetic-monitor.yml</code>, os artifacts (JSON normalizado e evidências públicas) e os resultados dos jobs de <code>preflight</code>, <code>test</code>, <code>monitor</code>, <code>publish</code>, <code>prepare-pages</code>, <code>deploy</code> e <code>gate</code>. O job <code>test</code> é baseado em mocks; o live tem liberação separada por variável e allowlist. Mantenha <code>unknown</code> como não testado.

O monitoramento live roda **agendado a cada 6 horas** (gatilho <code>schedule</code>) sob a autorização permanente registrada nas variáveis de liberação do repositório (<code>SIMUWATCH_MONITOR_LIVE_ENABLED</code>, <code>SIMUWATCH_MONITOR_BASE_URL</code>, <code>SIMUWATCH_MONITOR_PUBLISH_ENABLED</code>, <code>SIMUWATCH_MONITOR_DEPLOY_PAGES</code> e <code>SIMUWATCH_MONITOR_PAGES_PUBLIC_APPROVED</code>); as execuções agendadas não precisam de pedido novo de autorização. Uma execução **manual** (<code>workflow_dispatch</code>) ou local em modo live continua exigindo autorização escrita vigente. Para remover o monitoramento automático, remova ou defina <code>SIMUWATCH_MONITOR_LIVE_ENABLED</code> como falsa; a pré-checagem volta a pular o modo live sem tocar na allowlist.
