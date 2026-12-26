# Sistema de Estoque de Roupas

Sistema web **privado** de controle e cadastro de estoque de roupas para equipe
pequena (2 a 3 pessoas): dono e funcionários, cada um vendo só o que pode.
Nasceu para uma loja de moda esportiva e foi construído em 7 etapas, cada uma
testada e aprovada antes da próxima: base, login e permissões, cadastro de
peças, movimentação de estoque, busca e filtros, histórico geral e testes de
quebra e segurança.

## O que ele faz

- **Login só com Login e Senha**, sem e-mail. Pelo login o sistema identifica se
  é dono ou funcionário. Erro de login sempre genérico, sem revelar se o login
  existe; 5 erros seguidos bloqueiam por 5 minutos.
- **Primeiro acesso** cria a conta do dono. O dono cria, desativa e reativa
  funcionários; desativar corta a sessão na hora. Sessão de 8 horas, conferida
  no servidor em toda rota.
- **Peças**: nome, categoria, tamanho, cor, código opcional único, preço de
  venda, custo (só dono), quantidade inicial, estoque mínimo e descrição.
  Criar, editar, desativar sem apagar de vez, reativar e **duplicar** (formulário
  preenchido, quantidade zerada, código em branco com aviso).
- **Movimentação**: entrada e saída com quantidade, motivo obrigatório, quem
  fez, quando e estoque antes/depois. Saída maior que o estoque é recusada,
  estoque nunca fica negativo e reenviar a mesma operação não movimenta duas
  vezes. Ajuste manual só do dono e só com motivo. Selos de **ESTOQUE BAIXO** e
  **ESTOQUE ZERADO** com resumo no topo.
- **Busca e filtros**: busca por nome e código sem acento, filtros combináveis de
  categoria, tamanho, cor e situação do estoque, ordenação por nome, quantidade
  ou preço, contador de resultados e limpar filtros.
- **Histórico geral** somente leitura: quem mexeu, em qual peça, o que fez,
  antes/depois, motivo, data e hora, com filtros por peça, pessoa e tipo.

## Permissões

| Pode | Dono | Funcionário |
|---|---|---|
| Ver custo e mudar preço | Sim | Não |
| Criar/desativar usuário | Sim | Não |
| Desativar/reativar peça | Sim | Não |
| Ajuste manual de quantidade | Sim, com motivo | Não |
| Cadastrar/editar peça, duplicar | Sim | Sim, sem preço e sem custo |
| Entrada e saída com motivo | Sim | Sim |
| Busca, filtros e histórico | Completo | Sem custo, sem peça desativada, sem motivo de ajuste |

Permissão é conferida **no servidor em toda rota**. Esconder botão não é segurança.

## Stack

Node.js puro, **sem framework e sem dependência externa**, banco **SQLite em
arquivo** pelo módulo embutido `node:sqlite` e front-end em HTML, CSS e
JavaScript puro servido pelo próprio servidor. Escolha pensada para estudante:
roda com um comando, não precisa `npm install`, não exige conta nem serviço pago
para testar local e hospeda em qualquer lugar que rode Node com disco persistente.

Requer **Node.js 22.5 ou mais novo** (o `node:sqlite` é embutido a partir daí).

## Como rodar local

```bash
node server.js
# ou
npm start
```

Abre `http://localhost:3000`. Na primeira execução o banco é criado sozinho em
`data/estoque.db` e a tela pede a criação da conta do dono.

## Testes

```bash
npm test
```

Sobe o servidor com banco descartável, cria dono e funcionário fictícios e
exercita login, peça, duplicar, entrada, saída maior que o estoque, reenvio com
a mesma chave, busca sem acento, histórico, permissão de funcionário, injeção
SQL/script, desativação cortando sessão e bloqueio após 5 erros. O banco de
teste é apagado no fim.

## Variáveis de ambiente

Veja `.env.example`. O servidor lê direto do ambiente:

| Variável | Padrão | Para que serve |
|---|---|---|
| `PORT` | `3000` | Porta do servidor (a hospedagem costuma definir) |
| `DATABASE_PATH` | `./data/estoque.db` | Caminho do arquivo SQLite |
| `COOKIE_SECURE` | `0` | Use `1` atrás de HTTPS para o cookie de sessão ir só por conexão segura |

Nenhum segredo fica no código nem no repositório. Senha de usuário é guardada
só com hash forte (PBKDF2-SHA256, 600 mil voltas, sal por usuário) e nunca é
devolvida em resposta.

## Como publicar em hospedagem

1. Suba o código para o GitHub (sem `.env` e sem banco: o `.gitignore` já cobre).
2. Escolha uma hospedagem que rode Node com **disco persistente** (VPS, por
   exemplo). Hospedagem sem disco persistente apaga o SQLite a cada reinício.
3. Configure `PORT`, `DATABASE_PATH` apontando para a pasta persistente e
   `COOKIE_SECURE=1` com HTTPS ativo.
4. Rode `node server.js` (ou o comando de start da hospedagem).
5. Faça o primeiro acesso e crie a conta do dono na hora, antes de divulgar o endereço.
6. Faça backup periódico do arquivo do banco. Ele guarda usuários, peças,
   movimentações e histórico; **nunca** suba esse arquivo para o GitHub.

## Segurança

Roteiro de 10 testes definido antes da construção e rodado na versão original:
9 passaram e 1 não se aplica (upload, porque foto de produto não existe). Duas
falhas foram achadas e corrigidas lá (motivo de ajuste vazando para funcionário
e mesma saída baixando duas vezes) e as duas correções estão nesta versão,
cobertas pelo `npm test`. Detalhe em `docs/testes-seguranca.md` e especificação
em `docs/especificacao.md`.

- Consultas ao banco sempre parametrizadas: tentativa de SQL injection é texto comum.
- Erro interno nunca aparece na tela; mensagem simples para o usuário, detalhe no log.
- Preço e custo em centavos no servidor, nunca aceitos de funcionário.

## Estrutura

```
server.js          ponto de entrada
src/app.js         rotas, permissões e regras
src/db.js          banco SQLite e tabelas
public/            tela (HTML, CSS e JavaScript puro)
tests/             teste de fumaça e segurança com banco descartável
docs/              especificação e roteiro de testes de segurança
```
