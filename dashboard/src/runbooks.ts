export interface Runbook {
  id: string;
  number: string;
  title: string;
  summary: string;
  signal: string;
  checks: string[];
  evidence: string;
  handoff: string;
}

export const RUNBOOKS: Runbook[] = [
  {
    id: 'catalogo',
    number: '01',
    title: 'Catálogo indisponível ou incompleto',
    summary: 'Confirme primeiro a jornada pública, sem presumir que o teste conhece o backend ou o código do catálogo.',
    signal: 'Página fora do ar, título principal ausente, busca sem resposta, card não localizado ou rota/fragmento diferente do esperado.',
    checks: [
      'Abra o catálogo oficial e confirme a ocorrência em uma janela privada. Registre horário, URL e o navegador usado.',
      'No relatório Playwright, confira se a falha ocorreu no carregamento da página, na busca, no card ou após a seleção. Compare screenshot e trace quando estiverem anexados.',
      'Compare título e categoria com o inventário público. Uma alteração de nome pode quebrar o seletor acessível sem significar indisponibilidade do simulador.',
      'Faça uma nova execução manual e de baixa carga. Se passou depois de falhar, registre como instável; não apague a tentativa anterior da análise.',
    ],
    evidence: 'URL testada, horário, status HTTP quando capturado, título/etapa, screenshot e trace. Se o JSON não trouxer anexo, marque-o como ausente.',
    handoff: 'O monitor observa a versão publicada. O mantenedor deve investigar a hospedagem e o repositório que publica o catálogo; este painel não tem como implantar uma correção.',
  },
  {
    id: 'iframe',
    number: '02',
    title: 'Iframe não aparece ou aponta para outra rota',
    summary: 'Separe a criação do frame da execução interna do jogo; são sinais diferentes e devem ser relatados separadamente.',
    signal: 'Card clicado sem iframe, iframe oculto, título diferente ou atributo src/rota inesperado.',
    checks: [
      'Confirme a sequência catálogo → seleção do card → fragmento/rota → elemento iframe. Use o título acessível e o src esperado, não coordenadas ou classes visuais instáveis.',
      'Registre separadamente o título do iframe e a URL observada. Não declare que o jogo carregou só porque o elemento iframe existe.',
      'Se o conteúdo estiver em outra origem, a política de mesma origem limita o que a página hospedeira pode ler. A suíte deve afirmar apenas o que consegue observar com segurança.',
      'Quando o frame existir, mas o canvas estiver vazio, siga o runbook de renderização/WebGL; não misture as duas causas.',
    ],
    evidence: 'Nome do jogo, rota/fragmento, título do frame, src, etapa do teste e trace/screenshot se disponíveis.',
    handoff: 'Correção de rota, embed ou cabeçalhos depende de quem mantém o site que publica o catálogo. O repositório de monitoramento documenta o sinal e a reprodução.',
  },
  {
    id: 'timeout',
    number: '03',
    title: 'Timeout ou execução instável',
    summary: 'Localize em qual ação o relógio expirou antes de aumentar qualquer limite global.',
    signal: 'Navegação, espera por elemento ou ação excedeu o timeout; a tentativa seguinte pode ter passado.',
    checks: [
      'Leia o nome da etapa no erro e confira a linha do tempo do trace. Diferencie timeout de navegação, ação e expectativa.',
      'Verifique resposta do catálogo, requisições lentas e dependências externas capturadas; uma falha transitória de rede pode não ser regressão do jogo.',
      'Compare a primeira tentativa com retry. O resultado final aprovado após falha é instável e continua visível no resumo.',
      'Não aumente o timeout para esconder regressões. Só proponha ajuste com evidência de uma operação legítima que precisa de mais tempo.',
    ],
    evidence: 'Duração, tentativa, etapa, erro, URLs de rede relevantes e trace. Se faltarem artefatos, documente a lacuna antes de repetir.',
    handoff: 'Se a instabilidade persistir em execuções independentes, encaminhe horário, rota e trace ao responsável pelo ambiente de publicação ou pela dependência externa identificada.',
  },
  {
    id: 'webgl',
    number: '04',
    title: 'Canvas vazio, WebGL ou renderização',
    summary: 'Um canvas presente não prova que o jogo desenhou; uma limitação do navegador de teste também não prova defeito em produção.',
    signal: 'Iframe presente, porém a área de jogo parece vazia, WebGL falha, canvas não pinta ou inicialização gráfica gera erro.',
    checks: [
      'Confirme que o contexto testado disponibiliza WebGL/WebGL2 e registre navegador, modo headless, sistema e mensagem do console.',
      'Compare uma execução autorizada em navegador com aceleração gráfica disponível. Diferenças de GPU, driver e contexto headless alteram o resultado.',
      'Use screenshot e console para distinguir área não carregada, canvas sem desenho e erro explícito de inicialização.',
      'Uma falha de WebGL no ambiente de extração ou CI não demonstra que o site falhou para estudantes. Classifique como limitação do ambiente até confirmar em condições compatíveis.',
    ],
    evidence: 'Screenshot, mensagem de console, navegador/versão, suporte a WebGL2 e ambiente da execução. Não rotule “jogo quebrado” sem essa distinção.',
    handoff: 'O mantenedor do simulador precisa analisar o mecanismo gráfico e a compatibilidade do ambiente. A suíte de caixa-preta não pode corrigir o canvas sem acesso ao código.',
  },
  {
    id: 'runtime',
    number: '05',
    title: 'Erro JavaScript, rede ou dependência',
    summary: 'Correlacione o erro com a rota e a etapa que falhou, preservando apenas evidências necessárias à triagem.',
    signal: 'Erro explícito de execução, requisição essencial com falha ou dependência que não carregou.',
    checks: [
      'Leia o primeiro erro de console relacionado à falha e correlacione com a URL e o horário da execução.',
      'Verifique status de rede, bloqueios CORS/CSP e falhas de dependência registrados no trace; não conclua a causa com base apenas em uma mensagem subsequente.',
      'Confirme se o problema ocorre no catálogo, no documento do iframe ou em serviço externo. Registre o domínio afetado sem capturar dados de alunos.',
      'Não execute carga, DAST ativo, login ou ações que gravem XP/progresso em produção sem autorização escrita e janela aprovada.',
    ],
    evidence: 'Erro/stack disponível, domínio e status da requisição, etapa, timestamp, screenshot e trace. Nunca inclua tokens, credenciais ou dados pessoais no artifact.',
    handoff: 'O dono do site encaminha a evidência ao mantenedor do componente que originou o erro. Este painel não tem credenciais de GitHub, não altera o site e não substitui o fluxo de deploy.',
  },
];
