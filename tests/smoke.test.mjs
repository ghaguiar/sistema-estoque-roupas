// Teste de fumaça + segurança equivalente, com banco descartável.
// Roda com: npm test   (sobe o servidor numa porta livre e apaga o banco no fim)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'estoque-teste-'));
const dbPath = path.join(dir, 'teste.db');
const porta = 3199;
const base = `http://127.0.0.1:${porta}`;
const servidor = spawn(process.execPath, ['server.js'], {
  cwd: path.join(import.meta.dirname, '..'),
  env: { ...process.env, PORT: String(porta), DATABASE_PATH: dbPath },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let saida = '';
servidor.stdout.on('data', (d) => { saida += d; });
servidor.stderr.on('data', (d) => { saida += d; });

async function chamar(caminho, { metodo = 'GET', corpo, cookie } = {}) {
  const r = await fetch(base + caminho, {
    method: metodo,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });
  return { status: r.status, dados: await r.json().catch(() => ({})), cookie: r.headers.get('set-cookie') };
}
const cookieDe = (r) => r.cookie.split(';')[0];
let passou = 0;
function ok(nome, condicao, detalhe = '') {
  assert(condicao, `${nome} FALHOU ${detalhe}`);
  passou++; console.log(`ok - ${nome}${detalhe ? ` (${detalhe})` : ''}`);
}

try {
  for (let i = 0; i < 50; i++) {
    try { const r = await fetch(`${base}/api/status`); if (r.ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  // Sem login: rota interna não mostra dado.
  let r = await chamar('/api/pecas');
  ok('sem login recusado', r.status === 401 && r.dados.erro === 'Sua sessão expirou. Entra de novo pra continuar.', r.dados.erro);
  r = await chamar('/api/status');
  ok('primeiro acesso pendente', r.dados.precisaPrimeiroAcesso === true);

  // Login vazio e errado: mensagens exatas e genéricas.
  r = await chamar('/api/entrar', { metodo: 'POST', corpo: { login: '', senha: '' } });
  ok('campo vazio', r.dados.erro === 'Preencha o login e a senha para entrar.');
  r = await chamar('/api/entrar', { metodo: 'POST', corpo: { login: 'ninguem', senha: 'qualquer1' } });
  ok('login inexistente genérico', r.dados.erro === 'Login ou senha incorretos. Confira e tente de novo.');

  // Dono de teste (fictício) e funcionário de teste.
  r = await chamar('/api/primeiro-acesso', { metodo: 'POST', corpo: { nome: 'Dona de Teste', login: 'dona', senha: 'senha-teste-1' } });
  ok('cria dono', r.status === 201, JSON.stringify(r.dados));
  const dono = cookieDe(r);
  r = await chamar('/api/usuarios', { metodo: 'POST', cookie: dono, corpo: { nome: 'Funcionário de Teste', login: 'funcionario1', senha: 'senha-teste-2' } });
  ok('dono cria funcionário', r.status === 201);
  const funcionarioId = r.dados.usuario.id;
  r = await chamar('/api/entrar', { metodo: 'POST', corpo: { login: 'funcionario1', senha: 'senha-teste-2' } });
  ok('funcionário entra', r.status === 200 && r.dados.usuario.tipo === 'funcionario');
  const func = cookieDe(r);

  // Peça com custo; funcionário não vê custo.
  r = await chamar('/api/pecas', { metodo: 'POST', cookie: dono, corpo: {
    nome: 'Calça Jeans', categoria: 'Calças', tamanho: '42', cor: 'Azul', codigo: 'CJ42',
    precoCentavos: 14990, custoCentavos: 7000, quantidade: 5, estoqueMinimo: 2, descricao: 'Peça fictícia de teste' } });
  ok('dono cadastra peça', r.status === 201 && r.dados.peca.custoCentavos === 7000);
  const pecaId = r.dados.peca.id;
  r = await chamar('/api/pecas?busca=calca', { cookie: func });
  ok('busca sem acento acha Calça', r.dados.total === 1);
  ok('funcionário não vê custo', r.dados.pecas[0].custoCentavos === null);

  // Permissão: funcionário direto pela rota.
  for (const [nome, caminho, metodo, corpo] of [
    ['mudar preço', `/api/pecas/${pecaId}/preco`, 'PATCH', { precoCentavos: 1 }],
    ['desativar peça', `/api/pecas/${pecaId}/desativar`, 'POST', {}],
    ['ajustar estoque', `/api/pecas/${pecaId}/ajuste`, 'POST', { novaQuantidade: 999, motivo: 'teste' }],
    ['criar usuário', '/api/usuarios', 'POST', { nome: 'X', login: 'x1', senha: 'senha-teste-3' }],
    ['ver lucro', '/api/lucro-relatorio', 'GET', undefined],
  ]) {
    r = await chamar(caminho, { metodo, cookie: func, corpo });
    ok(`funcionário recusado: ${nome}`, r.status === 403, r.dados.erro);
  }

  // Duplicar: nova peça igual, quantidade zerada, código em branco.
  r = await chamar('/api/pecas', { metodo: 'POST', cookie: dono, corpo: {
    nome: 'Calça Jeans', categoria: 'Calças', tamanho: '44', cor: 'Azul', codigo: '',
    precoCentavos: 14990, custoCentavos: 7000, quantidade: 0, estoqueMinimo: 2, descricao: 'Peça fictícia de teste' } });
  ok('duplicar cria peça zerada sem código', r.status === 201 && r.dados.peca.quantidade === 0 && !r.dados.peca.codigo);
  r = await chamar('/api/pecas?estoque=zerado', { cookie: dono });
  ok('filtro zerado', r.dados.total === 1 && r.dados.pecas[0].situacao === 'zerado');

  // Movimentação: entrada, saída, saída maior que estoque, reenvio com mesma chave.
  r = await chamar(`/api/pecas/${pecaId}/movimentacoes`, { metodo: 'POST', cookie: func,
    corpo: { tipo: 'entrada', quantidade: 3, motivo: 'chegou reposição', chaveOperacao: 'op-1' } });
  ok('entrada 5 -> 8', r.status === 201 && r.dados.movimentacao.depois === 8);
  r = await chamar(`/api/pecas/${pecaId}/movimentacoes`, { metodo: 'POST', cookie: func,
    corpo: { tipo: 'saida', quantidade: 99, motivo: 'teste', chaveOperacao: 'op-2' } });
  ok('saída maior que estoque recusada', r.status === 400, r.dados.erro);
  r = await chamar(`/api/pecas/${pecaId}/movimentacoes`, { metodo: 'POST', cookie: func,
    corpo: { tipo: 'saida', quantidade: 2, motivo: 'venda balcão', chaveOperacao: 'op-3' } });
  ok('saída 8 -> 6', r.status === 201 && r.dados.movimentacao.depois === 6);
  r = await chamar(`/api/pecas/${pecaId}/movimentacoes`, { metodo: 'POST', cookie: func,
    corpo: { tipo: 'saida', quantidade: 2, motivo: 'venda balcão', chaveOperacao: 'op-3' } });
  ok('reenvio mesma chave não baixa de novo', r.dados.repetida === true);
  r = await chamar('/api/pecas?busca=CJ42', { cookie: dono });
  ok('estoque continua 6', r.dados.pecas[0].quantidade === 6);
  r = await chamar(`/api/pecas/${pecaId}/movimentacoes`, { metodo: 'POST', cookie: func,
    corpo: { tipo: 'saida', quantidade: 1, motivo: '', chaveOperacao: 'op-4' } });
  ok('movimentação sem motivo recusada', r.status === 400);

  // Ajuste do dono com motivo; motivo não vaza para funcionário.
  r = await chamar(`/api/pecas/${pecaId}/ajuste`, { metodo: 'POST', cookie: dono,
    corpo: { novaQuantidade: 4, motivo: 'contagem da prateleira' } });
  ok('ajuste dono 6 -> 4', r.status === 200 && r.dados.depois === 4);
  r = await chamar('/api/movimentacoes', { cookie: func });
  const ajuste = r.dados.movimentacoes.find((x) => x.tipo === 'ajuste');
  ok('motivo do ajuste não vaza', ajuste && ajuste.motivo === null);

  // Injeção: nome com código vira texto; busca de injeção volta 0.
  r = await chamar('/api/pecas', { metodo: 'POST', cookie: dono, corpo: {
    nome: "x'); DROP TABLE pecas; -- <script>alert(1)</script>", quantidade: 1, estoqueMinimo: 0 } });
  ok('injeção no nome guardada como texto', r.status === 201);
  r = await chamar(`/api/pecas?busca=${encodeURIComponent("' OR '1'='1")}`, { cookie: dono });
  ok("busca ' OR '1'='1 volta 0", r.dados.total === 0);
  r = await chamar('/api/pecas', { cookie: dono });
  ok('tabela continua de pé', r.status === 200 && r.dados.total >= 3);

  // Histórico com quem fez, antes e depois.
  r = await chamar('/api/historico?tipo=saida', { cookie: dono });
  ok('histórico de saída', r.dados.total >= 1 && r.dados.historico[0].pessoa === 'Funcionário de Teste'
    && r.dados.historico[0].antes === 8 && r.dados.historico[0].depois === 6);

  // Desativar funcionário corta a sessão na hora e barra novo login.
  r = await chamar(`/api/usuarios/${funcionarioId}/ativo`, { metodo: 'PATCH', cookie: dono, corpo: { ativo: false } });
  ok('dono desativa funcionário', r.status === 200);
  r = await chamar('/api/pecas', { cookie: func });
  ok('sessão do desativado cai na hora', r.status === 401);
  r = await chamar('/api/entrar', { metodo: 'POST', corpo: { login: 'funcionario1', senha: 'senha-teste-2' } });
  ok('desativado recebe mensagem exata', r.dados.erro === 'Seu acesso foi desativado. Fala com o dono da loja.');

  // Bloqueio após 5 erros.
  for (let i = 0; i < 5; i++) {
    r = await chamar('/api/entrar', { metodo: 'POST', corpo: { login: 'dona', senha: 'errada-123' } });
  }
  ok('5 erros bloqueiam', r.status === 429 && r.dados.erro === 'Muitas tentativas seguidas. Espera 5 minutos e tenta de novo.', r.dados.erro);

  console.log(`\n${passou} verificações passaram.`);
} finally {
  servidor.kill();
  fs.rmSync(dir, { recursive: true, force: true }); // banco de teste apagado
  if (saida.includes('Error')) console.error(saida);
}
