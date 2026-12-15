# SimuWatch: dados do monitoramento automático

Esta branch armazena **somente os dados normalizados** publicados pela
execução agendada do monitor (`synthetic-monitor.yml`). Não é código: é a
fonte que o painel publicado no GitHub Pages consome.

## Estrutura

| Arquivo | Conteúdo |
| --- | --- |
| `latest.json` | última execução publicada (contrato `schemaVersion 1.0.0`) |
| `index.json` | índice dos alvos e dos runs publicados |
| `history/AAAA/MM/DD/<run-id>-<tentativa>.json` | histórico imutável, um arquivo por publicação |

## Regras

- **Somente o workflow `synthetic-monitor.yml` escreve aqui** (job *persistir
  histórico* → `monitoracao/scripts/persist-history.ts`). Não edite à mão: a
  próxima execução faz push por cima.
- O histórico é **imutável**: cada publicação cria um arquivo novo em
  `history/`; nada é sobrescrito.
- **Evidências (PNGs) nunca entram nesta branch**: só JSON (`AGENTS.md`).
- Status possíveis: `up`, `degraded`, `down`, `unknown`. `unknown` significa
  *não testado*, nunca aprovado.

## Consumo

- O Pages publica esta branch em `monitor-data/`; o painel lê
  `./monitor-data/latest.json` antes do relatório empacotado (prioridade
  definida na `v1.1.1`).
- Direto: https://laas26.github.io/simuwatch/monitor-data/latest.json
