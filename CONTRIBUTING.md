# Guia de Contribuição

Obrigado pelo interesse em contribuir com o **SimuWatch**! Para manter o histórico de versões organizado, legível e consistente, siga as diretrizes abaixo em todas as alterações.

---

## 1. Padrão de Commits (Conventional Commits em PT-BR)

Todas as mensagens de commit devem utilizar os **prefixos padrão em inglês**, seguidos obrigatoriamente de uma descrição clara em **Português do Brasil (pt-BR)**. Não utilize outros idiomas após o prefixo.

### Prefixos permitidos
* `feat:` - Nova funcionalidade (ex.: `feat: adiciona gerador visual de allowlist no painel`)
* `fix:` - Correção de bug ou falha visual (ex.: `fix: corrige alinhamento dos botões no cabeçalho mobile`)
* `style:` - Ajustes de formatação, CSS ou layout sem alterar lógica (ex.: `style: remove marcador estático da faixa inferior do banner`)
* `docs:` - Alterações apenas na documentação (ex.: `docs: adiciona guia de contribuição ao repositório`)
* `refactor:` - Refatoração de código sem mudar comportamento externo (ex.: `refactor: simplifica validação de URLs no parser`)
* `test:` - Criação ou ajuste de testes unitários ou E2E (ex.: `test: adiciona validação de schema para o modal de configuração`)
* `chore:` - Tarefas de manutenção, dependências ou build (ex.: `chore: atualiza scripts de cópia de assets do painel`)

### Commits com descrição detalhada (corpo do commit)
Para alterações com múltiplos detalhes técnicos ou decisões importantes, utilize **título + linha em branco + corpo explicativo** (em português):

```text
feat: adiciona monitoramento sintético para simulador de labirinto

- Configura rota e ações de teclado (ArrowUp e ArrowRight) na allowlist
- Adiciona verificação obrigatória de renderização do elemento <canvas>
- Atualiza evidências visuais e cenários de demonstração no painel
```

---

## 2. Fluxo de Branches

Nunca faça alterações diretamente nas branches principais (`main` ou `develop`). Sempre crie uma branch dedicada a partir da `develop`:

* **Novas funcionalidades:** `feat/nome-da-funcionalidade` (ex.: `feat/alertas-webhook`)
* **Correções de bugs:** `fix/descricao-do-problema` (ex.: `fix/ajuste-scroll-tabela`)
* **Documentação:** `docs/assunto-documentado` (ex.: `docs/guia-contribuicao`)

---

## 3. Pull Requests (PR) e Revisão

* **Quando abrir um Pull Request:** Sempre abra um **Pull Request** direcionado para a branch `develop` ao concluir **novas funcionalidades** ou **correções complexas**.
* **Checklist antes de abrir o PR:**
  1. Garanta que todos os commits da branch seguem o padrão `prefixo: descrição em pt-BR`.
  2. Execute a validação local (`npm run build`, `npm run typecheck` e `npm test`) e confirme que nenhum teste quebrou.
  3. Descreva claramente no corpo do PR o que foi alterado e, em mudanças visuais, anexe um print de antes/depois.

### Estratégia de Merge
* **Para a branch `develop`:** Utilize sempre **Squash and merge** para manter o histórico linear e limpo.
* **Para a branch `main`:** Utilize sempre **Create a merge commit** (merge normal) para preservar os registros individuais de cada contribuição.
