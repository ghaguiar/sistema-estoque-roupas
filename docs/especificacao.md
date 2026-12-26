# Sistema de controle e cadastro de estoque de roupas

Projeto criado em etapas, seguindo a skill mega-projeto. Uma etapa por vez. Só avançar depois que Gustavo testar e disser que funcionou.

## O que foi combinado

1. O sistema faz controle e cadastro de estoque, versão roupas.
2. Quem usa é uma equipe de 2 a 3 pessoas.
3. Vai rodar na web.
4. É um site privado, só o dono e os funcionários têm acesso.
5. A coisa mais importante que não pode dar errado é vazamento de dados confidenciais.

## Etapas

1. Base rodando: o sistema abre e mostra uma tela inicial simples. **Aprovada por Gustavo em 2026-12-23.**
2. Login e permissões: dono e funcionário, cada um vendo só o que pode. **Etapa atual, entregue para teste.**
3. Cadastro de peças: criar, ver, editar e desativar peça de roupa.
4. Movimentação de estoque: entrada, saída e alerta de estoque baixo.
5. Busca, filtros e listagem: achar peça por categoria, tamanho e cor.
6. Histórico: quem mexeu no estoque, no quê e quando.
7. Ajustes finais e testes de quebra e segurança.

## O que cada parte vai guardar, em português simples

Nenhuma tabela de dados reais foi criada na etapa 1. Esta é a explicação prévia do que cada parte guardará quando a etapa dela chegar:

- **Usuários:** guarda quem pode entrar no sistema, o nome, o tipo de acesso, dono ou funcionário, e a senha protegida com hash, que é uma forma embaralhada e irreversível de guardar senha. Nunca a senha escrita de forma legível.
- **Peças de roupa:** guarda cada peça cadastrada, nome, categoria, tamanho, cor, custo, preço de venda e fornecedor. Peça com tamanho ou cor diferente é registro separado, porque a quantidade de cada uma é separada.
- **Estoque:** guarda quantas unidades existem de cada peça e o estoque mínimo, que é o número que dispara o alerta de reposição.
- **Movimentações:** guarda cada entrada e saída, quantas unidades, o motivo, quem fez e quando. É o rastro que impede ajuste sem explicação.
- **Vendas:** se entrar no sistema, guarda o que foi vendido, a quantidade e o total recalculado pelo servidor, nunca o total vindo da tela.
- **Histórico:** guarda quem fez o quê e quando nas ações importantes, como mudar preço, ajustar estoque e criar usuário.

## Regras de segurança do projeto

- A tela é só uma sugestão. Quem manda é o servidor, que é a parte escondida do sistema que guarda os dados e confere as regras.
- Permissão conferida no servidor em toda ação. Esconder botão não é segurança.
- Campo conferido no servidor: vazio, só espaços, número negativo, texto onde vai número e dado inválido são recusados.
- Preço e total recalculados no servidor. Nunca aceitar valor vindo da tela.
- Senha sempre com hash. Nunca em texto puro, nunca devolvida em resposta.
- Segredo, como chave e senha de banco, só no servidor, nunca na tela.
- Erro interno nunca mostrado ao usuário. Mensagem simples na tela, detalhe guardado no registro interno.
- Consulta ao banco sempre com o texto digitado separado do comando, para tentativa de SQL injection, que é digitar comando de banco disfarçado em campo, ser tratada como texto comum.
- Apagar de verdade só com confirmação. Preferir desativar.
- Nunca apagar banco de dados ou arquivo do usuário sem perguntar antes.

## Estado atual

Etapa 1 aprovada por Gustavo em 2026-12-23. Etapa 2 entregue para teste: primeiro acesso cria a conta do dono na própria tela, sem pedir senha no chat; dono cria, desativa e reativa funcionário; funcionário tem acesso limitado e não vê lucro, custo, relatório, criação de usuário, apagar produto, mudar preço nem ajuste de estoque. Senha guardada só com hash forte (PBKDF2, 600 mil voltas, sal por usuário), nunca em texto puro e nunca em resposta. Sessão dura 8 horas, conferida no servidor em toda rota; desativar funcionário revoga as sessões dele na hora. As rotas de apagar produto, mudar preço, ver lucro ou relatório e ajustar estoque já recusam funcionário antes de qualquer outra lógica, mesmo que produto e estoque reais só entrem nas etapas 3 e 4; para o dono, respondem que entram na etapa própria.

Cadastro de peças, movimentação, busca e histórico ainda não existem. O teste 1 do roteiro de segurança, permissão, passou na entrega da etapa 2 com contas de teste; os outros 9 seguem como NÃO TESTADO até cada parte existir e o teste formal rodar. Detalhe e prova em `roteiro-testes-seguranca.md`.
