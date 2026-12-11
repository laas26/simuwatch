# Como Adicionar um Simulador

Este guia descreve como ampliar, de forma gradual, a configuração live do SimuWatch. Cada rota precisa ter host e caminho confirmados e autorização escrita do responsável. Não transforme uma listagem pública em autorização para executar testes.

## 1. Confirme a rota e o escopo

Antes de editar a configuração, confirme:

1. O nome público do simulador e a URL final que deve ser monitorada.
2. O host que realmente entrega a página do jogo. O domínio de catálogo pode redirecionar para outro host ou carregar um iframe.
3. O caminho exato, incluindo barras finais, sem query string nem fragmento.
4. Se a página usa iframe, canvas ou ambos; se precisa de botão inicial; e quais comandos são seguros.
5. A autorização para fazer as requisições e enviar os cliques/teclas configurados.

Para chegar a 30 simuladores, cadastre e valide um conjunto pequeno por vez. Cada jogo precisa de uma rota independente; não use curingas de host, caminhos presumidos ou uma lista em massa sem conferir cada destino.

## 2. Cadastre hosts e rotas

Edite <code>monitoracao/config/allowlist.json</code>. O objeto contém <code>schemaVersion</code>, <code>hosts</code> e <code>routes</code>. Hosts são nomes DNS normalizados, sem protocolo, caminho ou barra final. O campo <code>host</code> de uma rota é opcional: se omitido, a origem de <code>SIMUWATCH_MONITOR_BASE_URL</code> é usada. Se a rota usar outro host autorizado, informe-o em <code>host</code> e também em <code>hosts</code>.

Exemplo estrutural com domínio reservado para documentação; substitua-o apenas por uma origem aprovada:

    {
      "schemaVersion": 1,
      "hosts": ["simuladores.example.com"],
      "routes": [
        {
          "id": "novo-simulador",
          "name": "Nome oficial do simulador",
          "host": "simuladores.example.com",
          "path": "/rota-confirmada/",
          "readyDelayMs": 1500,
          "requireIframe": true,
          "requireCanvas": true,
          "actions": [
            { "type": "key", "value": "ArrowUp" },
            { "type": "key", "value": "ArrowRight" }
          ]
        }
      ],
      "notes": "Escopo autorizado e observações operacionais."
    }

## 3. Campos da rota

| Campo | Regra e uso |
| --- | --- |
| <code>id</code> | Identificador único em minúsculas, usando letras, números e hífens. O painel e os nomes dos PNGs usam esse identificador. |
| <code>name</code> | Nome legível e não vazio. Prefira o título público usado para reconhecer o jogo. |
| <code>host</code> | Opcional por rota. Se necessário, deve estar normalizado e também listado em <code>hosts</code>. Use o host final do simulador, não automaticamente o host do catálogo. |
| <code>path</code> | Obrigatório, começa com <code>/</code>, sem query, fragmento, barra invertida ou segmento <code>.</code>/<code>..</code>. Cada caminho deve ser único na allowlist. |
| <code>readyDelayMs</code> | Opcional, inteiro de 0 a 20000. Espera adicional depois do carregamento para o jogo estabilizar; comece com o menor atraso que funcione. |
| <code>requireIframe</code> | Opcional, padrão <code>true</code>. Use <code>false</code> quando a página autorizada for direta e não tiver iframe. A falta do iframe passa a ser não aplicável (<code>unknown</code>), não aprovação. |
| <code>requireCanvas</code> | Opcional, padrão <code>false</code>. Use <code>true</code> se a rota precisar exibir canvas inspecionável, visível e com dimensões plausíveis. |
| <code>actions</code> | Opcional, no máximo 100 ações por rota. Só inclua cliques e teclas previamente autorizados; o runner compara os pixels do canvas quando isso pode ser feito. |
| <code>startButtonSelector</code> / <code>startButtonText</code> | Opcionais. Use no máximo um deles quando for necessário iniciar a tela antes das ações. |

As ações aceitas são teclas de seta, <code>Space</code>, <code>Escape</code> e teclas alfanuméricas curtas; ou <code>{ "type": "click", "x": 100, "y": 80 }</code>, com coordenadas opcionais entre 0 e 10000. Coordenadas são relativas ao canvas; quando omitidas, o clique usa o centro dele. O coletor primeiro foca o canvas, captura a imagem inicial e aguarda brevemente entre os comandos. Um botão inicial só é clicado se estiver visível e não fizer parte de um formulário.

A allowlist valida IDs duplicados, caminhos, hosts, tipos, limites numéricos e formato das ações. O schema também rejeita campos não declarados. Mantenha os nomes compatíveis com o contrato em <code>schemas/allowlist.schema.json</code>.

## 4. Valide a configuração sem navegar

Instale as dependências e defina a origem HTTPS autorizada. A origem deve estar cadastrada em <code>hosts</code>; não inclua caminho de simulador, query, fragmento, credenciais ou porta não padrão.

PowerShell:

    cd monitoracao
    npm ci
    npx playwright install chromium
    $env:SIMUWATCH_MONITOR_BASE_URL = "https://simuladores.example.com/"
    npx tsx scripts/validate-config.ts --mode live

Linux ou macOS:

    cd monitoracao
    npm ci
    npx playwright install chromium
    export SIMUWATCH_MONITOR_BASE_URL="https://simuladores.example.com/"
    npx tsx scripts/validate-config.ts --mode live

Esse comando valida os arquivos e a origem configurada; ele não visita as rotas.

## 5. Execute somente após autorização

Depois da validação e da aprovação escrita do responsável, ative explicitamente o modo live:

PowerShell:

    $env:SIMUWATCH_MONITOR_LIVE_ENABLED = "true"
    npm run monitor:live

Linux ou macOS:

    SIMUWATCH_MONITOR_LIVE_ENABLED=true npm run monitor:live

O runner executa todas as rotas da allowlist, grava <code>monitoracao/out/live-report.json</code> e screenshots em <code>monitoracao/out/evidences/</code>. Em seguida, sincroniza automaticamente o relatório para <code>dashboard/public/data/live-report.json</code> e os PNGs para <code>dashboard/public/evidences/</code>. As referências são reescritas para caminhos relativos que funcionam no painel estático. Revise <code>git status</code> e o diff: esses assets podem ser publicados por um build/deploy do Pages.

Uma rota cujo HTTP falhe fica <code>down</code>. Uma rota que responda mas não cumpra um requisito configurado fica <code>degraded</code>. <code>unknown</code> significa que algo não pôde ser verificado; não o trate como aprovação. Para cenários sem autorização live, use <code>npm run demo:scenarios</code> em <code>127.0.0.1</code>.
