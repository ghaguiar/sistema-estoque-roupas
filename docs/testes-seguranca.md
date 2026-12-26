# Roteiro de testes de segurança

Regra definida por Gustavo em 2026-12-23. Vale para este sistema quando cada parte existir.

## Regras do teste

- Usar só contas e produtos de teste, criados para isso. Nunca apagar nem alterar dado real.
- Testar um item por vez e mostrar a prova: o que foi tentado e o que o servidor respondeu.
- Não vale dizer "tá seguro" sem testar. Se não testou, escrever NÃO TESTADO.
- Se achar falha, corrigir, testar de novo e mostrar o antes e o depois.
- No final, entregar uma tabela: teste | passou ou falhou | o que foi corrigido.
- Começar pelo teste 1 e parar no primeiro que falhar, para corrigir antes de seguir.
- Incluir tentativas de SQL injection e preenchimento de espaços com dados inválidos, pedido por Gustavo em 2026-12-23.

## Testes obrigatórios

1. **PERMISSÃO:** logado como funcionário, tentar direto pela rota, sem usar botão: apagar produto, mudar preço, ver lucro ou relatório, criar usuário e ajustar estoque. Tem que ser recusado pelo servidor em todos.
2. **IDOR:** logado como funcionário, trocar o ID na URL de venda, produto e cliente por IDs de outros registros. Não pode ver o que não é dele. IDOR é trocar o número do registro no endereço para tentar ver dado de outra pessoa.
3. **PREÇO ADULTERADO:** tentar registrar venda mandando preço menor que o do banco, desconto de 100% e total zerado. O servidor tem que recalcular e recusar ou corrigir.
4. **ESTOQUE NEGATIVO:** tentar vender mais do que tem, vender produto zerado e salvar a mesma venda duas vezes seguidas. Estoque nunca pode ficar negativo nem baixar duas vezes.
5. **AJUSTE SEM RASTRO:** tentar ajustar quantidade como funcionário. Como dono, ajustar sem motivo. Os dois têm que ser recusados. Ajuste válido tem que gerar histórico: quem, quando, de quanto para quanto e motivo.
6. **SENHA:** mostrar como a senha está guardada no banco, sem mostrar a senha de ninguém. Tem que estar com hash. Confirmar que nenhuma resposta do servidor devolve senha.
7. **UPLOAD:** tentar subir arquivo que não é imagem disfarçado de foto de produto e imagem com nome estranho. Tem que recusar ou renomear e guardar em lugar seguro.
8. **INJEÇÃO E SCRIPT:** cadastrar produto e cliente com código no nome e buscar por isso, incluindo tentativa de SQL injection e campos com espaços e dados inválidos. Não pode quebrar o banco nem rodar script na tela de outro usuário.
9. **SESSÃO:** desativar um funcionário de teste e tentar usar a conta dele já logada. Tem que cair na hora. Dizer em quanto tempo a sessão expira sozinha.
10. **SEM LOGIN:** tentar abrir as telas e rotas internas deslogado. Tudo tem que mandar para o login, sem mostrar dado nenhum.

## Estado em 2026-12-23, etapa 1

| Teste | Passou ou falhou | O que foi corrigido |
|---|---|---|
| 1. Permissão | NÃO TESTADO, login ainda não existe | Nada ainda |
| 2. IDOR | NÃO TESTADO | Nada ainda |
| 3. Preço adulterado | NÃO TESTADO | Nada ainda |
| 4. Estoque negativo | NÃO TESTADO | Nada ainda |
| 5. Ajuste sem rastro | NÃO TESTADO | Nada ainda |
| 6. Senha | NÃO TESTADO | Nada ainda |
| 7. Upload | NÃO TESTADO | Nada ainda |
| 8. Injeção e script | NÃO TESTADO | Nada ainda |
| 9. Sessão | NÃO TESTADO | Nada ainda |
| 10. Sem login | NÃO TESTADO, telas internas ainda não existem | Nada ainda |

## Estado em 2026-12-23, etapa 2 (login e permissões)

Teste 1 rodado na entrega da etapa 2, só com contas de teste criadas para isso no ambiente de teste, nunca dado real. Funcionário de teste logado tentou direto pela rota, sem botão, um item por vez:

| Tentativa do funcionário | Resposta exata do servidor |
|---|---|
| Apagar produto (produtoId 1) | `Sem permissão: só o dono pode apagar produto.` |
| Mudar preço (produtoId 1, preço novo de 1 centavo) | `Sem permissão: só o dono pode mudar preço de produto.` |
| Ver lucro e relatório | `Sem permissão: só o dono pode ver lucro e relatório.` |
| Criar usuário (conta de teste nova) | `Sem permissão: só o dono pode criar usuário.` |
| Ajustar estoque (produtoId 1, quantidade 999, com motivo) | `Sem permissão: só o dono pode ajustar estoque.` |

As cinco foram recusadas antes de qualquer outra lógica, e a lista de usuários conferida depois pelo dono mostra que a conta que o funcionário tentou criar não nasceu. Produto e estoque reais ainda não existem (etapas 3 e 4); as rotas já existem para a permissão ser conferida de verdade, e para o dono elas respondem que a ação entra na etapa própria, sem executar nada.

| Teste | Passou ou falhou | O que foi corrigido |
|---|---|---|
| 1. Permissão | PASSOU, cinco recusas acima | Nada precisou corrigir |
| 2. IDOR | NÃO TESTADO | Nada ainda, venda, produto e cliente não existem |
| 3. Preço adulterado | NÃO TESTADO | Nada ainda, venda não existe |
| 4. Estoque negativo | NÃO TESTADO | Nada ainda, movimentação é a etapa 4 |
| 5. Ajuste sem rastro | NÃO TESTADO | Nada ainda, ajuste de verdade é a etapa 4 |
| 6. Senha | NÃO TESTADO (teste formal pendente) | Senha já nasce só com hash forte (PBKDF2, 600 mil voltas, sal por usuário) e nenhuma resposta devolve senha ou hash; conferir no banco entra no teste formal |
| 7. Upload | NÃO TESTADO | Nada ainda, foto de produto não existe |
| 8. Injeção e script | NÃO TESTADO | Nada ainda, cadastro e busca são as etapas 3 e 5 |
| 9. Sessão | NÃO TESTADO (teste formal pendente) | Sessão dura 8 horas; na conferência da etapa, desativar o funcionário de teste cortou a sessão aberta dele na hora e barrou novo login até reativar |
| 10. Sem login | NÃO TESTADO (teste formal pendente) | Na conferência da etapa, rota protegida com token falso respondeu `Sessão inválida ou expirada. Entra de novo.`, sem mostrar dado |

## Estado em 2026-12-25, etapa 7 (ajustes finais e testes de segurança)

Roteiro rodado um teste por vez, só com contas e peças de teste num banco
descartável, direto pelas rotas do servidor, sem tocar nos dados reais.
Parou no primeiro que falhou, corrigiu, testou de novo e seguiu. Venda,
cliente e foto de produto não existem neste sistema: nos testes 2 e 3 foi
testado o equivalente real e o teste 7 ficou NÃO SE APLICA.

| Teste | Passou ou falhou | O que foi corrigido |
|---|---|---|
| 1. Permissão | PASSOU, 11 recusas diretas pela rota, custo nulo e peça desativada invisível para funcionário | Falha achada e corrigida: o motivo do ajuste manual vazava para o funcionário em listarMovimentacoes (antes voltava o motivo; depois volta nulo, igual ao histórico geral). Retestado e passou |
| 2. IDOR | PASSOU no equivalente (venda/cliente não existem): peça desativada e ID inexistente respondem "Peça não encontrada.", histórico/movimentações/filtro/busca da desativada vazios para funcionário | Nada |
| 3. Preço adulterado | PASSOU no equivalente (venda não existe): funcionário não baixa preço, preço negativo/fracionado/texto recusado, campos extras de preço/desconto/total ignorados na saída | Nada |
| 4. Estoque negativo | PASSOU: saída maior que o estoque e de peça zerada recusadas, simultâneas só uma passa, estoque nunca negativo | Falha achada e corrigida: salvar a mesma saída de 2 duas vezes baixava duas vezes (5 virou 1, dois registros). Chave de operação por registro: reenvio devolve o registro existente (5 virou 3, um registro). Retestado e passou |
| 5. Ajuste sem rastro | PASSOU: funcionário recusado, dono sem motivo recusado, ajuste válido gera rastro completo | Nada |
| 6. Senha | PASSOU: pbkdf2-sha256, 600 mil voltas, sal por usuário; sessão só com hash do token; nenhuma resposta devolve senha ou hash | Nada |
| 7. Upload | NÃO SE APLICA: foto/upload não existe, nenhuma rota aceita arquivo, campo extra de arquivo ignorado e nada guardado | Nada; se foto entrar, o teste roda naquela etapa |
| 8. Injeção e script | PASSOU: SQL e script no nome guardados como texto, busca ' OR '1'='1 volta 0, dados inválidos recusados | Nada |
| 9. Sessão | PASSOU: desativar corta a sessão na hora, token antigo continua morto após reativar, sessão dura 8 horas | Nada |
| 10. Sem login | PASSOU: 14 rotas internas com token falso recusam sem mostrar dado, mensagens de login exatas | Nada |
