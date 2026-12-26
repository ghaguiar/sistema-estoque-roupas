'use strict';
// Servidor HTTP sem framework. Quem manda nas regras é o servidor:
// permissão, validação e estoque são conferidos aqui em toda rota.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { abrirBanco } = require('./db');

const MSG = {
  vazio: 'Preencha o login e a senha para entrar.',
  errado: 'Login ou senha incorretos. Confira e tente de novo.',
  desativado: 'Seu acesso foi desativado. Fala com o dono da loja.',
  expirada: 'Sua sessão expirou. Entra de novo pra continuar.',
  muitas: 'Muitas tentativas seguidas. Espera 5 minutos e tenta de novo.',
  geral: 'Deu um erro aqui do nosso lado. Tenta de novo em instantes.',
};
const SESSAO_MS = 8 * 60 * 60 * 1000;
const agora = () => new Date().toISOString();
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const texto = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
function inteiro(v, min, max) {
  if (typeof v === 'string' && /^-?\d+$/.test(v.trim())) v = Number(v);
  return Number.isInteger(v) && v >= min && v <= max ? v : null;
}
function centavos(v) { // null = sem preço/custo; senão inteiro >= 0 (preço em centavos)
  if (v === null || v === undefined || v === '') return null;
  const n = inteiro(v, 0, 100000000);
  return n === null ? undefined : n;
}
// Senha: PBKDF2-SHA256, 600 mil voltas, sal aleatório por usuário.
function hashSenha(senha) {
  const sal = crypto.randomBytes(16);
  const hash = crypto.pbkdf2Sync(senha, sal, 600000, 32, 'sha256');
  return `pbkdf2-sha256$600000$${sal.toString('base64')}$${hash.toString('base64')}`;
}
function confereSenha(senha, guardado) {
  try {
    const [, voltas, sal, hash] = guardado.split('$');
    const calc = crypto.pbkdf2Sync(senha, Buffer.from(sal, 'base64'), Number(voltas), 32, 'sha256');
    return crypto.timingSafeEqual(calc, Buffer.from(hash, 'base64'));
  } catch { return false; }
}
const hashToken = (t) => crypto.createHash('sha256').update(t).digest('hex');

class Erro extends Error { constructor(status, mensagem) { super(mensagem); this.status = status; } }
const erro = (s, m) => { throw new Erro(s, m); };

function criarServidor(opcoes = {}) {
  const dbPath = opcoes.dbPath || process.env.DATABASE_PATH || path.join(__dirname, '..', 'data', 'estoque.db');
  const db = abrirBanco(dbPath);
  const publicDir = path.join(__dirname, '..', 'public');

  const um = (sql, ...p) => db.prepare(sql).get(...p);
  const todos = (sql, ...p) => db.prepare(sql).all(...p);
  const roda = (sql, ...p) => db.prepare(sql).run(...p);

  function registrarHistorico(pecaId, usuarioId, tipo, detalhe = '', antes = null, depois = null, motivo = null) {
    roda('INSERT INTO historico_eventos (peca_id, usuario_id, tipo, detalhe, antes, depois, motivo, criado_em) VALUES (?,?,?,?,?,?,?,?)',
      pecaId, usuarioId, tipo, detalhe, antes, depois, motivo, agora());
  }
  function novaSessao(res, usuarioId) {
    const token = crypto.randomBytes(32).toString('base64url');
    roda('INSERT INTO sessoes (usuario_id, token_hash, criada_em, expira_em) VALUES (?,?,?,?)',
      usuarioId, hashToken(token), agora(), new Date(Date.now() + SESSAO_MS).toISOString());
    const seguro = process.env.COOKIE_SECURE === '1' ? '; Secure' : '';
    res.setHeader('Set-Cookie', `sessao=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSAO_MS / 1000}${seguro}`);
  }
  function usuarioDaSessao(req) {
    const cookie = /(?:^|;\s*)sessao=([^;]+)/.exec(req.headers.cookie || '');
    const bearer = /^Bearer\s+(.+)$/.exec(req.headers.authorization || '');
    const token = cookie ? decodeURIComponent(cookie[1]) : bearer && bearer[1];
    if (!token) return null;
    const s = um(`SELECT u.id, u.nome, u.login, u.tipo, u.ativo, s.expira_em FROM sessoes s
                  JOIN usuarios u ON u.id = s.usuario_id WHERE s.token_hash = ?`, hashToken(token));
    if (!s || !s.ativo || new Date(s.expira_em) <= new Date()) return null;
    return { id: s.id, nome: s.nome, login: s.login, tipo: s.tipo };
  }
  function exigirLogin(req) { const u = usuarioDaSessao(req); if (!u) erro(401, MSG.expirada); return u; }
  function exigirDono(req, acao) {
    const u = exigirLogin(req);
    if (u.tipo !== 'dono') erro(403, `Sem permissão: só o dono pode ${acao}.`);
    return u;
  }
  function pecaPublica(p, usuario) {
    const dono = usuario.tipo === 'dono';
    return {
      id: p.id, nome: p.nome, categoria: p.categoria, tamanho: p.tamanho, cor: p.cor,
      codigo: p.codigo, precoCentavos: p.preco_centavos,
      custoCentavos: dono ? p.custo_centavos : null, // custo nunca vai para funcionário
      quantidade: p.quantidade, estoqueMinimo: p.estoque_minimo, descricao: p.descricao,
      ativa: !!p.ativa, criadoEm: p.criado_em,
      situacao: p.quantidade === 0 ? 'zerado' : (p.quantidade <= p.estoque_minimo ? 'baixo' : 'ok'),
    };
  }
  function buscarPeca(id, usuario) {
    const p = um('SELECT * FROM pecas WHERE id = ?', id);
    // Peça desativada não existe para funcionário (nem pelo ID direto).
    if (!p || (!p.ativa && usuario.tipo !== 'dono')) erro(404, 'Peça não encontrada.');
    return p;
  }
  function validarPeca(corpo, usuario, atual = null) {
    const nome = texto(corpo.nome, 120);
    if (!nome) erro(400, 'Informe o nome da peça.');
    const quantidade = atual ? atual.quantidade : inteiro(corpo.quantidade ?? 0, 0, 1000000);
    const estoqueMinimo = inteiro(corpo.estoqueMinimo ?? 0, 0, 1000000);
    if (quantidade === null || estoqueMinimo === null) erro(400, 'Quantidade e estoque mínimo precisam ser números inteiros, sem negativo.');
    let preco = centavos(corpo.precoCentavos);
    let custo = centavos(corpo.custoCentavos);
    if (preco === undefined || custo === undefined) erro(400, 'Preço e custo precisam ser valores válidos, sem negativo.');
    if (usuario.tipo !== 'dono') {
      if (atual && ((preco !== null && preco !== atual.preco_centavos) || (custo !== null && custo !== atual.custo_centavos))) {
        erro(403, 'Sem permissão: só o dono pode mudar preço de produto.');
      }
      preco = atual ? atual.preco_centavos : null; // peça de funcionário nasce sem preço
      custo = atual ? atual.custo_centavos : null;
    }
    const codigo = texto(corpo.codigo, 60) || null;
    return {
      nome, categoria: texto(corpo.categoria, 80), tamanho: texto(corpo.tamanho, 40),
      cor: texto(corpo.cor, 60), codigo, preco, custo, quantidade, estoqueMinimo,
      descricao: texto(corpo.descricao, 1000),
    };
  }
  function conferirCodigo(codigo, excetoId = null) {
    if (!codigo) return;
    const existe = um('SELECT id FROM pecas WHERE codigo = ? AND id IS NOT ?', codigo, excetoId);
    if (existe) erro(400, 'Já existe uma peça com esse código. Usa outro código ou deixa em branco.');
  }

  async function lerCorpo(req) {
    const partes = []; let tamanho = 0;
    for await (const parte of req) { tamanho += parte.length; if (tamanho > 100000) erro(413, MSG.geral); partes.push(parte); }
    if (!partes.length) return {};
    try { return JSON.parse(Buffer.concat(partes).toString('utf8')); } catch { erro(400, MSG.geral); }
  }
  function responder(res, status, dados) {
    const corpo = JSON.stringify(dados);
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(corpo);
  }

  const rotas = [
    ['GET', /^\/api\/status$/, async (req, res) => {
      responder(res, 200, { ok: true, precisaPrimeiroAcesso: !um('SELECT id FROM usuarios LIMIT 1') });
    }],
    ['POST', /^\/api\/primeiro-acesso$/, async (req, res) => {
      if (um('SELECT id FROM usuarios LIMIT 1')) erro(400, 'A conta do dono já foi criada. Entra com teu login e senha.');
      const c = await lerCorpo(req);
      const nome = texto(c.nome, 120), login = texto(c.login, 60), senha = typeof c.senha === 'string' ? c.senha : '';
      if (!nome || !login || !senha) erro(400, 'Preencha nome, login e senha para criar a conta do dono.');
      if (senha.length < 6) erro(400, 'A senha precisa ter pelo menos 6 caracteres.');
      const r = roda('INSERT INTO usuarios (nome, login, login_norm, senha_hash, tipo, ativo, criado_em) VALUES (?,?,?,?,?,1,?)',
        nome, login, semAcento(login), hashSenha(senha), 'dono', agora());
      novaSessao(res, Number(r.lastInsertRowid));
      responder(res, 201, { usuario: { id: Number(r.lastInsertRowid), nome, login, tipo: 'dono' } });
    }],
    ['POST', /^\/api\/entrar$/, async (req, res) => {
      const c = await lerCorpo(req);
      const login = texto(c.login, 60), senha = typeof c.senha === 'string' ? c.senha : '';
      if (!login || !senha) erro(400, MSG.vazio);
      const norm = semAcento(login);
      const tent = um('SELECT * FROM tentativas_login WHERE login_norm = ?', norm);
      if (tent && tent.bloqueado_ate && new Date(tent.bloqueado_ate) > new Date()) erro(429, MSG.muitas);
      const u = um('SELECT * FROM usuarios WHERE login_norm = ?', norm);
      // Mensagem sempre genérica: nunca revela se o login existe.
      if (!u || !confereSenha(senha, u.senha_hash)) {
        const falhas = (tent ? tent.falhas : 0) + 1;
        const bloqueio = falhas >= 5 ? new Date(Date.now() + 5 * 60 * 1000).toISOString() : null;
        roda(`INSERT INTO tentativas_login (login_norm, falhas, bloqueado_ate) VALUES (?,?,?)
              ON CONFLICT(login_norm) DO UPDATE SET falhas = excluded.falhas, bloqueado_ate = excluded.bloqueado_ate`,
          norm, falhas >= 5 ? 0 : falhas, bloqueio);
        erro(falhas >= 5 ? 429 : 401, falhas >= 5 ? MSG.muitas : MSG.errado);
      }
      if (!u.ativo) erro(403, MSG.desativado); // só depois da senha certa
      roda('DELETE FROM tentativas_login WHERE login_norm = ?', norm);
      novaSessao(res, u.id);
      responder(res, 200, { usuario: { id: u.id, nome: u.nome, login: u.login, tipo: u.tipo } });
    }],
    ['POST', /^\/api\/sair$/, async (req, res) => {
      const cookie = /(?:^|;\s*)sessao=([^;]+)/.exec(req.headers.cookie || '');
      if (cookie) roda('DELETE FROM sessoes WHERE token_hash = ?', hashToken(decodeURIComponent(cookie[1])));
      res.setHeader('Set-Cookie', 'sessao=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
      responder(res, 200, { ok: true });
    }],
    ['GET', /^\/api\/sessao$/, async (req, res) => responder(res, 200, { usuario: exigirLogin(req) })],
    ['GET', /^\/api\/usuarios$/, async (req, res) => {
      exigirDono(req, 'ver usuários');
      responder(res, 200, { usuarios: todos('SELECT id, nome, login, tipo, ativo FROM usuarios ORDER BY tipo, nome')
        .map((u) => ({ ...u, ativo: !!u.ativo })) });
    }],
    ['POST', /^\/api\/usuarios$/, async (req, res) => {
      exigirDono(req, 'criar usuário');
      const c = await lerCorpo(req);
      const nome = texto(c.nome, 120), login = texto(c.login, 60), senha = typeof c.senha === 'string' ? c.senha : '';
      if (!nome || !login || !senha) erro(400, 'Preencha nome, login e senha do funcionário.');
      if (senha.length < 6) erro(400, 'A senha precisa ter pelo menos 6 caracteres.');
      if (um('SELECT id FROM usuarios WHERE login_norm = ?', semAcento(login))) erro(400, 'Já existe um usuário com esse login.');
      const r = roda('INSERT INTO usuarios (nome, login, login_norm, senha_hash, tipo, ativo, criado_em) VALUES (?,?,?,?,?,1,?)',
        nome, login, semAcento(login), hashSenha(senha), 'funcionario', agora());
      responder(res, 201, { usuario: { id: Number(r.lastInsertRowid), nome, login, tipo: 'funcionario', ativo: true } });
    }],
    ['PATCH', /^\/api\/usuarios\/(\d+)\/ativo$/, async (req, res, m) => {
      const dono = exigirDono(req, 'gerenciar usuários');
      const c = await lerCorpo(req);
      const alvo = um('SELECT * FROM usuarios WHERE id = ?', Number(m[1]));
      if (!alvo) erro(404, 'Usuário não encontrado.');
      if (alvo.id === dono.id) erro(400, 'Você não pode desativar a própria conta de dono.');
      const ativo = c.ativo ? 1 : 0;
      roda('UPDATE usuarios SET ativo = ? WHERE id = ?', ativo, alvo.id);
      if (!ativo) roda('DELETE FROM sessoes WHERE usuario_id = ?', alvo.id); // cai na hora
      responder(res, 200, { ok: true, ativo: !!ativo });
    }],
    ['GET', /^\/api\/pecas$/, async (req, res, m, url) => {
      const usuario = exigirLogin(req);
      const dono = usuario.tipo === 'dono';
      let pecas = todos('SELECT * FROM pecas').filter((p) => dono || p.ativa);
      const opcoes = (campo) => [...new Set(pecas.filter((p) => p.ativa).map((p) => p[campo]).filter(Boolean))].sort();
      const opcoesFiltro = { categorias: opcoes('categoria'), tamanhos: opcoes('tamanho'), cores: opcoes('cor') };
      const busca = semAcento(url.searchParams.get('busca'));
      const estoque = url.searchParams.get('estoque') || 'tudo';
      if (busca) pecas = pecas.filter((p) => semAcento(p.nome).includes(busca) || semAcento(p.codigo).includes(busca));
      for (const [param, campo] of [['categoria', 'categoria'], ['tamanho', 'tamanho'], ['cor', 'cor']]) {
        const v = url.searchParams.get(param);
        if (v) pecas = pecas.filter((p) => p[campo] === v);
      }
      if (estoque === 'desativadas') pecas = dono ? pecas.filter((p) => !p.ativa) : [];
      else {
        pecas = pecas.filter((p) => p.ativa);
        if (estoque === 'baixo') pecas = pecas.filter((p) => p.quantidade > 0 && p.quantidade <= p.estoque_minimo);
        if (estoque === 'zerado') pecas = pecas.filter((p) => p.quantidade === 0);
      }
      const ordem = url.searchParams.get('ordem') || 'nome';
      pecas.sort((a, b) => ordem === 'quantidade' ? a.quantidade - b.quantidade
        : ordem === 'preco' ? (a.preco_centavos ?? Infinity) - (b.preco_centavos ?? Infinity)
        : a.nome.localeCompare(b.nome, 'pt-BR'));
      const ativas = todos('SELECT quantidade, estoque_minimo FROM pecas WHERE ativa = 1');
      responder(res, 200, {
        pecas: pecas.map((p) => pecaPublica(p, usuario)), total: pecas.length, opcoesFiltro,
        resumo: {
          total: ativas.length,
          baixo: ativas.filter((p) => p.quantidade > 0 && p.quantidade <= p.estoque_minimo).length,
          zerado: ativas.filter((p) => p.quantidade === 0).length,
        },
      });
    }],
    ['POST', /^\/api\/pecas$/, async (req, res) => {
      const usuario = exigirLogin(req);
      const d = validarPeca(await lerCorpo(req), usuario);
      conferirCodigo(d.codigo);
      const r = roda(`INSERT INTO pecas (nome, categoria, tamanho, cor, codigo, preco_centavos, custo_centavos,
        quantidade, estoque_minimo, descricao, ativa, criado_por, criado_em, atualizado_em)
        VALUES (?,?,?,?,?,?,?,?,?,?,1,?,?,?)`,
        d.nome, d.categoria, d.tamanho, d.cor, d.codigo, d.preco, d.custo, d.quantidade,
        d.estoqueMinimo, d.descricao, usuario.id, agora(), agora());
      const id = Number(r.lastInsertRowid);
      registrarHistorico(id, usuario.id, 'cadastro', d.nome, null, d.quantidade);
      responder(res, 201, { peca: pecaPublica(um('SELECT * FROM pecas WHERE id = ?', id), usuario) });
    }],
    ['PUT', /^\/api\/pecas\/(\d+)$/, async (req, res, m) => {
      const usuario = exigirLogin(req);
      const atual = buscarPeca(Number(m[1]), usuario);
      const d = validarPeca(await lerCorpo(req), usuario, atual);
      conferirCodigo(d.codigo, atual.id);
      roda(`UPDATE pecas SET nome=?, categoria=?, tamanho=?, cor=?, codigo=?, preco_centavos=?,
        custo_centavos=?, estoque_minimo=?, descricao=?, atualizado_em=? WHERE id=?`,
        d.nome, d.categoria, d.tamanho, d.cor, d.codigo, d.preco, d.custo, d.estoqueMinimo, d.descricao, agora(), atual.id);
      const detalhe = usuario.tipo === 'dono' && (d.preco !== atual.preco_centavos || d.custo !== atual.custo_centavos)
        ? `${d.nome} (preço/custo alterados pelo dono)` : d.nome;
      registrarHistorico(atual.id, usuario.id, 'edicao', detalhe);
      responder(res, 200, { peca: pecaPublica(um('SELECT * FROM pecas WHERE id = ?', atual.id), usuario) });
    }],
    ['POST', /^\/api\/pecas\/(\d+)\/(desativar|reativar)$/, async (req, res, m) => {
      const usuario = exigirDono(req, m[2] === 'desativar' ? 'desativar peça' : 'reativar peça');
      const p = um('SELECT * FROM pecas WHERE id = ?', Number(m[1]));
      if (!p) erro(404, 'Peça não encontrada.');
      roda('UPDATE pecas SET ativa = ?, atualizado_em = ? WHERE id = ?', m[2] === 'reativar' ? 1 : 0, agora(), p.id);
      registrarHistorico(p.id, usuario.id, m[2] === 'reativar' ? 'reativacao' : 'desativacao', p.nome);
      responder(res, 200, { ok: true });
    }],
    ['PATCH', /^\/api\/pecas\/(\d+)\/preco$/, async (req, res, m) => {
      const usuario = exigirDono(req, 'mudar preço de produto');
      const p = buscarPeca(Number(m[1]), usuario);
      const preco = centavos((await lerCorpo(req)).precoCentavos);
      if (preco === undefined) erro(400, 'Preço precisa ser um valor válido, sem negativo.');
      roda('UPDATE pecas SET preco_centavos = ?, atualizado_em = ? WHERE id = ?', preco, agora(), p.id);
      registrarHistorico(p.id, usuario.id, 'edicao', `${p.nome} (preço alterado pelo dono)`);
      responder(res, 200, { ok: true });
    }],
    ['POST', /^\/api\/pecas\/(\d+)\/movimentacoes$/, async (req, res, m) => {
      const usuario = exigirLogin(req);
      const p = buscarPeca(Number(m[1]), usuario);
      if (!p.ativa) erro(400, 'Peça desativada não movimenta estoque. Reativa a peça primeiro.');
      const c = await lerCorpo(req);
      const tipo = c.tipo === 'entrada' || c.tipo === 'saida' ? c.tipo : null;
      const quantidade = inteiro(c.quantidade, 1, 1000000);
      const motivo = texto(c.motivo, 300);
      const chave = texto(c.chaveOperacao, 100) || null;
      if (!tipo || quantidade === null) erro(400, 'Informe entrada ou saída e uma quantidade válida.');
      if (!motivo) erro(400, 'Informe o motivo da movimentação.');
      if (chave) { // reenvio da mesma operação não movimenta duas vezes
        const existente = um('SELECT * FROM movimentacoes WHERE chave_operacao = ?', chave);
        if (existente) return responder(res, 200, { movimentacao: existente, repetida: true });
      }
      const delta = tipo === 'entrada' ? quantidade : -quantidade;
      // Atualização condicionada: saída maior que o estoque não altera nada.
      const r = roda('UPDATE pecas SET quantidade = quantidade + ?, atualizado_em = ? WHERE id = ? AND quantidade + ? >= 0',
        delta, agora(), p.id, delta);
      if (!r.changes) erro(400, `Saída maior que o estoque: tem ${p.quantidade} em estoque.`);
      const depois = p.quantidade + delta;
      const ins = roda(`INSERT INTO movimentacoes (peca_id, usuario_id, tipo, quantidade, antes, depois, motivo, chave_operacao, criado_em)
        VALUES (?,?,?,?,?,?,?,?,?)`, p.id, usuario.id, tipo, quantidade, p.quantidade, depois, motivo, chave, agora());
      registrarHistorico(p.id, usuario.id, tipo, p.nome, p.quantidade, depois, motivo);
      responder(res, 201, { movimentacao: um('SELECT * FROM movimentacoes WHERE id = ?', Number(ins.lastInsertRowid)) });
    }],
    ['POST', /^\/api\/pecas\/(\d+)\/ajuste$/, async (req, res, m) => {
      const usuario = exigirDono(req, 'ajustar estoque');
      const p = buscarPeca(Number(m[1]), usuario);
      const c = await lerCorpo(req);
      const nova = inteiro(c.novaQuantidade, 0, 1000000);
      const motivo = texto(c.motivo, 300);
      if (nova === null) erro(400, 'Informe a nova quantidade, sem negativo.');
      if (!motivo) erro(400, 'Ajuste manual precisa de motivo.');
      roda('UPDATE pecas SET quantidade = ?, atualizado_em = ? WHERE id = ?', nova, agora(), p.id);
      roda(`INSERT INTO movimentacoes (peca_id, usuario_id, tipo, quantidade, antes, depois, motivo, chave_operacao, criado_em)
        VALUES (?,?,?,?,?,?,?,?,?)`, p.id, usuario.id, 'ajuste', Math.abs(nova - p.quantidade), p.quantidade, nova, motivo, null, agora());
      registrarHistorico(p.id, usuario.id, 'ajuste', p.nome, p.quantidade, nova, motivo);
      responder(res, 200, { ok: true, antes: p.quantidade, depois: nova });
    }],
    ['GET', /^\/api\/movimentacoes$/, async (req, res, m, url) => {
      const usuario = exigirLogin(req);
      const dono = usuario.tipo === 'dono';
      let lista = todos(`SELECT mv.*, p.nome AS peca_nome, p.ativa, u.nome AS pessoa FROM movimentacoes mv
        JOIN pecas p ON p.id = mv.peca_id JOIN usuarios u ON u.id = mv.usuario_id ORDER BY mv.id DESC LIMIT 200`);
      if (!dono) lista = lista.filter((x) => x.ativa);
      const pecaId = url.searchParams.get('pecaId');
      if (pecaId) lista = lista.filter((x) => x.peca_id === Number(pecaId));
      responder(res, 200, { movimentacoes: lista.map((x) => ({
        id: x.id, pecaId: x.peca_id, pecaNome: x.peca_nome, pessoa: x.pessoa, tipo: x.tipo,
        quantidade: x.quantidade, antes: x.antes, depois: x.depois,
        motivo: (!dono && x.tipo === 'ajuste') ? null : x.motivo, // motivo de ajuste é só do dono
        criadoEm: x.criado_em,
      })) });
    }],
    ['GET', /^\/api\/historico$/, async (req, res, m, url) => {
      const usuario = exigirLogin(req);
      const dono = usuario.tipo === 'dono';
      let lista = todos(`SELECT h.*, p.nome AS peca_nome, p.ativa, u.nome AS pessoa FROM historico_eventos h
        LEFT JOIN pecas p ON p.id = h.peca_id LEFT JOIN usuarios u ON u.id = h.usuario_id ORDER BY h.id DESC LIMIT 500`);
      if (!dono) lista = lista.filter((x) => x.ativa !== 0);
      const busca = semAcento(url.searchParams.get('busca'));
      if (busca) lista = lista.filter((x) => semAcento(`${x.peca_nome} ${x.pessoa} ${x.detalhe}`).includes(busca));
      if (url.searchParams.get('pecaId')) lista = lista.filter((x) => x.peca_id === Number(url.searchParams.get('pecaId')));
      if (url.searchParams.get('pessoaId')) lista = lista.filter((x) => x.usuario_id === Number(url.searchParams.get('pessoaId')));
      if (url.searchParams.get('tipo')) lista = lista.filter((x) => x.tipo === url.searchParams.get('tipo'));
      responder(res, 200, { total: lista.length, historico: lista.map((x) => ({
        id: x.id, pecaId: x.peca_id, pecaNome: x.peca_nome, pessoa: x.pessoa, pessoaId: x.usuario_id,
        tipo: x.tipo, detalhe: dono ? x.detalhe : String(x.detalhe).replace(/\s*\(preço\/custo.*\)$/, ''),
        antes: x.antes, depois: x.depois,
        motivo: (!dono && x.tipo === 'ajuste') ? null : x.motivo, criadoEm: x.criado_em,
      })) });
    }],
    ['GET', /^\/api\/lucro-relatorio$/, async (req, res) => {
      exigirDono(req, 'ver lucro e relatório');
      responder(res, 200, { disponivel: false, mensagem: 'Lucro e relatório ainda não existem neste sistema.' });
    }],
  ];

  const arquivos = { '/': 'index.html', '/index.html': 'index.html', '/app.js': 'app.js', '/style.css': 'style.css' };
  const tipos = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

  const servidor = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:");
    try {
      const url = new URL(req.url, 'http://localhost');
      if (arquivos[url.pathname] && req.method === 'GET') {
        const arquivo = path.join(publicDir, arquivos[url.pathname]);
        res.writeHead(200, { 'Content-Type': tipos[path.extname(arquivo)] });
        return res.end(fs.readFileSync(arquivo));
      }
      for (const [metodo, padrao, fn] of rotas) {
        const m = padrao.exec(url.pathname);
        if (m && metodo === req.method) return await fn(req, res, m, url);
      }
      erro(404, MSG.geral);
    } catch (e) {
      if (e instanceof Erro) return responder(res, e.status, { erro: e.message });
      console.error(e); // detalhe técnico só no log do servidor
      return responder(res, 500, { erro: MSG.geral });
    }
  });
  servidor.db = db;
  return servidor;
}
module.exports = { criarServidor, MSG };
