# Design do painel SimuWatch

Este documento descreve **como o painel é e por que é assim**: os fundamentos visuais, o layout, os padrões de componente e as regras de acessibilidade e impressão. Os valores aqui são os reais usados no código; a fonte da verdade dos tokens é [`dashboard/src/styles.css`](../dashboard/src/styles.css) e do comportamento é [`dashboard/src/main.ts`](../dashboard/src/main.ts).

Para o fluxo de dados e as decisões técnicas, veja [Arquitetura](arquitetura.md) e [Como Funciona](como-funciona.md). Para requisitos, veja o [PRD da Fase 2](prd-fase-2.md).

## 1. Princípios de design

1. **Transparência da origem do dado.** Toda tela diz de onde os dados vêm: o banner no topo identifica a fonte (execução real, mock, importado ou amostra), com contagens, data e horário da última execução. Dado antigo é sinalizado em âmbar, nunca apresentado como atual.
2. **Sem servidor, sem segredo.** O painel é estático: toda a apresentação cabe no navegador, sem requisição de estado e sem armazenamento persistente. O que não é salvo (arquivo importado) é declarado como "somente nesta sessão".
3. **`unknown` é visível.** O que não foi testado aparece como "Não testado" em tom neutro. Nenhum estado vazio ou ausente é escondido, e cor nunca é o único signo de um status.
4. **Leitura em qualquer tela.** O layout se adapta de 360px a ultrawide, sem rolagem horizontal, e respeita `prefers-reduced-motion`.

## 2. Fundamentos visuais (design tokens)

### 2.1 Cores

Declaradas em `:root` em `styles.css`:

| Token | Hex | Uso |
| --- | --- | --- |
| `--ink` | `#17251f` | Texto principal |
| `--ink-soft` | `#50615a` | Texto secundário |
| `--ink-muted` | `#7b8982` | Texto de apoio e legendas |
| `--forest` | `#143d34` | Marca, botão primário |
| `--forest-deep` | `#102f29` | Fundo da sidebar |
| `--forest-soft` | `#245b4e` | Verde de apoio |
| `--mint` | `#8ad7b7` | Destaques sobre fundo escuro (sidebar ativa, pontos) |
| `--mint-pale` | `#e8f5ef` | Fundos claros de destaque |
| `--canvas` | `#f6f8f5` | Fundo da página |
| `--paper` | `#ffffff` | Fundo de cards e painéis |
| `--line` | `#e3eae5` | Bordas de card |
| `--line-dark` | `#d1ddd6` | Bordas mais presentes |
| `--amber` / `--amber-bg` | `#b4781f` / `#fff3dd` | Estado degradado, dados desatualizados |
| `--red` / `--red-bg` | `#b84b43` / `#fff0ed` | Estado fora do ar, erros |
| `--green` / `--green-bg` | `#2e795e` / `#e8f6ef` | Estado no ar, confirmações |
| `--shadow` | `0 12px 36px rgba(26, 55, 44, 0.06)` | Sombra dos cards |

### 2.2 Tipografia

| Papel | Fonte | Escala |
| --- | --- | --- |
| Corpo | `--sans` (Manrope, Inter, system-ui) | `14px` base |
| Título de página (`h1`) | `--sans`, peso 800, `letter-spacing: -.065em` | `clamp(27px, 3vw, 35px)` |
| Título de destaque (herói) | `--sans`, peso 750 | `clamp(28px, 3.3vw, 40px)` |
| Título de card (`h3`) | `--sans`, peso 800 | `15px` a `18px` |
| Rótulos e códigos | `--mono` (DM Mono) | `8px` a `10px`, maiúsculas com `letter-spacing: .08em` a `.17em` |
| Números de indicador | `--sans`, peso 800, `letter-spacing: -.07em` | `27px` |

O `eyebrow` (rótulo de seção em maiúsculas mono) é o padrão de hierarquia: `9px`, `letter-spacing: .16em`, cor `#718279`.

### 2.3 Formas e espaçamento

- **Raios:** `4px` (chips e micro-elementos), `6px` a `9px` (campos, cards e painéis), `10px` a `12px` (herói, modal, folha de impressão).
- **Bordas:** `1px solid var(--line)` é o padrão de card; painéis em fundo verde usam bordas claras translúcidas.
- **Sombra:** cards usam sombra quase imperceptível (`0 2px 8px rgba(32,56,44,.025)`); modais e folhas usam sombra forte (`0 30px 80px rgba(8,30,24,.38)`).
- **Grade:** espaçamentos entre cards de `13px` a `18px`; padding interno de painel de `21px` a `26px`.

### 2.4 Ícones

Sem biblioteca de ícones: símbolos são desenhados com CSS puro (`.nav-symbol`, `.frame-indicator`) ou caracteres Unicode (`＋`, `↗`, `×`, `→`), sempre com `aria-hidden="true"` quando decorativos. Nenhuma dependência externa, nenhuma requisição de rede.

## 3. Layout

```
app-shell (flex)
├── sidebar (252px, sticky, --forest-deep)
│   ├── marca + tagline
│   ├── navegação (Visão geral, Simuladores, Runbooks, Guia)
│   ├── bloco "Escopo" (somente leitura, sem token)
│   └── rodapé "Quality gate"
└── main-shell
    ├── topbar (65px: breadcrumbs, pilha "Sem credenciais", data)
    ├── page-wrap (max 1440px, padding 31px 44px 46px)
    │   ├── heading + ações (linha de botões)
    │   ├── banner de origem
    │   └── conteúdo da vista
    └── page-footer
```

Regras:

- A **sidebar** tem textura de grade sutil (`::before` com `linear-gradient` e `mask-image`) e vira cabeçalho superior com navegação horizontal abaixo de `900px`.
- O conteúdo usa `width: min(100%, 1440px)` centralizado; em ultrawide (`≥1440px`) sobe para `1680px` e em `≥1900px` para `1800px` com padding maior.
- `body { overflow-x: clip }`: nenhuma resolução pode gerar rolagem horizontal da página.

### 3.1 Breakpoints

| Faixa | Comportamento |
| --- | --- |
| `≥ 1900px` | Ultrawide com respiro e escala tipográfica ampliada (ver 3.2) |
| `1440px` a `1899px` | Desktop largo, coluna de conteúdo até `1680px` |
| `901px` a `1439px` | Desktop padrão, sidebar fixa de `252px` (reduz para `220px` abaixo de `1180px`) |
| `681px` a `900px` | Tablet: sidebar no topo, navegação horizontal, 2 cards por linha |
| `401px` a `680px` | Celular: navegação compacta, tabelas viram lista empilhada, ações quebram em linha |
| `≤ 400px` | Celular estreito: filtros em 1 coluna, status em `7px` |

### 3.2 Escala em ultrawide (`≥1800px`)

Microtextos (7 a 9px) sobem para `clamp(11px, calc(4.5px + .36vw), 14px)`, textos de apoio para `clamp(13px, calc(6.6px + .36vw), 16px)` e títulos para faixas próprias (`h1` até `54px`). A tagline da marca tem escala própria para caber na sidebar fixa de `252px`, quebrando linha em vez de cortar.

## 4. Padrões de componente

### 4.1 Linha de ações (`heading-actions`)

Ordem fixa e regra de visibilidade por fonte de dados (`actionButtons()` em `main.ts`):

| Botão | Quando aparece |
| --- | --- |
| **Importar arquivo** (primário, com legenda de formatos) | Sempre |
| **Cenários mock** | Quando não se está nos cenários mock |
| **Execução real** | Quando há resultado publicado e não se está nele |
| **Atualizar execução** | Somente visualizando a execução real |
| **Exportar PDF** | Somente na aba Simuladores |
| **Gerar configuração** | Sempre, no fim da linha |
| **Fazer tour** | Somente na vista Guia |

A amostra cenográfica **não** é um botão: sem dado publicado ela entra automaticamente como fallback, identificada pelo banner.

### 4.2 Banner de origem (`source-banner`)

Faixa de `69px` de altura mínima com ícone circular, título em mono maiúsculo, duas linhas de resumo (execução, modo, run/commit, contagens) e rótulo lateral. Estados:

| Classe | Cor | Quando |
| --- | --- | --- |
| `source-monitor` | Verde (`#edf8f1`) | Execução real ou resultado automático atual |
| `source-stale` | Âmbar (`#fff8e9`) | Execução com mais de **12 h**: ganha alerta com a idade em horas e o rótulo "VERIFICAR ATUALIZAÇÃO" |
| `source-demo` | Creme (`#fff9eb`) | Amostra cenográfica (fallback) |
| `source-imported` | Verde pálido (`#eef8f1`) | Relatório importado na sessão |
| `is-drop-target` | Contorno tracejado | Arquivo arrastado sobre a área |

A verificação automática roda **a cada 5 minutos**, apenas com a aba visível (`document.hidden`), na vista automática e com dados prontos. Falha transitoria preserva o último resultado bom.

### 4.3 Status e criticidade

Pílula de status (`status-pill`): borda, fundo e texto no tom do estado, com ponto de `5px` (`status-mark`). Mapeamento (`STATUS` em `main.ts`):

| Estado | Tom | Estilo |
| --- | --- | --- |
| `up` / `passed` | `success` | Verde `#337856` sobre `#eff9f2` |
| `degraded` / `unstable` | `warning` | Âmbar `#9c731f` sobre `#fff8e9` |
| `down` / `failed` | `danger` | Vermelho `#b14e45` sobre `#fff2ef` |
| `unknown` / `skipped` / `not-run` | `muted` | Cinza `#7f8c84` sobre `#f5f7f5` |

O rótulo textual acompanha sempre a cor ("No ar", "Degradado", "Fora do ar", "Não testado"): cor nunca é o único signo.

Chips de criticidade (`criticality-chip`): alta em vermelho-tinta, média em âmbar, baixa em verde. **O chip só é renderizado quando a criticidade vem declarada na allowlist**: o painel não infere prioridade de outros campos.

### 4.4 Indicadores e cards

- `metric-grid`: 4 colunas (2 abaixo de `1180px`, 1 abaixo de `600px`), card de `142px` de altura mínima, número de `27px`.
- `panel` e `guide-section`: card branco com borda `--line`, raio `9px`, padding `21px`.
- `empty-state`: caixa tracejada com título e instrução; usada em tabelas sem resultado, detalhe sem seleção e evidências ausentes.

### 4.5 Tabela do inventário

Cabeçalho mono maiúsculo, linhas com hover suave, colunas: simulador, categoria (chip + criticidade), nível, último registro, estado e ação. Abaixo de `680px` a tabela vira **lista empilhada**: o `thead` é ocultado e cada célula ganha o rótulo da coluna via `td::before { content: attr(data-label) }`. Filtros (busca + 3 seleções) **vivem na URL** (`URLSearchParams` + `history.replaceState`), então um estado filtrado é compartilhável por link e sobrevive ao recarregar.

### 4.6 Modal (gerador de allowlist e importação)

- Backdrop fixo `rgba(13, 40, 33, .55)` com `backdrop-filter: blur(2px)`; diálogo `min(780px, 100%)`, raio `12px`.
- `body.modal-open` trava a rolagem da página.
- Campos com estado inválido: borda vermelha-clara (`#e0a79f`), fundo `#fff7f5` e mensagem de erro em `#ad584c`.
- Pré-visualização do JSON em bloco escuro (`#10241d`, mono `10px`), com carimbo "PRONTO" (verde) ou "PENDENTE" (âmbar).
- Caixa âmbar de fluxo em 3 passos colada aos botões de download/cópia, para ninguém gerar o arquivo e parar antes de rodar o coletor.
- Comandos prontos (Bash e PowerShell) com botão "Copiar" que muda de estado (`is-copied`).
- Acessibilidade: foco preso no diálogo, `Esc` fecha, o tour abre o modal real nos passos de formulário e o fecha ao voltar.

### 4.7 Tour guiado com spotlight

- Overlay fixo (`z-index: 45`) **sem fundo próprio**: a escuridão vem do `box-shadow` do recorte (`0 0 0 9999px rgba(15, 32, 26, .62)`), vazado sobre o elemento real iluminado.
- Recorte: borda `2px rgba(214, 240, 226, .92)`, raio `10px`, folga de `8px` (`TOUR_SPOTLIGHT_PAD`).
- Balão: `min(360px, calc(100vw - 32px))`, gap de `14px` abaixo (ou acima se não couber), margem de borda de `16px`, sempre dentro da viewport.
- 13 passos em duas fases: 7 de navegação (vistas) e 6 de fluxos (importar arquivo e gerar configuração), com contador `N / total`, Anterior/Próximo/Fechar e navegação por teclado (Esc e Tab-trap).
- Animação de entrada de `0.16s` apenas com `prefers-reduced-motion: no-preference`.
- Sem requisições: é derivação visual dos dados já renderizados.

### 4.8 Prévias em iframe e evidências

- Iframe com `sandbox="allow-scripts allow-same-origin allow-forms allow-pointer-lock"`, `referrerpolicy="no-referrer"`, altura `420px` (`310px` no celular).
- Toolbar identifica "PRÉVIA SOLICITADA PELO USUÁRIO" e a legenda lembra que a presença do frame não comprova renderização nem regras do jogo.
- Galeria de evidências: 2 colunas (`1` abaixo de `680px`), imagem com `object-fit: contain`; sem captura, exibe placeholder "Sem captura nesta execução".

### 4.9 Toast

Canto inferior direito, `max-width: min(420px, calc(100vw - 40px))`, entrada com fade + deslize de `0.2s`. Tom de sucesso (verde) ou erro (vermelho `.toast-error`).

## 5. Impressão e exportação (PDF)

O botão **Exportar PDF** (aba Simuladores) chama `window.print()`: o navegador gera o arquivo pela opção "Salvar como PDF". Não há backend nem dependência nova.

- `@page { size: A4; margin: 14mm }`.
- `body.print-mode` esconde sidebar, topbar e rodapé; a folha de relatório (`.report-sheet`, `max-width: 960px`) fica como documento isolado.
- No `@media print`: fora o chrome da aplicação (navegação, ações, toast, modal, tour), grades de 4 colunas viram 2, cards ganham `break-inside: avoid`, títulos `break-after: avoid`, cores preservadas com `print-color-adjust: exact`.
- Rodapé `.print-footer` carimba proveniência (execução, run, commit, `schemaVersion`) em mono `9px`.
- Dados impressos são os mesmos do painel: uma amostra demonstrativa nunca imprime contrato nem execução real.

## 6. Acessibilidade

- **Foco visível:** `outline: 3px solid rgba(78, 168, 132, .52)` com `offset: 3px` em botões, links e campos.
- **Skip link** fixo no topo, visível só com foco (`.skip-link`), e `.visually-hidden` para rótulos de leitores de tela (ex.: coluna "Ação" da tabela).
- **Nunca cor sozinha:** todo status combina ponto colorido + rótulo textual; criticidade é texto, não só cor.
- **Tecla:** navegação completa por Tab, `Esc` fecha modal e tour, Tab-trap nos diálogos, `aria-current` na aba de runbook selecionada, `aria-label` em botões de ícone (`×`, "Abrir detalhes de ...").
- **Movimento:** `prefers-reduced-motion: reduce` zera transições e animações globais; o tour só anima com `no-preference`.
- **Imagens:** `alt` descritivo; imagens decorativas com `aria-hidden`.
- **Tabelas no celular:** rótulos de coluna preservados via `data-label`, nada depende de rolagem horizontal.

## 7. Regras de alteração

1. **Tokens mudam em dois lugares juntos:** `:root` em `styles.css` e a tabela da seção 2.1 deste documento.
2. **Componente novo herda os padrões da seção 4** (mesma família de cores, raios, mono para rótulos, estado sempre com rótulo textual).
3. **Toda mudança de comportamento de botão, banner ou estado** atualiza a seção correspondente no **mesmo PR** da mudança de código.
4. **O código manda:** em divergência, `styles.css` e `main.ts` são a fonte da verdade e este documento é corrigido.
5. Este documento é o registro de design; decisões de arquitetura e contrato seguem em [arquitetura.md](arquitetura.md).
